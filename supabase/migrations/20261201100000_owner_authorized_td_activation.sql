-- Owner-authenticated application workflow for the existing one-time TD bootstrap.
-- The browser never receives service-role or Vault material. This migration binds the
-- trusted owner designation to the fixed bootstrap subject, then exposes one
-- service-role-only transaction that reuses provisioning, activation and HMAC bootstrap.

alter table identity_private.technical_director_bootstrap_subject
  add column owner_auth_user_id uuid not null
    default '5cb21e18-b2db-4729-a981-d080b52f936c',
  add constraint technical_director_owner_is_bootstrap_subject_ck
    check (owner_auth_user_id = auth_user_id);

create trigger technical_director_bootstrap_subject_immutable
before update or delete on identity_private.technical_director_bootstrap_subject
for each row execute function identity_private.reject_identity_operation_mutation();

create function authorization_private.guard_technical_director_permission_ceiling()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (tg_op = 'DELETE' and old.position_code = 'technical_director')
     or (tg_op = 'UPDATE' and (old.position_code = 'technical_director' or new.position_code = 'technical_director'))
     or (tg_op = 'INSERT' and new.position_code = 'technical_director') then
    raise exception 'Technical Director permission ceiling is immutable';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger technical_director_permission_ceiling_immutable
before insert or update or delete on authorization_private.executive_position_permission_ceiling
for each row execute function authorization_private.guard_technical_director_permission_ceiling();

do $$
declare v_permissions text[];
begin
  select array_agg(permission_code order by permission_code) into v_permissions
  from authorization_private.executive_position_permission_ceiling
  where position_code = 'technical_director';
  if v_permissions <> array[
    'executive.contingency.activate',
    'executive.permission.grant',
    'executive.permission.revoke',
    'executive.role.assign',
    'executive.role.revoke',
    'membership_application.guidance_consent.evidence.read',
    'membership_application.safeguarding.read',
    'membership_review_security_audit.read'
  ]::text[] then
    raise exception 'Technical Director permission ceiling does not match the approved eight permissions';
  end if;
end;
$$;

create function public.activate_initial_technical_director_as_owner(
  p_owner_auth_user_id uuid,
  p_project_ref text,
  p_operation_id uuid
)
returns table (
  account_id uuid,
  appointment_id uuid,
  account_type text,
  account_status text,
  member_id uuid,
  scope_id uuid,
  permission_codes text[],
  idempotent boolean
)
language plpgsql security definer set search_path = '' as $$
declare
  v_subject identity_private.technical_director_bootstrap_subject%rowtype;
  v_account public.user_accounts%rowtype;
  v_appointment authorization_private.executive_appointments%rowtype;
  v_state authorization_private.technical_director_bootstrap_state%rowtype;
  v_manifest jsonb;
  v_secret jsonb;
  v_key bytea;
  v_payload bytea;
  v_mac bytea;
  v_operation_id uuid;
  v_provision_operation_id uuid;
  v_activation_operation_id uuid;
  v_owner_reference text;
  v_identity_reference text;
  v_appointment_reference text;
  v_account_id uuid;
  v_appointment_id uuid;
  v_account_status text;
  v_grants text[];
  v_issued timestamptz;
  v_expires timestamptz;
  v_expected_permissions constant text[] := array[
    'executive.contingency.activate',
    'executive.permission.grant',
    'executive.permission.revoke',
    'executive.role.assign',
    'executive.role.revoke',
    'membership_application.guidance_consent.evidence.read',
    'membership_application.safeguarding.read',
    'membership_review_security_audit.read'
  ];
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_owner_auth_user_id is null
     or p_project_ref is distinct from 'crfcglxcsnmeovnipnko'
     or p_operation_id is null then
    raise exception using errcode = '42501', message = 'Technical Director owner activation rejected.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('initial-technical-director-owner-activation', 0)
  );
  select * into v_subject
  from identity_private.technical_director_bootstrap_subject
  where singleton for update;
  if not found
     or p_owner_auth_user_id <> v_subject.owner_auth_user_id
     or p_owner_auth_user_id <> v_subject.auth_user_id
     or p_project_ref <> v_subject.project_ref
     or not exists (
       select 1 from auth.users au
       where au.id = v_subject.auth_user_id
         and au.email_confirmed_at is not null
         and lower(au.email) = v_subject.expected_email
     )
     or not exists (
       select 1 from public.org_units ou
       where ou.id = v_subject.scope_id and ou.unit_type = 'parish'
         and ou.name = 'SS Joachim and Anne Catholic Church, Ijegun'
     ) then
    raise exception using errcode = '42501', message = 'Technical Director owner activation rejected.';
  end if;

  v_operation_id := p_operation_id;
  v_provision_operation_id := md5(p_operation_id::text || ':provision')::uuid;
  v_activation_operation_id := md5(p_operation_id::text || ':activate')::uuid;
  v_owner_reference := 'owner-authenticated:' || p_owner_auth_user_id::text || ':operation:' || p_operation_id::text;
  v_identity_reference := 'supabase-auth.getUser:confirmed:' || p_owner_auth_user_id::text;
  v_appointment_reference := 'technical_director:owner-activation:' || p_operation_id::text;

  select * into v_account
  from public.user_accounts ua
  where ua.auth_user_id = v_subject.auth_user_id
  for update;
  if not found then
    select provisioned.account_id, provisioned.account_status
      into v_account_id, v_account_status
    from public.provision_non_member_executive_account(
      v_subject.auth_user_id, v_subject.expected_email, v_subject.scope_id,
      v_subject.project_ref, v_provision_operation_id, v_owner_reference, v_identity_reference
    ) provisioned;
    select * into v_account from public.user_accounts ua where ua.id = v_account_id for update;
  elsif v_account.account_type <> 'non_member_executive' or v_account.member_id is not null
     or v_account.account_status not in ('pending_activation', 'active') then
    raise exception using errcode = 'P0001', message = 'Technical Director owner activation rejected.';
  end if;

  if v_account.account_status = 'pending_activation' then
    if not exists (
      select 1 from identity_private.application_identity_provisioning_operations op
      where op.auth_user_id = v_subject.auth_user_id and op.account_id = v_account.id
        and op.account_type = 'non_member_executive' and op.operation_type = 'account_linked'
        and op.member_id is null and op.org_unit_id = v_subject.scope_id
        and op.project_ref = v_subject.project_ref
    ) then
      raise exception using errcode = 'P0001', message = 'Technical Director owner activation rejected.';
    end if;
    perform 1 from public.activate_non_member_executive_account(
      v_subject.auth_user_id, v_account.id, v_subject.scope_id, v_subject.project_ref,
      v_activation_operation_id, v_owner_reference, v_identity_reference
    );
    select * into v_account from public.user_accounts ua where ua.id = v_account.id for update;
  elsif not exists (
    select 1 from identity_private.application_identity_provisioning_operations op
    where op.auth_user_id = v_subject.auth_user_id and op.account_id = v_account.id
      and op.account_type = 'non_member_executive' and op.operation_type = 'account_activated'
      and op.account_status = 'active' and op.member_id is null
      and op.org_unit_id = v_subject.scope_id and op.project_ref = v_subject.project_ref
  ) then
    raise exception using errcode = 'P0001', message = 'Technical Director owner activation rejected.';
  end if;

  select * into v_state from authorization_private.technical_director_bootstrap_state
  where singleton for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Technical Director owner activation rejected.';
  end if;
  select * into v_appointment from authorization_private.executive_appointments ap
  where ap.position_code = 'technical_director' and ap.revoked_at is null
  for update;
  if found then
    select coalesce(array_agg(grant_row.permission_code order by grant_row.permission_code), array[]::text[])
      into v_grants
    from authorization_private.executive_permission_grants grant_row
    where grant_row.appointment_id = v_appointment.id and grant_row.revoked_at is null
      and (grant_row.expires_at is null or grant_row.expires_at > clock_timestamp());
    if v_appointment.account_id <> v_account.id or v_appointment.org_unit_id <> v_subject.scope_id
       or v_grants <> v_expected_permissions
       or v_state.consumed_at is null
       or not exists (
         select 1 from authorization_private.technical_director_bootstrap_operations operation
         where operation.appointment_id = v_appointment.id
           and operation.target_auth_user_id = v_subject.auth_user_id
           and operation.target_account_id = v_account.id
           and operation.scope_id = v_subject.scope_id and operation.project_ref = v_subject.project_ref
       ) then
      raise exception using errcode = 'P0001', message = 'Technical Director owner activation rejected.';
    end if;
    if not exists (
      select 1 from authorization_private.authorization_audit audit
      where audit.actor_auth_user_id = p_owner_auth_user_id
        and audit.actor_reference = 'owner-authenticated-workflow:operation=' || p_operation_id::text
        and audit.action_code = 'executive.technical_director.bootstrap'
        and audit.resource_id = v_appointment.id and audit.scope_id = v_subject.scope_id
        and audit.outcome = 'allowed'
    ) then
      insert into authorization_private.authorization_audit(
        actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome
      ) values (
        p_owner_auth_user_id, 'owner-authenticated-workflow:operation=' || p_operation_id::text,
        'executive.technical_director.bootstrap', v_appointment.id, v_subject.scope_id, 'allowed'
      );
    end if;
    return query select v_account.id, v_appointment.id, v_account.account_type,
      v_account.account_status, v_account.member_id, v_subject.scope_id, v_grants, true;
    return;
  end if;

  if v_state.consumed_at is not null or v_state.project_ref <> v_subject.project_ref then
    raise exception using errcode = 'P0001', message = 'Technical Director owner activation rejected.';
  end if;

  v_issued := date_trunc('milliseconds', clock_timestamp());
  v_expires := v_issued + interval '5 minutes';
  v_manifest := jsonb_build_object(
    'version', 'cyon-technical-director-bootstrap/v2',
    'project_ref', v_subject.project_ref,
    'operation_id', v_operation_id::text,
    'target_auth_user_id', v_subject.auth_user_id::text,
    'target_account_id', v_account.id::text,
    'target_account_type', 'non_member_executive',
    'target_org_unit_id', v_subject.scope_id::text,
    'appointment_reference', v_appointment_reference,
    'owner_confirmation_reference', v_owner_reference,
    'identity_verification_reference', v_identity_reference,
    'issued_at', to_char(v_issued at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'expires_at', to_char(v_expires at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'permission_ceiling', 'executive.role.assign,executive.role.revoke,executive.permission.grant,executive.permission.revoke,executive.contingency.activate,membership_application.guidance_consent.evidence.read,membership_application.safeguarding.read,membership_review_security_audit.read'
  );
  select decrypted_secret::jsonb into v_secret
  from vault.decrypted_secrets where name = 'cyon-technical-director-bootstrap-v1';
  if not found or v_secret ->> 'project_ref' <> v_subject.project_ref
     or v_secret ->> 'hmac_key_base64' is null then
    raise exception using errcode = 'P0001', message = 'Technical Director owner activation rejected.';
  end if;
  v_key := pg_catalog.decode(v_secret ->> 'hmac_key_base64', 'base64');
  if octet_length(v_key) < 32 then
    raise exception using errcode = 'P0001', message = 'Technical Director owner activation rejected.';
  end if;
  v_payload := authorization_private.bootstrap_manifest_bytes(v_manifest);
  v_mac := extensions.hmac(v_payload, v_key, 'sha256');

  v_appointment_id := public.bootstrap_initial_technical_director(v_manifest, pg_catalog.encode(v_mac, 'hex'));

  select coalesce(array_agg(grant_row.permission_code order by grant_row.permission_code), array[]::text[])
    into v_grants
  from authorization_private.executive_permission_grants grant_row
  where grant_row.appointment_id = v_appointment_id and grant_row.revoked_at is null
    and (grant_row.expires_at is null or grant_row.expires_at > clock_timestamp());
  if v_grants <> v_expected_permissions
     or not exists (
       select 1 from public.user_accounts ua where ua.id = v_account.id
         and ua.auth_user_id = v_subject.auth_user_id and ua.account_type = 'non_member_executive'
         and ua.member_id is null and ua.account_status = 'active'
     )
     or not exists (
       select 1 from authorization_private.technical_director_bootstrap_state
       where singleton and consumed_at is not null and operation_id = v_operation_id
     ) then
    raise exception using errcode = 'P0001', message = 'Technical Director owner activation rejected.';
  end if;

  -- Attribute the protected bootstrap audit to the authenticated owner as well as the
  -- existing system bootstrap event. Both rows are transactionally committed or rolled back.
  insert into authorization_private.authorization_audit(
    actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome
  ) values (
    p_owner_auth_user_id, 'owner-authenticated-workflow:operation=' || p_operation_id::text,
    'executive.technical_director.bootstrap', v_appointment_id, v_subject.scope_id, 'allowed'
  );

  return query select v_account.id, v_appointment_id, 'non_member_executive'::text,
    'active'::text, null::uuid, v_subject.scope_id, v_grants, false;
end;
$$;

create function public.verify_initial_technical_director_owner_activation(
  p_owner_auth_user_id uuid,
  p_project_ref text
)
returns table (
  owner_auth_user_id uuid,
  target_auth_user_id uuid,
  target_email text,
  auth_identity_confirmed boolean,
  project_ref text,
  account_id uuid,
  account_type text,
  account_status text,
  member_id uuid,
  appointment_id uuid,
  position_code text,
  scope_id uuid,
  permission_codes text[],
  bootstrap_consumed boolean,
  provisioning_history_present boolean,
  activation_history_present boolean,
  authority_history_present boolean,
  owner_audit_present boolean
)
language sql stable security definer set search_path = '' as $$
  select subject.owner_auth_user_id, subject.auth_user_id, subject.expected_email,
    exists (select 1 from auth.users au where au.id = subject.auth_user_id
      and au.email_confirmed_at is not null and lower(au.email) = subject.expected_email),
    subject.project_ref, account_row.id, account_row.account_type, account_row.account_status,
    account_row.member_id, appointment.id, appointment.position_code, appointment.org_unit_id,
    coalesce(grants.permission_codes, array[]::text[]),
    state.consumed_at is not null,
    exists (select 1 from identity_private.application_identity_provisioning_operations op
      where op.auth_user_id = subject.auth_user_id and op.account_id = account_row.id
        and op.operation_type = 'account_linked' and op.account_type = 'non_member_executive'
        and op.member_id is null and op.project_ref = subject.project_ref and op.org_unit_id = subject.scope_id),
    exists (select 1 from identity_private.application_identity_provisioning_operations op
      where op.auth_user_id = subject.auth_user_id and op.account_id = account_row.id
        and op.operation_type = 'account_activated' and op.account_type = 'non_member_executive'
        and op.account_status = 'active' and op.member_id is null
        and op.project_ref = subject.project_ref and op.org_unit_id = subject.scope_id),
    exists (select 1 from authorization_private.executive_authority_history history
      where history.subject_account_id = account_row.id and history.appointment_id = appointment.id
        and history.position_code = 'technical_director'
        and history.event_type = 'technical_director_bootstrapped'
        and history.scope_id = subject.scope_id),
    exists (select 1 from authorization_private.authorization_audit audit
      where audit.actor_auth_user_id = subject.owner_auth_user_id
        and audit.action_code = 'executive.technical_director.bootstrap'
        and audit.resource_id = appointment.id and audit.scope_id = subject.scope_id
        and audit.outcome = 'allowed')
  from identity_private.technical_director_bootstrap_subject subject
  join public.user_accounts account_row on account_row.auth_user_id = subject.auth_user_id
  join authorization_private.executive_appointments appointment
    on appointment.account_id = account_row.id and appointment.position_code = 'technical_director'
      and appointment.org_unit_id = subject.scope_id and appointment.revoked_at is null
  join authorization_private.technical_director_bootstrap_state state on state.singleton
  left join lateral (
    select array_agg(grant_row.permission_code order by grant_row.permission_code) as permission_codes
    from authorization_private.executive_permission_grants grant_row
    where grant_row.appointment_id = appointment.id and grant_row.revoked_at is null
      and (grant_row.expires_at is null or grant_row.expires_at > statement_timestamp())
  ) grants on true
  where subject.singleton and subject.owner_auth_user_id = p_owner_auth_user_id
    and subject.project_ref = p_project_ref
    and exists (select 1 from authorization_private.technical_director_bootstrap_operations operation
      where operation.appointment_id = appointment.id and operation.target_auth_user_id = subject.auth_user_id
        and operation.target_account_id = account_row.id and operation.scope_id = subject.scope_id
        and operation.project_ref = subject.project_ref)
$$;

alter function public.activate_initial_technical_director_as_owner(uuid,text,uuid) owner to postgres;
alter function public.verify_initial_technical_director_owner_activation(uuid,text) owner to postgres;
alter function authorization_private.guard_technical_director_permission_ceiling() owner to postgres;
revoke all on function authorization_private.guard_technical_director_permission_ceiling() from public, anon, authenticated, service_role;
revoke all on function public.activate_initial_technical_director_as_owner(uuid,text,uuid) from public, anon, authenticated;
revoke all on function public.verify_initial_technical_director_owner_activation(uuid,text) from public, anon, authenticated;
grant execute on function public.activate_initial_technical_director_as_owner(uuid,text,uuid) to service_role;
grant execute on function public.verify_initial_technical_director_owner_activation(uuid,text) to service_role;

comment on column identity_private.technical_director_bootstrap_subject.owner_auth_user_id is
  'Migration-controlled owner designation for the single initial TD activation; bound to the fixed bootstrap subject and not writable through application roles.';
comment on function public.activate_initial_technical_director_as_owner(uuid,text,uuid) is
  'Service-role-only server workflow. Reuses fixed-target provisioning and activation, signs the existing v2 manifest inside PostgreSQL with Vault, invokes the one-time TD bootstrap, and verifies exact scope/grants in one transaction.';
comment on function public.verify_initial_technical_director_owner_activation(uuid,text) is
  'Service-role-only safe read-back of the initial TD owner workflow result. Returns no secret, Vault value, member data or unrelated account data.';
