-- Technical Admin (persisted internal position code: technical_director)
-- Adds existing membership review permissions to the role ceiling and active appointments.

create or replace function authorization_private.guard_technical_director_permission_ceiling()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT'
     and new.position_code = 'technical_director'
     and new.permission_code in (
       'membership_application.queue.read',
       'membership_application.details.read',
       'membership_application.approve',
       'membership_application.reject'
     ) then
    return new;
  end if;

  if (tg_op = 'DELETE' and old.position_code = 'technical_director')
     or (tg_op = 'UPDATE' and (old.position_code = 'technical_director' or new.position_code = 'technical_director'))
     or (tg_op = 'INSERT' and new.position_code = 'technical_director') then
    raise exception 'Technical Director permission ceiling is immutable';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

insert into authorization_private.executive_position_permission_ceiling(
  position_code, permission_code
) values
  ('technical_director', 'membership_application.queue.read'),
  ('technical_director', 'membership_application.details.read'),
  ('technical_director', 'membership_application.approve'),
  ('technical_director', 'membership_application.reject')
on conflict do nothing;

do $$
declare
  v_permission text;
  v_appointment authorization_private.executive_appointments%rowtype;
  v_grant_id uuid;
begin
  for v_appointment in
    select ap.*
    from authorization_private.executive_appointments ap
    where ap.position_code = 'technical_director'
      and ap.revoked_at is null
  loop
    foreach v_permission in array array[
      'membership_application.queue.read',
      'membership_application.details.read',
      'membership_application.approve',
      'membership_application.reject'
    ] loop
      if not exists (
        select 1
        from authorization_private.executive_permission_grants g
        where g.appointment_id = v_appointment.id
          and g.permission_code = v_permission
          and g.revoked_at is null
          and (g.expires_at is null or g.expires_at > clock_timestamp())
      ) then
        insert into authorization_private.executive_permission_grants(
          appointment_id,
          permission_code,
          granted_by_auth_user_id,
          granted_by_reference,
          grant_reference
        ) values (
          v_appointment.id,
          v_permission,
          null,
          'controlled-bootstrap:20261212110000',
          'Technical Admin membership approval authority'
        ) returning id into v_grant_id;

        insert into authorization_private.authorization_audit(
          actor_auth_user_id,
          actor_reference,
          action_code,
          resource_id,
          scope_id,
          outcome
        ) values (
          null,
          'controlled-migration:20261212110000',
          'executive.permission.grant',
          v_grant_id,
          v_appointment.org_unit_id,
          'allowed'
        );
      end if;
    end loop;
  end loop;
end;
$$;

create function authorization_private.ensure_technical_director_review_permissions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_permission text;
  v_grant_id uuid;
begin
  if coalesce(current_setting('cyon.td_legacy_activation', true), '') = 'true' then
    return new;
  end if;
  if new.position_code <> 'technical_director' or new.revoked_at is not null then
    return new;
  end if;

  foreach v_permission in array array[
    'membership_application.queue.read',
    'membership_application.details.read',
    'membership_application.approve',
    'membership_application.reject'
  ] loop
    insert into authorization_private.executive_permission_grants(
      appointment_id,
      permission_code,
      granted_by_auth_user_id,
      granted_by_reference,
      grant_reference
    )
    select
      new.id,
      v_permission,
      new.assigned_by_auth_user_id,
      coalesce(new.assigned_by_reference, 'authenticated-authorized-operation'),
      'Technical Admin membership approval authority'
    where not exists (
      select 1
      from authorization_private.executive_permission_grants g
      where g.appointment_id = new.id
        and g.permission_code = v_permission
        and g.revoked_at is null
    ) returning id into v_grant_id;

    if v_grant_id is not null then
      insert into authorization_private.authorization_audit(
        actor_auth_user_id,
        actor_reference,
        action_code,
        resource_id,
        scope_id,
        outcome
      ) values (
        new.assigned_by_auth_user_id,
        coalesce(new.assigned_by_reference, 'authenticated-authorized-operation'),
        'executive.permission.grant',
        v_grant_id,
        new.org_unit_id,
        'allowed'
      );
    end if;
  end loop;

  return new;
end;
$$;

create trigger ensure_technical_director_review_permissions
after insert on authorization_private.executive_appointments
for each row execute function authorization_private.ensure_technical_director_review_permissions();

alter function public.activate_initial_technical_director_as_owner(uuid,text,uuid)
  rename to activate_initial_technical_director_as_owner_legacy;

create or replace function public.activate_initial_technical_director_as_owner_legacy(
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
language plpgsql
security definer
set search_path = ''
as $$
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
    'membership_application.approve',
    'membership_application.details.read',
    'membership_application.guidance_consent.evidence.read',
    'membership_application.queue.read',
    'membership_application.reject',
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
    raise exception using errcode = 'P0001', message = 'Technical Director owner activation rejected.';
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
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result record;
  v_permission text;
  v_grant_id uuid;
  v_permissions text[];
begin
  select * into v_result
  from public.activate_initial_technical_director_as_owner_legacy(
    p_owner_auth_user_id, p_project_ref, p_operation_id
  );

  if v_result.appointment_id is not null then
    foreach v_permission in array array[
      'membership_application.queue.read',
      'membership_application.details.read',
      'membership_application.approve',
      'membership_application.reject'
    ] loop
      if not exists (
        select 1
        from authorization_private.executive_permission_grants g
        where g.appointment_id = v_result.appointment_id
          and g.permission_code = v_permission
          and g.revoked_at is null
      ) then
        insert into authorization_private.executive_permission_grants(
          appointment_id, permission_code, granted_by_auth_user_id,
          granted_by_reference, grant_reference
        ) values (
          v_result.appointment_id, v_permission, p_owner_auth_user_id,
          'authenticated-authorized-operation',
          'Technical Admin membership approval authority'
        ) returning id into v_grant_id;

        insert into authorization_private.authorization_audit(
          actor_auth_user_id, actor_reference, action_code,
          resource_id, scope_id, outcome
        ) values (
          p_owner_auth_user_id,
          'owner-authenticated-workflow:operation=' || p_operation_id::text,
          'executive.permission.grant',
          v_grant_id,
          v_result.scope_id,
          'allowed'
        );
      end if;
    end loop;
  end if;

  select coalesce(
    array_agg(g.permission_code order by g.permission_code),
    array[]::text[]
  ) into v_permissions
  from authorization_private.executive_permission_grants g
  where g.appointment_id = v_result.appointment_id
    and g.revoked_at is null
    and (g.expires_at is null or g.expires_at > clock_timestamp());

  return query select
    v_result.account_id,
    v_result.appointment_id,
    v_result.account_type,
    v_result.account_status,
    v_result.member_id,
    v_result.scope_id,
    v_permissions,
    v_result.idempotent;
end;
$$;

alter function public.activate_initial_technical_director_as_owner(uuid,text,uuid) owner to postgres;
revoke all on function public.activate_initial_technical_director_as_owner(uuid,text,uuid)
  from public, anon, authenticated;
grant execute on function public.activate_initial_technical_director_as_owner(uuid,text,uuid)
  to service_role;
