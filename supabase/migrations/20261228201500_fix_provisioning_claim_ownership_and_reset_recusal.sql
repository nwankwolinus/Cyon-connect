-- Fixes provisioning claim-token ownership fencing and adds the missing recusal check
-- to public.reset_exhausted_member_provisioning.
--
-- LOCAL ONLY — not applied to any remote or hosted environment.

-- 1. Internal orchestrator supporting optional CAS claim-token fencing.
create function membership_private.provision_approved_member_account_impl(
  p_application_id uuid,
  p_actor_auth_id uuid,
  p_project_ref text,
  p_claim_token uuid default null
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
  v_clear_claim boolean;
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
  if p_claim_token is null then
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
  end if;

  select * into v_intent
  from membership_private.application_account_provisioning p
  where p.application_id = v_app.id
  for update;

  if not found then
    return query select v_app.id, null::uuid, 'failed'::text, null::text, 'claim_lost'::text, false;
    return;
  end if;

  -- Worker calls MUST still own the persisted claim token before mutating anything.
  if p_claim_token is not null and v_intent.claim_token is distinct from p_claim_token then
    return query select v_app.id, v_intent.account_id, v_intent.status, null::text, 'claim_lost'::text, false;
    return;
  end if;

  -- Inline calls (p_claim_token is null) must not clear another worker's live lease.
  v_clear_claim :=
    p_claim_token is not null
    or v_intent.claim_token is null
    or v_intent.claimed_until is null
    or v_intent.claimed_until <= clock_timestamp();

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
        claim_token = case when v_clear_claim then null else claim_token end,
        claimed_until = case when v_clear_claim then null else claimed_until end,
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
        claim_token = case when v_clear_claim then null else claim_token end,
        claimed_until = case when v_clear_claim then null else claimed_until end,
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
        claim_token = case when v_clear_claim then null else claim_token end,
        claimed_until = case when v_clear_claim then null else claimed_until end,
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
        claim_token = case when v_clear_claim then null else claim_token end,
        claimed_until = case when v_clear_claim then null else claimed_until end,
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
        claim_token = case when v_clear_claim then null else claim_token end,
        claimed_until = case when v_clear_claim then null else claimed_until end,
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
        claim_token = case when v_clear_claim then null else claim_token end,
        claimed_until = case when v_clear_claim then null else claimed_until end,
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
        claim_token = case when v_clear_claim then null else claim_token end,
        claimed_until = case when v_clear_claim then null else claimed_until end,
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
          claim_token = case when v_clear_claim then null else claim_token end,
          claimed_until = case when v_clear_claim then null else claimed_until end,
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
        claim_token = case when v_clear_claim then null else claim_token end,
        claimed_until = case when v_clear_claim then null else claimed_until end,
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
      claim_token = case when v_clear_claim then null else claim_token end,
      claimed_until = case when v_clear_claim then null else claimed_until end,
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

alter function membership_private.provision_approved_member_account_impl(uuid, uuid, text, uuid) owner to postgres;
revoke all on function membership_private.provision_approved_member_account_impl(uuid, uuid, text, uuid)
  from public, anon, authenticated, service_role;

-- Preserve the exact 3-arg signature for inline approval reconciliation & direct operator recovery.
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
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'account_provisioning_denied';
  end if;
  return query
  select * from membership_private.provision_approved_member_account_impl(
    p_application_id, p_actor_auth_id, p_project_ref, null
  );
end;
$$;

alter function public.provision_approved_member_account(uuid, uuid, text) owner to postgres;
revoke all on function public.provision_approved_member_account(uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.provision_approved_member_account(uuid, uuid, text)
  to service_role;

-- Worker-only entrypoint requiring an active matching claim_token (prevents stale workers
-- from completing, failing, or clearing a claim owned by a newer worker).
create function public.provision_claimed_member_account(
  p_application_id uuid,
  p_actor_auth_id uuid,
  p_project_ref text,
  p_claim_token uuid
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
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'account_provisioning_denied';
  end if;
  if p_claim_token is null then
    raise exception using errcode = '22023', message = 'provisioning_claim_token_required';
  end if;
  return query
  select * from membership_private.provision_approved_member_account_impl(
    p_application_id, p_actor_auth_id, p_project_ref, p_claim_token
  );
end;
$$;

alter function public.provision_claimed_member_account(uuid, uuid, text, uuid) owner to postgres;
revoke all on function public.provision_claimed_member_account(uuid, uuid, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.provision_claimed_member_account(uuid, uuid, text, uuid)
  to service_role;

-- 2. Add missing recusal check to public.reset_exhausted_member_provisioning.
create or replace function public.reset_exhausted_member_provisioning(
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

  if v_intent.applicant_auth_id = p_actor_auth_id then
    raise exception using errcode = '42501', message = 'account_provisioning_denied';
  end if;
  if exists (
    select 1 from membership_private.application_review_recusals r
    where r.application_id = v_intent.application_id
      and r.reviewer_auth_id = p_actor_auth_id
  ) then
    raise exception using errcode = '42501', message = 'reviewer_recused_from_application';
  end if;
  if not (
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
