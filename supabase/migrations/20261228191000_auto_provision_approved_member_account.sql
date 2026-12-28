-- Automatic member account provisioning and activation on approved membership decisions.
-- LOCAL ONLY — not applied to any remote environment.
--
-- Architecture:
-- 1. An AFTER INSERT trigger on membership_private.application_member_decisions records a
--    durable 'pending' provisioning intent in the same transaction as membership approval.
-- 2. A service_role-only RPC (public.provision_approved_member_account) reconciles that
--    intent by calling the existing controlled RPCs:
--      - public.link_existing_auth_user_to_member
--      - public.activate_existing_auth_application_account
--    preserving all existing validations, advisory locks, provenance, and role boundaries.
-- 3. Missing/unconfirmed identities, conflicts, or transient failures preserve the valid
--    membership approval and leave an explicit, recoverable status in the intent table.

create table membership_private.application_account_provisioning (
  application_id uuid primary key
    references membership_private.applications(id) on delete restrict,
  applicant_auth_id uuid not null
    references auth.users(id) on delete restrict,
  member_id uuid not null
    references public.members(id) on delete restrict,
  org_unit_id uuid not null
    references public.org_units(id) on delete restrict,
  decision_id uuid not null unique
    references membership_private.application_member_decisions(id) on delete restrict,
  decision_operation_id uuid not null,
  approved_by_auth_id uuid not null
    references auth.users(id) on delete restrict,
  link_operation_id uuid not null unique default gen_random_uuid(),
  activate_operation_id uuid not null unique default gen_random_uuid(),
  account_id uuid
    references public.user_accounts(id) on delete restrict,
  status text not null
    check (status in (
      'pending',
      'linked',
      'active',
      'blocked_missing_identity',
      'blocked_unconfirmed_email',
      'blocked_account_conflict',
      'failed'
    )),
  last_error_code text
    check (last_error_code is null or last_error_code in (
      'auth_user_missing',
      'email_not_confirmed',
      'account_conflict',
      'member_scope_mismatch',
      'project_scope_mismatch',
      'link_failed',
      'activation_failed'
    )),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

create index application_account_provisioning_status_idx
  on membership_private.application_account_provisioning(status, updated_at)
  where status <> 'active';

alter table membership_private.application_account_provisioning enable row level security;
alter table membership_private.application_account_provisioning force row level security;
revoke all on membership_private.application_account_provisioning
  from public, anon, authenticated, service_role;

create function membership_private.ensure_approved_application_provisioning_intent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_applicant_auth_id uuid;
begin
  if new.decision <> 'approved' or new.member_id is null then
    return new;
  end if;

  select a.applicant_auth_id into v_applicant_auth_id
  from membership_private.applications a
  where a.id = new.application_id;

  if v_applicant_auth_id is null then
    raise exception using errcode = '23503', message = 'application_provisioning_target_missing';
  end if;

  insert into membership_private.application_account_provisioning(
    application_id,
    applicant_auth_id,
    member_id,
    org_unit_id,
    decision_id,
    decision_operation_id,
    approved_by_auth_id,
    status
  ) values (
    new.application_id,
    v_applicant_auth_id,
    new.member_id,
    new.org_unit_id,
    new.id,
    new.operation_id,
    new.reviewer_auth_id,
    'pending'
  ) on conflict (application_id) do nothing;

  return new;
end;
$$;

alter function membership_private.ensure_approved_application_provisioning_intent() owner to postgres;
revoke all on function membership_private.ensure_approved_application_provisioning_intent()
  from public, anon, authenticated, service_role;

create trigger application_member_decision_provisioning_intent
  after insert on membership_private.application_member_decisions
  for each row execute function membership_private.ensure_approved_application_provisioning_intent();

create function public.provision_approved_member_account(
  p_application_id uuid,
  p_actor_auth_id uuid,
  p_project_ref text
)
returns table (
  application_id uuid,
  account_id uuid,
  provisioning_status text,
  account_status text,
  error_code text,
  was_already_active boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app membership_private.applications%rowtype;
  v_decision membership_private.application_member_decisions%rowtype;
  v_association membership_private.application_member_associations%rowtype;
  v_intent membership_private.application_account_provisioning%rowtype;
  v_member public.members%rowtype;
  v_email text;
  v_email_confirmed_at timestamptz;
  v_account_by_auth public.user_accounts%rowtype;
  v_account_by_member public.user_accounts%rowtype;
  v_has_auth_account boolean := false;
  v_has_member_account boolean := false;
  v_linked_account_id uuid;
  v_activated_account_id uuid;
  v_activated_status text;
  v_approval_ref text;
  v_identity_ref text;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_application_id is null
     or p_actor_auth_id is null
     or p_project_ref is null
     or length(btrim(p_project_ref)) = 0 then
    raise exception using errcode = '42501', message = 'account_provisioning_denied';
  end if;

  select * into v_app
  from membership_private.applications a
  where a.id = p_application_id;
  if not found or v_app.status <> 'approved' or v_app.org_unit_type <> 'parish' then
    raise exception using errcode = '23514', message = 'application_not_approved';
  end if;

  select * into v_decision
  from membership_private.application_member_decisions d
  where d.application_id = v_app.id and d.decision = 'approved' and d.member_id is not null;
  if not found then
    raise exception using errcode = '23514', message = 'application_approval_decision_missing';
  end if;

  if v_app.applicant_auth_id = p_actor_auth_id then
    raise exception using errcode = '42501', message = 'self_provisioning_denied';
  end if;
  if exists (
    select 1 from membership_private.application_review_recusals r
    where r.application_id = v_app.id and r.reviewer_auth_id = p_actor_auth_id
  ) then
    raise exception using errcode = '42501', message = 'reviewer_recused_from_application';
  end if;
  if not (
    p_actor_auth_id = v_decision.reviewer_auth_id
    or (
      authorization_private.has_executive_permission_for_actor(
        p_actor_auth_id, 'membership_application.details.read', v_app.org_unit_id
      )
      and authorization_private.has_executive_permission_for_actor(
        p_actor_auth_id, 'membership_application.approve', v_app.org_unit_id
      )
    )
  ) then
    raise exception using errcode = '42501', message = 'account_provisioning_denied';
  end if;

  select * into v_association
  from membership_private.application_member_associations s
  where s.application_id = v_app.id and s.decision_id = v_decision.id and s.member_id = v_decision.member_id;
  if not found then
    raise exception using errcode = '23514', message = 'application_member_association_missing';
  end if;

  -- Backfill intent row for any pre-migration approved application before locking.
  insert into membership_private.application_account_provisioning as intent (
    application_id,
    applicant_auth_id,
    member_id,
    org_unit_id,
    decision_id,
    decision_operation_id,
    approved_by_auth_id,
    status
  ) values (
    v_app.id,
    v_app.applicant_auth_id,
    v_decision.member_id,
    v_app.org_unit_id,
    v_decision.id,
    v_decision.operation_id,
    v_decision.reviewer_auth_id,
    'pending'
  ) on conflict on constraint application_account_provisioning_pkey do nothing;

  select * into v_intent
  from membership_private.application_account_provisioning p
  where p.application_id = v_app.id
  for update;

  -- Match lock ordering with existing controlled provisioning RPCs.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('application-account-link:' || v_app.applicant_auth_id::text, 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('application-account-member:' || v_decision.member_id::text, 0)
  );

  select * into v_member
  from public.members m
  where m.id = v_decision.member_id
  for update;
  if not found
     or v_member.membership_status <> 'active'
     or v_member.org_unit_type <> 'parish'
     or v_member.org_unit_id <> v_app.org_unit_id then
    update membership_private.application_account_provisioning
    set status = 'blocked_account_conflict',
        last_error_code = 'member_scope_mismatch',
        attempt_count = attempt_count + 1,
        updated_at = clock_timestamp()
    where membership_private.application_account_provisioning.application_id = v_app.id;
    return query select v_app.id, v_intent.account_id, 'blocked_account_conflict'::text, null::text, 'member_scope_mismatch'::text, false;
    return;
  end if;

  select au.email::text, au.email_confirmed_at
    into v_email, v_email_confirmed_at
  from auth.users au
  where au.id = v_app.applicant_auth_id
  for key share;
  if not found then
    update membership_private.application_account_provisioning
    set status = 'blocked_missing_identity',
        last_error_code = 'auth_user_missing',
        attempt_count = attempt_count + 1,
        updated_at = clock_timestamp()
    where membership_private.application_account_provisioning.application_id = v_app.id;
    return query select v_app.id, null::uuid, 'blocked_missing_identity'::text, null::text, 'auth_user_missing'::text, false;
    return;
  end if;

  if v_email_confirmed_at is null or v_email is null or length(btrim(v_email)) = 0 then
    update membership_private.application_account_provisioning
    set status = 'blocked_unconfirmed_email',
        last_error_code = 'email_not_confirmed',
        attempt_count = attempt_count + 1,
        updated_at = clock_timestamp()
    where membership_private.application_account_provisioning.application_id = v_app.id;
    return query select v_app.id, null::uuid, 'blocked_unconfirmed_email'::text, null::text, 'email_not_confirmed'::text, false;
    return;
  end if;

  select * into v_account_by_auth
  from public.user_accounts ua
  where ua.auth_user_id = v_app.applicant_auth_id
  for update;
  v_has_auth_account := found;

  select * into v_account_by_member
  from public.user_accounts ua
  where ua.member_id = v_decision.member_id
  for update;
  v_has_member_account := found;

  if (v_has_auth_account and (
        v_account_by_auth.account_type <> 'member'
        or v_account_by_auth.member_id is distinct from v_decision.member_id
      ))
     or (v_has_member_account and (
        v_account_by_member.account_type <> 'member'
        or v_account_by_member.auth_user_id is distinct from v_app.applicant_auth_id
      )) then
    update membership_private.application_account_provisioning
    set status = 'blocked_account_conflict',
        last_error_code = 'account_conflict',
        attempt_count = attempt_count + 1,
        updated_at = clock_timestamp()
    where membership_private.application_account_provisioning.application_id = v_app.id;
    return query select v_app.id, null::uuid, 'blocked_account_conflict'::text, null::text, 'account_conflict'::text, false;
    return;
  end if;

  if v_has_auth_account and v_account_by_auth.account_status = 'active' then
    update membership_private.application_account_provisioning
    set status = 'active',
        account_id = v_account_by_auth.id,
        last_error_code = null,
        attempt_count = attempt_count + 1,
        updated_at = clock_timestamp()
    where membership_private.application_account_provisioning.application_id = v_app.id;
    return query select v_app.id, v_account_by_auth.id, 'active'::text, 'active'::text, null::text, true;
    return;
  end if;

  if v_has_auth_account and v_account_by_auth.account_status <> 'pending_activation' then
    update membership_private.application_account_provisioning
    set status = 'blocked_account_conflict',
        account_id = v_account_by_auth.id,
        last_error_code = 'account_conflict',
        attempt_count = attempt_count + 1,
        updated_at = clock_timestamp()
    where membership_private.application_account_provisioning.application_id = v_app.id;
    return query select v_app.id, v_account_by_auth.id, 'blocked_account_conflict'::text, v_account_by_auth.account_status, 'account_conflict'::text, false;
    return;
  end if;

  v_approval_ref := 'membership-approval:' || v_decision.id::text || ':application:' || v_app.public_reference::text;
  v_identity_ref := 'auth-users:email-confirmed:' || v_app.applicant_auth_id::text || ':'
    || to_char(v_email_confirmed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');

  if v_has_auth_account then
    v_linked_account_id := v_account_by_auth.id;
  else
    if p_project_ref is distinct from 'crfcglxcsnmeovnipnko'
       or v_app.org_unit_id is distinct from '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid then
      update membership_private.application_account_provisioning
      set status = 'failed',
          last_error_code = 'project_scope_mismatch',
          attempt_count = attempt_count + 1,
          updated_at = clock_timestamp()
      where membership_private.application_account_provisioning.application_id = v_app.id;
      return query select v_app.id, null::uuid, 'failed'::text, null::text, 'project_scope_mismatch'::text, false;
      return;
    end if;

    begin
      select linked.account_id into v_linked_account_id
      from public.link_existing_auth_user_to_member(
        v_app.applicant_auth_id,
        lower(btrim(v_email)),
        v_decision.member_id,
        v_app.org_unit_id,
        p_project_ref,
        v_intent.link_operation_id,
        v_approval_ref,
        v_identity_ref
      ) linked;
    exception when others then
      update membership_private.application_account_provisioning
      set status = 'failed',
          last_error_code = 'link_failed',
          attempt_count = attempt_count + 1,
          updated_at = clock_timestamp()
      where membership_private.application_account_provisioning.application_id = v_app.id;
      return query select v_app.id, null::uuid, 'failed'::text, null::text, 'link_failed'::text, false;
      return;
    end;

    update membership_private.application_account_provisioning
    set status = 'linked',
        account_id = v_linked_account_id,
        last_error_code = null,
        updated_at = clock_timestamp()
    where membership_private.application_account_provisioning.application_id = v_app.id;
  end if;

  begin
    select activated.account_id, activated.account_status
      into v_activated_account_id, v_activated_status
    from public.activate_existing_auth_application_account(
      v_app.applicant_auth_id,
      v_linked_account_id,
      v_decision.member_id,
      v_app.org_unit_id,
      p_project_ref,
      v_intent.activate_operation_id,
      v_approval_ref || ':auto-activate',
      v_identity_ref
    ) activated;
  exception when others then
    -- Subtransaction rolls back only activation; the linked pending account remains intact
    -- and recoverable on the next retry.
    update membership_private.application_account_provisioning
    set status = 'failed',
        account_id = v_linked_account_id,
        last_error_code = 'activation_failed',
        attempt_count = attempt_count + 1,
        updated_at = clock_timestamp()
    where membership_private.application_account_provisioning.application_id = v_app.id;
    return query select v_app.id, v_linked_account_id, 'failed'::text, 'pending_activation'::text, 'activation_failed'::text, false;
    return;
  end;

  update membership_private.application_account_provisioning
  set status = 'active',
      account_id = v_activated_account_id,
      last_error_code = null,
      attempt_count = attempt_count + 1,
      updated_at = clock_timestamp()
  where membership_private.application_account_provisioning.application_id = v_app.id;

  insert into membership_private.security_audit_events(
    actor_kind,
    actor_auth_id,
    target_application_id,
    action,
    outcome,
    correlation_id
  ) values (
    'authenticated_user',
    p_actor_auth_id,
    v_app.id,
    'membership_application.account_activated',
    'succeeded',
    v_intent.activate_operation_id
  );

  return query select v_app.id, v_activated_account_id, 'active'::text, v_activated_status, null::text, false;
end;
$$;

alter function public.provision_approved_member_account(uuid, uuid, text) owner to postgres;
revoke all on function public.provision_approved_member_account(uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.provision_approved_member_account(uuid, uuid, text)
  to service_role;
