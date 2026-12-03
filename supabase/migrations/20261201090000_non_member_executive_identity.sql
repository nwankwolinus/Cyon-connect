-- Add a narrowly classified non-member executive account path.
-- Existing identities remain member accounts; this migration never creates a member.

alter table public.user_accounts
  add column account_type text not null default 'member';

alter table public.user_accounts
  alter column member_id drop not null;

alter table public.user_accounts
  add constraint user_accounts_account_type_ck
    check (account_type in ('member', 'non_member_executive')),
  add constraint user_accounts_account_member_shape_ck
    check (
      (account_type = 'member' and member_id is not null)
      or (account_type = 'non_member_executive' and member_id is null)
    );

drop trigger user_accounts_immutable on public.user_accounts;
create trigger user_accounts_immutable before update on public.user_accounts
  for each row execute function public.reject_column_change('id', 'auth_user_id', 'member_id', 'account_type', 'created_at');

-- Provisioning provenance can describe either member-account operations or a
-- non-member executive account. The latter must not carry a member or status.
alter table identity_private.application_identity_provisioning_operations
  add column account_type text not null default 'member';
alter table identity_private.application_identity_provisioning_operations
  alter column member_id drop not null,
  alter column membership_status drop not null;
alter table identity_private.application_identity_provisioning_operations
  add constraint application_identity_operations_account_type_ck
    check (account_type in ('member', 'non_member_executive')),
  add constraint application_identity_operations_account_shape_ck
    check (
      (account_type = 'member' and member_id is not null and membership_status = 'active')
      or (account_type = 'non_member_executive' and member_id is null and membership_status is null)
    );

alter table authorization_private.authorization_audit
  drop constraint authorization_audit_action_code_check,
  add constraint authorization_audit_action_code_check check (action_code in (
    'membership_application.guidance_consent.verify',
    'membership_application.guidance_consent.evidence.read',
    'membership_application.guidance_consent.status.read',
    'executive.role.assign','executive.role.revoke',
    'executive.permission.grant','executive.permission.revoke','membership_review_security_audit.read',
    'executive.technical_director.bootstrap',
    'executive.non_member_account.provision','executive.non_member_account.activate'
  ));

-- Executive authorization recognizes a non-member account only when its explicit
-- classification shape is valid, its account is active, and it has the same
-- active appointment, parish scope, ceiling entry, and live grant as any member.
create or replace function authorization_private.has_executive_permission(p_permission text, p_scope uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1
    from public.user_accounts ua
    join authorization_private.executive_appointments ap
      on ap.account_id = ua.id and ap.org_unit_id = p_scope and ap.revoked_at is null
    join authorization_private.executive_position_permission_ceiling ceiling
      on ceiling.position_code = ap.position_code and ceiling.permission_code = p_permission
    join authorization_private.executive_permission_grants grant_row
      on grant_row.appointment_id = ap.id and grant_row.permission_code = p_permission
      and grant_row.revoked_at is null and (grant_row.expires_at is null or grant_row.expires_at > clock_timestamp())
    join public.org_units scope_unit on scope_unit.id = ap.org_unit_id and scope_unit.unit_type = 'parish'
    where ua.auth_user_id = auth.uid() and ua.account_status = 'active'
      and (
        (ua.account_type = 'member' and ua.member_id is not null and exists (
          select 1 from public.members m where m.id = ua.member_id and m.membership_status = 'active'
        ))
        or (ua.account_type = 'non_member_executive' and ua.member_id is null)
      )
  )
$$;

create or replace function authorization_private.lock_executive_permission(p_permission text, p_scope uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return false; end if;
  perform 1
  from public.user_accounts ua
  join authorization_private.executive_appointments ap
    on ap.account_id = ua.id and ap.org_unit_id = p_scope and ap.revoked_at is null
  join authorization_private.executive_position_permission_ceiling ceiling
    on ceiling.position_code = ap.position_code and ceiling.permission_code = p_permission
  join authorization_private.executive_permission_grants grant_row
    on grant_row.appointment_id = ap.id and grant_row.permission_code = p_permission
    and grant_row.revoked_at is null and (grant_row.expires_at is null or grant_row.expires_at > clock_timestamp())
  join public.org_units scope_unit on scope_unit.id = ap.org_unit_id and scope_unit.unit_type = 'parish'
  where ua.auth_user_id = auth.uid() and ua.account_status = 'active'
    and (
      (ua.account_type = 'member' and ua.member_id is not null and exists (
        select 1 from public.members m where m.id = ua.member_id and m.membership_status = 'active'
      ))
      or (ua.account_type = 'non_member_executive' and ua.member_id is null)
    )
  for share of ua, ap, grant_row;
  return found;
end;
$$;

create or replace function authorization_private.authorized_actor_account(p_auth_user_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select ua.id from public.user_accounts ua
  where ua.auth_user_id = p_auth_user_id and ua.account_status = 'active'
    and (
      (ua.account_type = 'member' and ua.member_id is not null and exists (
        select 1 from public.members m where m.id = ua.member_id and m.membership_status = 'active'
      ))
      or (ua.account_type = 'non_member_executive' and ua.member_id is null)
    )
$$;

create or replace function public.assign_cyon_executive_role(
  p_target_account_id uuid, p_position_code text, p_scope_id uuid, p_appointment_reference text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_actor_account uuid; v_appointment uuid;
begin
  v_actor_account := authorization_private.authorized_actor_account(v_actor);
  if v_actor is null or v_actor_account is null or p_target_account_id = v_actor_account
     or p_position_code is null or p_position_code = 'technical_director'
     or p_scope_id is null or p_appointment_reference is null
     or length(btrim(p_appointment_reference)) not between 1 and 200
     or not exists (select 1 from public.org_units where id = p_scope_id and unit_type = 'parish')
     or not authorization_private.lock_executive_permission('executive.role.assign', p_scope_id) then
    raise exception using errcode = '42501', message = 'Executive role assignment denied.';
  end if;
  if not exists (
    select 1 from public.user_accounts ua
    where ua.id = p_target_account_id and ua.account_status = 'active'
      and (
        (ua.account_type = 'member' and ua.member_id is not null and exists (
          select 1 from public.members m where m.id = ua.member_id
            and m.membership_status = 'active' and m.org_unit_id = p_scope_id and m.org_unit_type = 'parish'
        ))
        or (ua.account_type = 'non_member_executive' and ua.member_id is null)
      )
  ) then raise exception using errcode = '42501', message = 'Executive role assignment denied.'; end if;
  if p_position_code not in (
    'parish_priest','president','secretary','pro','financial_secretary','provost','welfare',
    'socials','faith_formator','treasurer','youth_chaplain','other_executive'
  ) then raise exception using errcode = '22023', message = 'Invalid executive position.'; end if;
  if exists (select 1 from authorization_private.executive_appointments
             where account_id = p_target_account_id and org_unit_id = p_scope_id and revoked_at is null) then
    raise exception using errcode = '23505', message = 'An active executive appointment already exists for this account and scope.';
  end if;
  insert into authorization_private.executive_appointments(
    account_id, position_code, org_unit_id, appointment_reference, assigned_by_auth_user_id, assigned_by_reference
  ) values (p_target_account_id, p_position_code, p_scope_id, btrim(p_appointment_reference), v_actor, 'authenticated-authorized-operation')
  returning id into v_appointment;
  insert into authorization_private.authorization_audit(actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome)
  values (v_actor, 'authenticated-authorized-operation', 'executive.role.assign', v_appointment, p_scope_id, 'allowed');
  return v_appointment;
end;
$$;

create or replace function public.transfer_technical_director(
  p_successor_account_id uuid, p_scope_id uuid, p_appointment_reference text,
  p_transfer_reference text, p_identity_verification_reference text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_actor_account uuid;
  v_current authorization_private.executive_appointments%rowtype;
  v_successor public.user_accounts%rowtype;
  v_new_appointment uuid;
  v_permission text;
begin
  v_actor_account := authorization_private.authorized_actor_account(v_actor);
  if v_actor is null or v_actor_account is null or p_successor_account_id = v_actor_account
     or p_scope_id is null
     or p_appointment_reference is null or length(btrim(p_appointment_reference)) not between 1 and 200
     or p_transfer_reference is null or length(btrim(p_transfer_reference)) not between 1 and 200
     or p_identity_verification_reference is null or length(btrim(p_identity_verification_reference)) not between 1 and 200
     or not exists (select 1 from public.org_units where id = p_scope_id and unit_type = 'parish')
     or not authorization_private.lock_executive_permission('executive.role.assign', p_scope_id)
     or not authorization_private.lock_executive_permission('executive.role.revoke', p_scope_id) then
    raise exception using errcode = '42501', message = 'Technical Director transfer denied.';
  end if;
  select * into v_current from authorization_private.executive_appointments
  where position_code = 'technical_director' and org_unit_id = p_scope_id and revoked_at is null for update;
  if not found or v_current.account_id <> v_actor_account then
    raise exception using errcode = '42501', message = 'Technical Director transfer denied.';
  end if;
  select * into v_successor from public.user_accounts
  where id = p_successor_account_id and account_status = 'active' for update;
  if not found or not (
    (v_successor.account_type = 'member' and v_successor.member_id is not null and exists (
      select 1 from public.members m where m.id = v_successor.member_id
        and m.org_unit_id = p_scope_id and m.org_unit_type = 'parish' and m.membership_status = 'active'
    ))
    or (v_successor.account_type = 'non_member_executive' and v_successor.member_id is null)
  ) then raise exception using errcode = '42501', message = 'Technical Director transfer denied.'; end if;

  update authorization_private.executive_appointments
  set revoked_by_auth_user_id = v_actor, revoked_at = clock_timestamp(),
      revocation_reference = btrim(p_transfer_reference)
  where id = v_current.id;
  insert into authorization_private.executive_appointments(
    account_id, position_code, org_unit_id, appointment_reference,
    assigned_by_auth_user_id, assigned_by_reference
  ) values (
    v_successor.id, 'technical_director', p_scope_id,
    btrim(p_appointment_reference) || '; identity=' || btrim(p_identity_verification_reference),
    v_actor, 'authenticated-authorized-operation'
  ) returning id into v_new_appointment;

  foreach v_permission in array array[
    'executive.role.assign','executive.role.revoke','executive.permission.grant','executive.permission.revoke',
    'executive.contingency.activate','membership_application.guidance_consent.evidence.read',
    'membership_application.safeguarding.read','membership_review_security_audit.read'
  ] loop
    insert into authorization_private.executive_permission_grants(
      appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference
    ) values (
      v_new_appointment, v_permission, v_actor, 'authenticated-authorized-operation',
      btrim(p_transfer_reference) || '; identity=' || btrim(p_identity_verification_reference)
    );
  end loop;
  insert into authorization_private.authorization_audit(actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome)
  values (v_actor, 'authenticated-authorized-operation', 'executive.role.revoke', v_current.id, p_scope_id, 'allowed'),
         (v_actor, 'authenticated-authorized-operation', 'executive.role.assign', v_new_appointment, p_scope_id, 'allowed');
  return v_new_appointment;
end;
$$;

create or replace function public.grant_cyon_executive_permission(
  p_target_account_id uuid, p_permission_code text, p_scope_id uuid,
  p_grant_reference text, p_expires_at timestamptz default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_actor_account uuid; v_target_appointment uuid; v_grant uuid;
begin
  v_actor_account := authorization_private.authorized_actor_account(v_actor);
  if v_actor is null or v_actor_account is null or p_target_account_id = v_actor_account
     or p_scope_id is null or p_permission_code is null or p_grant_reference is null
     or length(btrim(p_grant_reference)) not between 1 and 200
     or (p_expires_at is not null and p_expires_at <= clock_timestamp())
     or not exists (select 1 from public.org_units where id = p_scope_id and unit_type = 'parish')
     or not authorization_private.lock_executive_permission('executive.permission.grant', p_scope_id) then
    raise exception using errcode = '42501', message = 'Executive permission grant denied.';
  end if;
  select ap.id into v_target_appointment
  from authorization_private.executive_appointments ap
  join authorization_private.executive_position_permission_ceiling ceiling
    on ceiling.position_code = ap.position_code and ceiling.permission_code = p_permission_code
  where ap.account_id = p_target_account_id and ap.org_unit_id = p_scope_id and ap.revoked_at is null
  for update of ap;
  if not found then raise exception using errcode = '42501', message = 'Executive permission grant denied.'; end if;
  if exists (
    select 1 from authorization_private.executive_appointments actor_ap
    join authorization_private.executive_permission_grants actor_grant
      on actor_grant.appointment_id = actor_ap.id and actor_grant.permission_code = 'executive.permission.grant'
      and actor_grant.revoked_at is null and (actor_grant.expires_at is null or actor_grant.expires_at > clock_timestamp())
    where actor_ap.account_id = v_actor_account and actor_ap.position_code = 'president'
      and actor_ap.org_unit_id = p_scope_id and actor_ap.revoked_at is null
  ) and exists (select 1 from authorization_private.executive_appointments where id = v_target_appointment and position_code = 'technical_director') then
    raise exception using errcode = '42501', message = 'Executive permission grant denied.';
  end if;
  if p_permission_code in ('executive.permission.grant', 'executive.permission.revoke')
     and exists (
       select 1 from authorization_private.executive_appointments actor_ap
       join authorization_private.executive_permission_grants actor_grant
         on actor_grant.appointment_id = actor_ap.id
        and actor_grant.permission_code = 'executive.permission.grant'
        and actor_grant.revoked_at is null
        and (actor_grant.expires_at is null or actor_grant.expires_at > clock_timestamp())
       where actor_ap.account_id = v_actor_account and actor_ap.position_code = 'president'
         and actor_ap.org_unit_id = p_scope_id and actor_ap.revoked_at is null
     ) then
    raise exception using errcode = '42501', message = 'Executive permission grant denied.';
  end if;
  insert into authorization_private.executive_permission_grants(
    appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference, expires_at
  ) values (v_target_appointment, p_permission_code, v_actor, 'authenticated-authorized-operation', btrim(p_grant_reference), p_expires_at)
  returning id into v_grant;
  insert into authorization_private.authorization_audit(actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome)
  values (v_actor, 'authenticated-authorized-operation', 'executive.permission.grant', v_grant, p_scope_id, 'allowed');
  return v_grant;
end;
$$;

-- Create a pending application account only for the fixed, owner-approved TD
-- Auth subject. This does not create membership or executive authority.
create function public.provision_non_member_executive_account(
  p_auth_user_id uuid, p_expected_email text, p_scope_id uuid, p_project_ref text,
  p_operation_id uuid, p_approval_reference text, p_identity_verification_reference text
)
returns table (account_id uuid, account_status text)
language plpgsql security definer set search_path = '' as $$
declare v_account_id uuid; v_subject identity_private.technical_director_bootstrap_subject%rowtype; v_email text;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_auth_user_id is null or p_expected_email is null
     or p_scope_id is null or p_project_ref is null or p_operation_id is null
     or p_approval_reference is null or length(btrim(p_approval_reference)) not between 1 and 200
     or p_identity_verification_reference is null or length(btrim(p_identity_verification_reference)) not between 1 and 200 then
    raise exception using errcode = 'P0001', message = 'Non-member executive account provisioning rejected.';
  end if;
  select * into v_subject from identity_private.technical_director_bootstrap_subject where singleton;
  if not found or p_auth_user_id <> v_subject.auth_user_id or lower(btrim(p_expected_email)) <> v_subject.expected_email
     or p_scope_id <> v_subject.scope_id or p_project_ref <> v_subject.project_ref
     or not exists (select 1 from public.org_units where id = p_scope_id and unit_type = 'parish'
       and name = 'SS Joachim and Anne Catholic Church, Ijegun') then
    raise exception using errcode = 'P0001', message = 'Non-member executive account provisioning rejected.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('application-account-link:' || p_auth_user_id::text, 0));
  select lower(email) into v_email from auth.users
  where id = p_auth_user_id and email_confirmed_at is not null for key share;
  if not found or v_email is distinct from v_subject.expected_email
     or exists (select 1 from public.user_accounts where auth_user_id = p_auth_user_id)
     or exists (select 1 from identity_private.application_identity_provisioning_operations where operation_id = p_operation_id) then
    raise exception using errcode = 'P0001', message = 'Non-member executive account provisioning rejected.';
  end if;
  insert into public.user_accounts(auth_user_id, account_type, member_id, account_status)
  values (p_auth_user_id, 'non_member_executive', null, 'pending_activation') returning id into v_account_id;
  insert into identity_private.application_identity_provisioning_operations(
    operation_id, operation_type, auth_user_id, account_id, account_type, member_id, org_unit_id,
    account_status, membership_status, project_ref, approval_reference,
    identity_verification_reference, operator_db_role
  ) values (
    p_operation_id, 'account_linked', p_auth_user_id, v_account_id, 'non_member_executive', null, p_scope_id,
    'pending_activation', null, p_project_ref, btrim(p_approval_reference),
    btrim(p_identity_verification_reference), auth.role()
  );
  insert into authorization_private.authorization_audit(
    actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome
  ) values (
    null, 'controlled-service-provisioning:operation=' || p_operation_id::text,
    'executive.non_member_account.provision', v_account_id, p_scope_id, 'allowed'
  );
  return query select v_account_id, 'pending_activation'::text;
exception when others then
  raise exception using errcode = 'P0001', message = 'Non-member executive account provisioning rejected.';
end;
$$;

create function public.activate_non_member_executive_account(
  p_auth_user_id uuid, p_account_id uuid, p_scope_id uuid, p_project_ref text,
  p_operation_id uuid, p_approval_reference text, p_identity_verification_reference text
)
returns table (account_id uuid, account_status text)
language plpgsql security definer set search_path = '' as $$
declare v_account public.user_accounts%rowtype; v_subject identity_private.technical_director_bootstrap_subject%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_auth_user_id is null or p_account_id is null
     or p_scope_id is null or p_project_ref is null or p_operation_id is null
     or p_approval_reference is null or length(btrim(p_approval_reference)) not between 1 and 200
     or p_identity_verification_reference is null or length(btrim(p_identity_verification_reference)) not between 1 and 200 then
    raise exception using errcode = 'P0001', message = 'Non-member executive account activation rejected.';
  end if;
  select * into v_subject from identity_private.technical_director_bootstrap_subject where singleton;
  if not found or p_auth_user_id <> v_subject.auth_user_id or p_scope_id <> v_subject.scope_id
     or p_project_ref <> v_subject.project_ref
     or not exists (select 1 from public.org_units where id = p_scope_id and unit_type = 'parish'
       and name = 'SS Joachim and Anne Catholic Church, Ijegun') then
    raise exception using errcode = 'P0001', message = 'Non-member executive account activation rejected.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('application-account-link:' || p_auth_user_id::text, 0));
  select ua.* into v_account from public.user_accounts ua
  where ua.id = p_account_id and ua.auth_user_id = p_auth_user_id and ua.account_type = 'non_member_executive'
    and ua.member_id is null and ua.account_status = 'pending_activation' for update;
  if not found or not exists (select 1 from auth.users where id = p_auth_user_id
    and email_confirmed_at is not null and lower(email) = v_subject.expected_email)
     or not exists (
       select 1 from identity_private.application_identity_provisioning_operations op
       where op.auth_user_id = p_auth_user_id and op.account_id = p_account_id
         and op.account_type = 'non_member_executive' and op.operation_type = 'account_linked'
         and op.org_unit_id = p_scope_id and op.project_ref = p_project_ref
     )
     or exists (select 1 from identity_private.application_identity_provisioning_operations where operation_id = p_operation_id) then
    raise exception using errcode = 'P0001', message = 'Non-member executive account activation rejected.';
  end if;
  update public.user_accounts set account_status = 'active' where id = p_account_id;
  insert into identity_private.application_identity_provisioning_operations(
    operation_id, operation_type, auth_user_id, account_id, account_type, member_id, org_unit_id,
    account_status, membership_status, project_ref, approval_reference,
    identity_verification_reference, operator_db_role
  ) values (
    p_operation_id, 'account_activated', p_auth_user_id, p_account_id, 'non_member_executive', null, p_scope_id,
    'active', null, p_project_ref, btrim(p_approval_reference),
    btrim(p_identity_verification_reference), auth.role()
  );
  insert into authorization_private.authorization_audit(
    actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome
  ) values (
    null, 'controlled-service-activation:operation=' || p_operation_id::text,
    'executive.non_member_account.activate', p_account_id, p_scope_id, 'allowed'
  );
  return query select p_account_id, 'active'::text;
exception when others then
  raise exception using errcode = 'P0001', message = 'Non-member executive account activation rejected.';
end;
$$;

-- Version 2 removes target_member_id and binds the account classification instead.
create or replace function authorization_private.bootstrap_manifest_bytes(p_manifest jsonb)
returns bytea language plpgsql immutable set search_path = '' as $$
declare v_payload bytea := ''::bytea; v_value text;
begin
  foreach v_value in array array[
    p_manifest ->> 'version', p_manifest ->> 'project_ref', p_manifest ->> 'operation_id',
    p_manifest ->> 'target_auth_user_id', p_manifest ->> 'target_account_id',
    p_manifest ->> 'target_account_type', p_manifest ->> 'target_org_unit_id',
    p_manifest ->> 'appointment_reference', p_manifest ->> 'owner_confirmation_reference',
    p_manifest ->> 'identity_verification_reference', p_manifest ->> 'issued_at',
    p_manifest ->> 'expires_at', p_manifest ->> 'permission_ceiling'
  ] loop
    if v_value is null then raise exception 'Invalid bootstrap manifest.'; end if;
    v_payload := v_payload || pg_catalog.int4send(octet_length(convert_to(v_value, 'UTF8')))
      || convert_to(v_value, 'UTF8');
  end loop;
  return v_payload;
end;
$$;

create or replace function public.bootstrap_initial_technical_director(p_manifest jsonb, p_mac_hex text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_state authorization_private.technical_director_bootstrap_state%rowtype;
  v_secret jsonb; v_key bytea; v_expected bytea; v_supplied bytea; v_payload bytea;
  v_account public.user_accounts%rowtype;
  v_subject identity_private.technical_director_bootstrap_subject%rowtype;
  v_appointment uuid; v_operation uuid; v_issued timestamptz; v_expires timestamptz;
  v_ceiling constant text := 'executive.role.assign,executive.role.revoke,executive.permission.grant,executive.permission.revoke,executive.contingency.activate,membership_application.guidance_consent.evidence.read,membership_application.safeguarding.read,membership_review_security_audit.read';
  v_code text;
begin
  if p_manifest is null or jsonb_typeof(p_manifest) <> 'object'
     or (select count(*) from jsonb_object_keys(p_manifest)) <> 13
     or p_manifest ->> 'version' <> 'cyon-technical-director-bootstrap/v2'
     or p_manifest ->> 'project_ref' <> 'crfcglxcsnmeovnipnko'
     or p_manifest ->> 'target_org_unit_id' <> '3f1937e0-5f82-44d9-b919-7189649763b2'
     or p_manifest ->> 'target_account_type' <> 'non_member_executive'
     or p_manifest ->> 'permission_ceiling' <> v_ceiling
     or length(coalesce(p_manifest ->> 'owner_confirmation_reference','')) not between 1 and 200
     or length(coalesce(p_manifest ->> 'identity_verification_reference','')) not between 1 and 200
     or length(coalesce(p_manifest ->> 'appointment_reference','')) not between 1 and 200
     or p_mac_hex is null or p_mac_hex !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.';
  end if;

  select decrypted_secret::jsonb into v_secret from vault.decrypted_secrets
  where name = 'cyon-technical-director-bootstrap-v1';
  if not found or v_secret ->> 'project_ref' <> 'crfcglxcsnmeovnipnko'
     or v_secret ->> 'hmac_key_base64' is null then
    raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.';
  end if;
  v_key := pg_catalog.decode(v_secret ->> 'hmac_key_base64', 'base64');
  if octet_length(v_key) < 32 then raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.'; end if;
  v_payload := authorization_private.bootstrap_manifest_bytes(p_manifest);
  v_expected := extensions.hmac(v_payload, v_key, 'sha256');
  v_supplied := pg_catalog.decode(p_mac_hex, 'hex');
  if v_supplied is null or octet_length(v_supplied) <> 32
     or not public._platform_bootstrap_constant_time_equal(v_expected, v_supplied) then
    raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.';
  end if;

  v_issued := (p_manifest ->> 'issued_at')::timestamptz;
  v_expires := (p_manifest ->> 'expires_at')::timestamptz;
  if to_char(v_issued at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') <> p_manifest ->> 'issued_at'
     or to_char(v_expires at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') <> p_manifest ->> 'expires_at'
     or v_issued > clock_timestamp() + interval '60 seconds' or v_expires <= clock_timestamp()
     or v_expires <= v_issued or v_expires - v_issued > interval '15 minutes' then
    raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.';
  end if;

  v_operation := (p_manifest ->> 'operation_id')::uuid;
  select * into v_state from authorization_private.technical_director_bootstrap_state
  where singleton for update;
  if not found or v_state.consumed_at is not null or v_state.project_ref <> p_manifest ->> 'project_ref'
     or exists (select 1 from authorization_private.technical_director_bootstrap_operations where operation_id = v_operation) then
    raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.';
  end if;

  select * into v_subject from identity_private.technical_director_bootstrap_subject where singleton for share;
  if not found or (p_manifest ->> 'target_auth_user_id')::uuid <> v_subject.auth_user_id
     or p_manifest ->> 'target_org_unit_id' <> v_subject.scope_id::text
     or not exists (select 1 from auth.users au where au.id = v_subject.auth_user_id
       and au.email_confirmed_at is not null and lower(au.email) = v_subject.expected_email) then
    raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.';
  end if;
  select * into v_account from public.user_accounts
  where id = (p_manifest ->> 'target_account_id')::uuid
    and auth_user_id = v_subject.auth_user_id and account_type = 'non_member_executive'
    and member_id is null and account_status = 'active' for update;
  if not found then raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.'; end if;
  if not exists (
    select 1 from identity_private.application_identity_provisioning_operations op
    where op.auth_user_id = v_account.auth_user_id and op.account_id = v_account.id
      and op.account_type = 'non_member_executive' and op.operation_type = 'account_activated'
      and op.account_status = 'active' and op.org_unit_id = v_subject.scope_id
      and op.project_ref = v_subject.project_ref
  ) then raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.'; end if;
  if not exists (
    select 1 from public.org_units where id = v_subject.scope_id and unit_type = 'parish'
      and name = 'SS Joachim and Anne Catholic Church, Ijegun'
  ) then raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.'; end if;

  insert into authorization_private.executive_appointments(
    account_id, position_code, org_unit_id, appointment_reference, assigned_by_auth_user_id, assigned_by_reference
  ) values (
    v_account.id, 'technical_director', v_subject.scope_id,
    'Project Owner confirmation: ' || btrim(p_manifest ->> 'owner_confirmation_reference'), null,
    'controlled-bootstrap:operation=' || (p_manifest ->> 'operation_id') || ';session_user=' || session_user
  ) returning id into v_appointment;

  foreach v_code in array array[
    'executive.role.assign','executive.role.revoke','executive.permission.grant','executive.permission.revoke',
    'executive.contingency.activate','membership_application.guidance_consent.evidence.read',
    'membership_application.safeguarding.read','membership_review_security_audit.read'
  ] loop
    insert into authorization_private.executive_permission_grants(
      appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference
    ) values (
      v_appointment, v_code, null,
      'controlled-bootstrap:operation=' || (p_manifest ->> 'operation_id') || ';session_user=' || session_user,
      'controlled-bootstrap:operation=' || (p_manifest ->> 'operation_id')
    );
  end loop;

  insert into authorization_private.technical_director_bootstrap_operations(
    operation_id, manifest_digest, appointment_id, target_auth_user_id, target_account_id,
    scope_id, project_ref, owner_confirmation_reference, identity_verification_reference
  ) values (
    v_operation, extensions.digest(v_payload, 'sha256'), v_appointment, v_account.auth_user_id,
    v_account.id, v_subject.scope_id, p_manifest ->> 'project_ref',
    btrim(p_manifest ->> 'owner_confirmation_reference'), btrim(p_manifest ->> 'identity_verification_reference')
  );
  insert into authorization_private.executive_authority_history(
    subject_account_id, appointment_id, position_code, scope_id, event_type, actor_reference, evidence_reference
  ) values (
    v_account.id, v_appointment, 'technical_director', v_subject.scope_id,
    'technical_director_bootstrapped',
    'controlled-bootstrap:operation=' || (p_manifest ->> 'operation_id') || ';session_user=' || session_user,
    btrim(p_manifest ->> 'owner_confirmation_reference')
  );
  update authorization_private.technical_director_bootstrap_state
  set consumed_at = clock_timestamp(), operation_id = v_operation where singleton and consumed_at is null;
  if not found then raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.'; end if;
  insert into authorization_private.authorization_audit(actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome)
  values (null, 'controlled-bootstrap:operation=' || (p_manifest ->> 'operation_id') || ';session_user=' || session_user,
    'executive.technical_director.bootstrap', v_appointment, v_subject.scope_id, 'allowed');
  return v_appointment;
exception when others then
  raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.';
end;
$$;

alter function public.provision_non_member_executive_account(uuid,text,uuid,text,uuid,text,text) owner to postgres;
alter function public.activate_non_member_executive_account(uuid,uuid,uuid,text,uuid,text,text) owner to postgres;
alter function authorization_private.has_executive_permission(text,uuid) owner to postgres;
alter function authorization_private.lock_executive_permission(text,uuid) owner to postgres;
alter function authorization_private.authorized_actor_account(uuid) owner to postgres;
alter function authorization_private.bootstrap_manifest_bytes(jsonb) owner to postgres;
alter function public.assign_cyon_executive_role(uuid,text,uuid,text) owner to postgres;
alter function public.transfer_technical_director(uuid,uuid,text,text,text) owner to postgres;
alter function public.grant_cyon_executive_permission(uuid,text,uuid,text,timestamptz) owner to postgres;
alter function public.bootstrap_initial_technical_director(jsonb,text) owner to postgres;

revoke all on function public.provision_non_member_executive_account(uuid,text,uuid,text,uuid,text,text) from public, anon, authenticated;
revoke all on function public.activate_non_member_executive_account(uuid,uuid,uuid,text,uuid,text,text) from public, anon, authenticated;
grant execute on function public.provision_non_member_executive_account(uuid,text,uuid,text,uuid,text,text) to service_role;
grant execute on function public.activate_non_member_executive_account(uuid,uuid,uuid,text,uuid,text,text) to service_role;

comment on table public.user_accounts is
  'Supabase Auth application accounts. Member accounts require a member ID; non-member executive accounts have no member ID and obtain no authority without explicit appointments and grants.';
comment on function public.provision_non_member_executive_account(uuid,text,uuid,text,uuid,text,text) is
  'Service-role-only, fixed-target Technical Director application-account provisioning. Creates a pending non-member executive account only; it creates no member or executive authority.';
comment on function public.activate_non_member_executive_account(uuid,uuid,uuid,text,uuid,text,text) is
  'Service-role-only activation of the verified fixed-target non-member executive account. It changes account status only and grants no executive authority.';
comment on function public.bootstrap_initial_technical_director(jsonb,text) is
  'One-time development-only bootstrap for an active, verified non-member executive account. Requires a short-lived HMAC manifest and creates no member or membership state.';

revoke all on function authorization_private.has_executive_permission(text,uuid) from public, anon, authenticated, service_role;
revoke all on function authorization_private.lock_executive_permission(text,uuid) from public, anon, authenticated, service_role;
revoke all on function authorization_private.authorized_actor_account(uuid) from public, anon, authenticated, service_role;
revoke all on function authorization_private.bootstrap_manifest_bytes(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.assign_cyon_executive_role(uuid,text,uuid,text) from public, anon, service_role;
revoke all on function public.transfer_technical_director(uuid,uuid,text,text,text) from public, anon, service_role;
revoke all on function public.grant_cyon_executive_permission(uuid,text,uuid,text,timestamptz) from public, anon, service_role;
revoke all on function public.bootstrap_initial_technical_director(jsonb,text) from public, anon, authenticated;
grant execute on function public.assign_cyon_executive_role(uuid,text,uuid,text) to authenticated;
grant execute on function public.transfer_technical_director(uuid,uuid,text,text,text) to authenticated;
grant execute on function public.grant_cyon_executive_permission(uuid,text,uuid,text,timestamptz) to authenticated;
grant execute on function public.bootstrap_initial_technical_director(jsonb,text) to service_role;
