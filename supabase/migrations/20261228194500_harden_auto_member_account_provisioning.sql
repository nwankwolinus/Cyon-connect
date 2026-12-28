-- Hardening for automatic member account provisioning:
-- 1. Generalize project_ref / parish checks safely (remove dev-only hardcoded constants
--    while keeping strict format, org-unit, and optional Vault project-ref enforcement).
-- 2. Add lease-based claiming (FOR UPDATE SKIP LOCKED), bounded exponential backoff with
--    jitter, retry exhaustion, audited operator reset, aggregate status summary, and
--    worker request replay protection.
--
-- LOCAL ONLY — NOT APPLIED TO ANY REMOTE OR HOSTED DATABASE.

-- 1. Relax fixed dev-only project_ref constraint on provisioning ledger to strict ref format.
alter table identity_private.application_identity_provisioning_operations
  drop constraint application_identity_provisioning_operations_project_ref_check;

alter table identity_private.application_identity_provisioning_operations
  add constraint application_identity_provisioning_operations_project_ref_ck
  check (project_ref ~ '^[a-z0-9]{10,40}$');

-- Helper: validates project_ref format and enforces optional Vault-pinned project ref
-- ('cyon-project-ref') when present in the environment.
create function identity_private.is_valid_provisioning_project_ref(p_project_ref text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pinned text;
begin
  if p_project_ref is null or p_project_ref !~ '^[a-z0-9]{10,40}$' then
    return false;
  end if;
  if pg_catalog.to_regclass('vault.decrypted_secrets') is not null then
    select ds.decrypted_secret into v_pinned
    from vault.decrypted_secrets ds
    where ds.name = 'cyon-project-ref'
    limit 1;
    if v_pinned is not null and btrim(v_pinned) <> '' and p_project_ref is distinct from btrim(v_pinned) then
      return false;
    end if;
  end if;
  return true;
end;
$$;

alter function identity_private.is_valid_provisioning_project_ref(text) owner to postgres;
revoke all on function identity_private.is_valid_provisioning_project_ref(text)
  from public, anon, authenticated, service_role;

-- 2. Generalize link_existing_auth_user_to_member (preserve exact signature, ACLs, locks, provenance).
create or replace function public.link_existing_auth_user_to_member(
  p_auth_user_id uuid,
  p_expected_email text,
  p_member_id uuid,
  p_scope_id uuid,
  p_project_ref text,
  p_operation_id uuid,
  p_approval_reference text,
  p_identity_verification_reference text
)
returns table (account_id uuid, account_status text)
language plpgsql security definer set search_path = '' as $$
declare
  v_member public.members%rowtype;
  v_account_id uuid;
  v_email text;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_auth_user_id is null or p_expected_email is null
     or length(btrim(p_expected_email)) not between 3 and 320
     or p_member_id is null
     or p_scope_id is null
     or not identity_private.is_valid_provisioning_project_ref(p_project_ref)
     or p_operation_id is null
     or p_approval_reference is null or length(btrim(p_approval_reference)) not between 1 and 200
     or p_identity_verification_reference is null
     or length(btrim(p_identity_verification_reference)) not between 1 and 200 then
    raise exception using errcode = 'P0001', message = 'Existing application identity linkage rejected.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('application-account-link:' || p_auth_user_id::text, 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('application-account-member:' || p_member_id::text, 0)
  );

  select lower(email) into v_email from auth.users
  where id = p_auth_user_id and email_confirmed_at is not null
  for key share;
  if not found or v_email is distinct from lower(btrim(p_expected_email)) then
    raise exception using errcode = 'P0001', message = 'Existing application identity linkage rejected.';
  end if;

  select * into v_member from public.members
  where id = p_member_id and org_unit_id = p_scope_id
    and org_unit_type = 'parish' and membership_status = 'active'
  for update;
  if not found or not exists (
    select 1 from public.org_units
    where id = v_member.org_unit_id and unit_type = 'parish'
  ) then
    raise exception using errcode = 'P0001', message = 'Existing application identity linkage rejected.';
  end if;

  if exists (select 1 from public.user_accounts where auth_user_id = p_auth_user_id)
     or exists (select 1 from public.user_accounts where member_id = p_member_id)
     or exists (select 1 from identity_private.application_identity_provisioning_operations where operation_id = p_operation_id) then
    raise exception using errcode = 'P0001', message = 'Existing application identity linkage rejected.';
  end if;

  insert into public.user_accounts(auth_user_id, member_id, account_status)
  values (p_auth_user_id, p_member_id, 'pending_activation')
  returning id into v_account_id;

  insert into identity_private.application_identity_provisioning_operations(
    operation_id, operation_type, auth_user_id, account_id, member_id, org_unit_id,
    account_status, membership_status, project_ref, approval_reference,
    identity_verification_reference, operator_db_role
  ) values (
    p_operation_id, 'account_linked', p_auth_user_id, v_account_id, p_member_id, v_member.org_unit_id,
    'pending_activation', v_member.membership_status, p_project_ref,
    btrim(p_approval_reference), btrim(p_identity_verification_reference), auth.role()
  );

  return query select v_account_id, 'pending_activation'::text;
exception when others then
  raise exception using errcode = 'P0001', message = 'Existing application identity linkage rejected.';
end;
$$;

alter function public.link_existing_auth_user_to_member(uuid,text,uuid,uuid,text,uuid,text,text) owner to postgres;
revoke all on function public.link_existing_auth_user_to_member(uuid,text,uuid,uuid,text,uuid,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.link_existing_auth_user_to_member(uuid,text,uuid,uuid,text,uuid,text,text)
  to service_role;

-- 3. Generalize activate_existing_auth_application_account (preserve exact signature, ACLs, locks).
create or replace function public.activate_existing_auth_application_account(
  p_auth_user_id uuid,
  p_account_id uuid,
  p_member_id uuid,
  p_scope_id uuid,
  p_project_ref text,
  p_operation_id uuid,
  p_approval_reference text,
  p_identity_verification_reference text
)
returns table (account_id uuid, account_status text)
language plpgsql security definer set search_path = '' as $$
declare
  v_account public.user_accounts%rowtype;
  v_member public.members%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_auth_user_id is null or p_account_id is null or p_member_id is null
     or p_scope_id is null
     or not identity_private.is_valid_provisioning_project_ref(p_project_ref)
     or p_operation_id is null
     or p_approval_reference is null or length(btrim(p_approval_reference)) not between 1 and 200
     or p_identity_verification_reference is null
     or length(btrim(p_identity_verification_reference)) not between 1 and 200 then
    raise exception using errcode = 'P0001', message = 'Application account activation rejected.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('application-account-link:' || p_auth_user_id::text, 0)
  );
  select ua.* into v_account from public.user_accounts as ua
  where ua.id = p_account_id and ua.auth_user_id = p_auth_user_id and ua.member_id = p_member_id
    and ua.account_status = 'pending_activation'
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Application account activation rejected.';
  end if;
  select * into v_member from public.members
  where id = p_member_id and org_unit_id = p_scope_id
    and org_unit_type = 'parish' and membership_status = 'active'
  for update;
  if not found or not exists (
    select 1 from public.org_units where id = v_member.org_unit_id and unit_type = 'parish'
  ) or not exists (
    select 1 from auth.users where id = p_auth_user_id and email_confirmed_at is not null
  ) or exists (
    select 1 from identity_private.application_identity_provisioning_operations where operation_id = p_operation_id
  ) then
    raise exception using errcode = 'P0001', message = 'Application account activation rejected.';
  end if;

  update public.user_accounts set account_status = 'active' where id = p_account_id;
  insert into identity_private.application_identity_provisioning_operations(
    operation_id, operation_type, auth_user_id, account_id, member_id, org_unit_id,
    account_status, membership_status, project_ref, approval_reference,
    identity_verification_reference, operator_db_role
  ) values (
    p_operation_id, 'account_activated', p_auth_user_id, p_account_id, p_member_id, v_member.org_unit_id,
    'active', v_member.membership_status, p_project_ref,
    btrim(p_approval_reference), btrim(p_identity_verification_reference), auth.role()
  );
  return query select p_account_id, 'active'::text;
exception when others then
  raise exception using errcode = 'P0001', message = 'Application account activation rejected.';
end;
$$;

alter function public.activate_existing_auth_application_account(uuid,uuid,uuid,uuid,text,uuid,text,text) owner to postgres;
revoke all on function public.activate_existing_auth_application_account(uuid,uuid,uuid,uuid,text,uuid,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.activate_existing_auth_application_account(uuid,uuid,uuid,uuid,text,uuid,text,text)
  to service_role;

-- 4. Extend membership_private.application_account_provisioning with retry/lease columns.
alter table membership_private.application_account_provisioning
  drop constraint application_account_provisioning_status_check;

alter table membership_private.application_account_provisioning
  add constraint application_account_provisioning_status_check
  check (status in (
    'pending',
    'linked',
    'active',
    'blocked_missing_identity',
    'blocked_unconfirmed_email',
    'blocked_account_conflict',
    'failed',
    'exhausted'
  ));

alter table membership_private.application_account_provisioning
  add column next_attempt_at timestamptz not null default clock_timestamp(),
  add column claim_token uuid,
  add column claimed_until timestamptz,
  add column exhausted_at timestamptz;

create index application_account_provisioning_due_idx
  on membership_private.application_account_provisioning(next_attempt_at, updated_at)
  where status in ('pending', 'linked', 'failed') and exhausted_at is null;

-- Bounded exponential backoff with +/-20% jitter: 1m base, capped at 6h.
create function membership_private.compute_provisioning_retry_at(p_attempt_count integer)
returns timestamptz
language sql
volatile
set search_path = ''
as $$
  select clock_timestamp()
    + least(
        interval '1 minute' * pg_catalog.power(2::numeric, least(greatest(coalesce(p_attempt_count, 1) - 1, 0), 9)),
        interval '6 hours'
      )
      * (0.8 + pg_catalog.random() * 0.4)
$$;

alter function membership_private.compute_provisioning_retry_at(integer) owner to postgres;
revoke all on function membership_private.compute_provisioning_retry_at(integer)
  from public, anon, authenticated, service_role;

-- 5. Update orchestrator RPC: generalized project/parish checks + bounded retry/exhaustion.
create or replace function public.provision_approved_member_account(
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
  c_max_attempts constant integer := 8;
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
  v_next_attempts integer;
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
  if not found or v_decision.org_unit_id is distinct from v_app.org_unit_id then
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

  v_next_attempts := v_intent.attempt_count + 1;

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
     or v_member.org_unit_id <> v_app.org_unit_id
     or not exists (
       select 1 from public.org_units ou
       where ou.id = v_app.org_unit_id and ou.unit_type = 'parish'
     ) then
    update membership_private.application_account_provisioning
    set status = 'blocked_account_conflict',
        last_error_code = 'member_scope_mismatch',
        attempt_count = v_next_attempts,
        claim_token = null,
        claimed_until = null,
        updated_at = clock_timestamp()
    where membership_private.application_account_provisioning.application_id = v_app.id;
    return query select v_app.id, v_intent.account_id, 'blocked_account_conflict'::text, null::text, 'member_scope_mismatch'::text, false;
    return;
  end if;

  if not identity_private.is_valid_provisioning_project_ref(p_project_ref) then
    update membership_private.application_account_provisioning
    set status = case when v_next_attempts >= c_max_attempts then 'exhausted' else 'failed' end,
        last_error_code = 'project_scope_mismatch',
        attempt_count = v_next_attempts,
        next_attempt_at = membership_private.compute_provisioning_retry_at(v_next_attempts),
        exhausted_at = case when v_next_attempts >= c_max_attempts then clock_timestamp() else null end,
        claim_token = null,
        claimed_until = null,
        updated_at = clock_timestamp()
    where membership_private.application_account_provisioning.application_id = v_app.id;
    return query select v_app.id, v_intent.account_id,
      (case when v_next_attempts >= c_max_attempts then 'exhausted' else 'failed' end)::text,
      null::text, 'project_scope_mismatch'::text, false;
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
        attempt_count = v_next_attempts,
        claim_token = null,
        claimed_until = null,
        updated_at = clock_timestamp()
    where membership_private.application_account_provisioning.application_id = v_app.id;
    return query select v_app.id, null::uuid, 'blocked_missing_identity'::text, null::text, 'auth_user_missing'::text, false;
    return;
  end if;

  if v_email_confirmed_at is null or v_email is null or length(btrim(v_email)) = 0 then
    update membership_private.application_account_provisioning
    set status = 'blocked_unconfirmed_email',
        last_error_code = 'email_not_confirmed',
        attempt_count = v_next_attempts,
        claim_token = null,
        claimed_until = null,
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
        attempt_count = v_next_attempts,
        claim_token = null,
        claimed_until = null,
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
        attempt_count = v_next_attempts,
        exhausted_at = null,
        claim_token = null,
        claimed_until = null,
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
        attempt_count = v_next_attempts,
        claim_token = null,
        claimed_until = null,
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
      set status = case when v_next_attempts >= c_max_attempts then 'exhausted' else 'failed' end,
          last_error_code = 'link_failed',
          attempt_count = v_next_attempts,
          next_attempt_at = membership_private.compute_provisioning_retry_at(v_next_attempts),
          exhausted_at = case when v_next_attempts >= c_max_attempts then clock_timestamp() else null end,
          claim_token = null,
          claimed_until = null,
          updated_at = clock_timestamp()
      where membership_private.application_account_provisioning.application_id = v_app.id;
      return query select v_app.id, null::uuid,
        (case when v_next_attempts >= c_max_attempts then 'exhausted' else 'failed' end)::text,
        null::text, 'link_failed'::text, false;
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
    update membership_private.application_account_provisioning
    set status = case when v_next_attempts >= c_max_attempts then 'exhausted' else 'failed' end,
        account_id = v_linked_account_id,
        last_error_code = 'activation_failed',
        attempt_count = v_next_attempts,
        next_attempt_at = membership_private.compute_provisioning_retry_at(v_next_attempts),
        exhausted_at = case when v_next_attempts >= c_max_attempts then clock_timestamp() else null end,
        claim_token = null,
        claimed_until = null,
        updated_at = clock_timestamp()
    where membership_private.application_account_provisioning.application_id = v_app.id;
    return query select v_app.id, v_linked_account_id,
      (case when v_next_attempts >= c_max_attempts then 'exhausted' else 'failed' end)::text,
      'pending_activation'::text, 'activation_failed'::text, false;
    return;
  end;

  update membership_private.application_account_provisioning
  set status = 'active',
      account_id = v_activated_account_id,
      last_error_code = null,
      attempt_count = v_next_attempts,
      exhausted_at = null,
      claim_token = null,
      claimed_until = null,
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

-- 6. Worker replay protection table + consume RPC (mirrors photo_cleanup_request_replays).
create table membership_private.account_provisioning_request_replays (
  request_id uuid primary key,
  accepted_until timestamptz not null,
  created_at timestamptz not null default clock_timestamp(),
  constraint account_provisioning_replay_window_ck check (
    accepted_until > created_at
    and accepted_until <= created_at + interval '10 minutes'
  )
);

create index account_provisioning_request_replays_expiry_idx
  on membership_private.account_provisioning_request_replays(accepted_until);

alter table membership_private.account_provisioning_request_replays enable row level security;
alter table membership_private.account_provisioning_request_replays force row level security;
revoke all on membership_private.account_provisioning_request_replays
  from public, anon, authenticated, service_role;

create function public.consume_account_provisioning_request(
  p_request_id uuid,
  p_accepted_until timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'account_provisioning_denied';
  end if;
  if p_request_id is null or p_accepted_until is null
     or p_accepted_until <= clock_timestamp()
     or p_accepted_until > clock_timestamp() + interval '10 minutes' then
    return false;
  end if;

  delete from membership_private.account_provisioning_request_replays
  where accepted_until <= clock_timestamp();

  insert into membership_private.account_provisioning_request_replays(request_id, accepted_until)
  values (p_request_id, p_accepted_until)
  on conflict (request_id) do nothing;
  return found;
end;
$$;

alter function public.consume_account_provisioning_request(uuid, timestamptz) owner to postgres;
revoke all on function public.consume_account_provisioning_request(uuid, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.consume_account_provisioning_request(uuid, timestamptz)
  to service_role;

-- 7. Lease-based batch claim, release, reset, and summary RPCs (all service_role only).
create function public.claim_approved_member_provisioning_jobs(
  p_limit integer default 10,
  p_lease_seconds integer default 300
)
returns table (
  application_id uuid,
  approved_by_auth_id uuid,
  claim_token uuid,
  attempt_count integer,
  status text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'account_provisioning_denied';
  end if;
  if p_limit is null or p_limit not between 1 and 25
     or p_lease_seconds is null or p_lease_seconds not between 30 and 900 then
    raise exception using errcode = '22023', message = 'provisioning_claim_input_invalid';
  end if;

  return query
  with candidates as (
    select p.application_id
    from membership_private.application_account_provisioning p
    join membership_private.applications a on a.id = p.application_id
    where p.status in ('pending', 'linked', 'failed')
      and p.exhausted_at is null
      and p.next_attempt_at <= clock_timestamp()
      and (p.claimed_until is null or p.claimed_until <= clock_timestamp())
      and a.status = 'approved'
      and a.org_unit_type = 'parish'
    order by p.next_attempt_at asc, p.updated_at asc
    for update of p skip locked
    limit p_limit
  ), claimed as (
    update membership_private.application_account_provisioning p
    set claim_token = pg_catalog.gen_random_uuid(),
        claimed_until = clock_timestamp() + pg_catalog.make_interval(secs => p_lease_seconds),
        updated_at = clock_timestamp()
    from candidates c
    where p.application_id = c.application_id
    returning p.application_id, p.approved_by_auth_id, p.claim_token, p.attempt_count, p.status
  )
  select * from claimed;
end;
$$;

alter function public.claim_approved_member_provisioning_jobs(integer, integer) owner to postgres;
revoke all on function public.claim_approved_member_provisioning_jobs(integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.claim_approved_member_provisioning_jobs(integer, integer)
  to service_role;

create function public.release_approved_member_provisioning_claim(
  p_application_id uuid,
  p_claim_token uuid,
  p_error_code text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max_attempts constant integer := 8;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'account_provisioning_denied';
  end if;
  if p_application_id is null or p_claim_token is null then
    raise exception using errcode = '22023', message = 'provisioning_release_input_invalid';
  end if;
  if p_error_code is not null and p_error_code not in (
    'auth_user_missing',
    'email_not_confirmed',
    'account_conflict',
    'member_scope_mismatch',
    'project_scope_mismatch',
    'link_failed',
    'activation_failed'
  ) then
    raise exception using errcode = '22023', message = 'provisioning_release_input_invalid';
  end if;

  update membership_private.application_account_provisioning p
  set claim_token = null,
      claimed_until = null,
      attempt_count = case when p_error_code is not null then p.attempt_count + 1 else p.attempt_count end,
      last_error_code = coalesce(p_error_code, p.last_error_code),
      status = case
        when p_error_code is not null and p.attempt_count + 1 >= c_max_attempts then 'exhausted'
        when p_error_code is not null then 'failed'
        else p.status
      end,
      exhausted_at = case
        when p_error_code is not null and p.attempt_count + 1 >= c_max_attempts then clock_timestamp()
        else p.exhausted_at
      end,
      next_attempt_at = case
        when p_error_code is not null then membership_private.compute_provisioning_retry_at(p.attempt_count + 1)
        else p.next_attempt_at
      end,
      updated_at = clock_timestamp()
  where p.application_id = p_application_id
    and p.claim_token = p_claim_token;

  return found;
end;
$$;

alter function public.release_approved_member_provisioning_claim(uuid, uuid, text) owner to postgres;
revoke all on function public.release_approved_member_provisioning_claim(uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.release_approved_member_provisioning_claim(uuid, uuid, text)
  to service_role;

create function public.reset_exhausted_member_provisioning(
  p_application_id uuid,
  p_actor_auth_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_intent membership_private.application_account_provisioning%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_application_id is null
     or p_actor_auth_id is null then
    raise exception using errcode = '42501', message = 'account_provisioning_denied';
  end if;

  select * into v_intent
  from membership_private.application_account_provisioning p
  where p.application_id = p_application_id
  for update;
  if not found or v_intent.status <> 'exhausted' then
    return false;
  end if;

  if v_intent.applicant_auth_id = p_actor_auth_id
     or not (
       authorization_private.has_executive_permission_for_actor(
         p_actor_auth_id, 'membership_application.approve', v_intent.org_unit_id
       )
       or authorization_private.has_executive_permission_for_actor(
         p_actor_auth_id, 'executive.role.assign', v_intent.org_unit_id
       )
     ) then
    raise exception using errcode = '42501', message = 'account_provisioning_denied';
  end if;

  update membership_private.application_account_provisioning p
  set status = case when p.account_id is not null then 'linked' else 'pending' end,
      exhausted_at = null,
      attempt_count = 0,
      last_error_code = null,
      next_attempt_at = clock_timestamp(),
      claim_token = null,
      claimed_until = null,
      updated_at = clock_timestamp()
  where p.application_id = p_application_id;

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
    p_application_id,
    'membership_application.account_provisioning_reset',
    'succeeded',
    pg_catalog.gen_random_uuid()
  );

  return true;
end;
$$;

alter function public.reset_exhausted_member_provisioning(uuid, uuid) owner to postgres;
revoke all on function public.reset_exhausted_member_provisioning(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.reset_exhausted_member_provisioning(uuid, uuid)
  to service_role;

create function public.get_approved_member_provisioning_summary()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'account_provisioning_denied';
  end if;

  return pg_catalog.jsonb_build_object(
    'counts', coalesce((
      select pg_catalog.jsonb_object_agg(q.status, q.cnt)
      from (
        select status, count(*)::int as cnt
        from membership_private.application_account_provisioning
        group by status
      ) q
    ), '{}'::jsonb),
    'expiredLeases', (
      select count(*)::int
      from membership_private.application_account_provisioning
      where status in ('pending', 'linked', 'failed')
        and claimed_until is not null
        and claimed_until <= clock_timestamp()
    ),
    'oldestIncompleteAt', (
      select min(created_at)
      from membership_private.application_account_provisioning
      where status <> 'active'
    )
  );
end;
$$;

alter function public.get_approved_member_provisioning_summary() owner to postgres;
revoke all on function public.get_approved_member_provisioning_summary()
  from public, anon, authenticated, service_role;
grant execute on function public.get_approved_member_provisioning_summary()
  to service_role;
