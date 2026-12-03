-- CYON executive authority and guardian-consent verification foundation.
-- All privilege changes are explicit and parish-scoped. This migration creates no user,
-- account, member, appointment, or permission grant. The one-time TD bootstrap is a separate
-- signed, project-bound operation and requires a pre-existing verified identity linkage.

create table authorization_private.executive_permission_definitions (
  code text primary key,
  description text not null
);

create table authorization_private.executive_position_permission_ceiling (
  position_code text not null check (position_code in (
    'technical_director', 'parish_priest', 'president', 'secretary', 'pro',
    'financial_secretary', 'provost', 'welfare', 'socials', 'faith_formator',
    'treasurer', 'youth_chaplain', 'other_executive'
  )),
  permission_code text not null references authorization_private.executive_permission_definitions(code) on delete restrict,
  primary key (position_code, permission_code)
);

insert into authorization_private.executive_permission_definitions(code, description) values
  ('executive.role.assign', 'Assign approved CYON executive positions after appointment verification.'),
  ('executive.role.revoke', 'Revoke CYON executive position assignments.'),
  ('executive.permission.grant', 'Grant explicitly approved executive permissions within authority ceiling.'),
  ('executive.permission.revoke', 'Revoke executive permissions within authority ceiling.'),
  ('executive.contingency.activate', 'Activate the separately bounded PLATFORM_ADMIN contingency.'),
  ('membership_application.queue.read', 'Read the minimum parish-scoped application queue projection.'),
  ('membership_application.details.read', 'Read the role-appropriate ordinary application detail projection.'),
  ('membership_application.approve', 'Approve applications subject to all application and consent gates.'),
  ('membership_application.reject', 'Reject applications with a required reason.'),
  ('membership_application.guidance_consent.evidence.read', 'Read the protected consent evidence reference and verification metadata.'),
  ('membership_application.guidance_consent.verify', 'Record a parish-scoped Secretary consent verification decision.'),
  ('membership_application.guidance_consent.status.read', 'Read the minimal consent gate status for review.'),
  ('membership_application.safeguarding.read', 'Read purpose-limited parish safeguarding information.'),
  ('membership_review_security_audit.read', 'Read authorized parish-scoped security audit events.');

-- This is a ceiling, not an assignment. Every effective permission also needs an explicit grant row.
insert into authorization_private.executive_position_permission_ceiling(position_code, permission_code) values
  ('technical_director','executive.role.assign'),
  ('technical_director','executive.role.revoke'),
  ('technical_director','executive.permission.grant'),
  ('technical_director','executive.permission.revoke'),
  ('technical_director','executive.contingency.activate'),
  ('technical_director','membership_application.guidance_consent.evidence.read'),
  ('technical_director','membership_application.safeguarding.read'),
  ('technical_director','membership_review_security_audit.read'),
  ('president','executive.permission.grant'),
  ('president','executive.permission.revoke'),
  ('president','membership_application.queue.read'),
  ('president','membership_application.details.read'),
  ('president','membership_application.approve'),
  ('president','membership_application.reject'),
  ('president','membership_application.guidance_consent.evidence.read'),
  ('president','membership_application.guidance_consent.status.read'),
  ('president','membership_application.safeguarding.read'),
  ('president','membership_review_security_audit.read'),
  ('secretary','membership_application.queue.read'),
  ('secretary','membership_application.details.read'),
  ('secretary','membership_application.approve'),
  ('secretary','membership_application.reject'),
  ('secretary','membership_application.guidance_consent.evidence.read'),
  ('secretary','membership_application.guidance_consent.verify'),
  ('secretary','membership_application.guidance_consent.status.read'),
  ('pro','membership_application.queue.read'),
  ('pro','membership_application.details.read'),
  ('pro','membership_application.approve'),
  ('pro','membership_application.reject'),
  ('pro','membership_application.guidance_consent.status.read');

create table authorization_private.executive_appointments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.user_accounts(id) on delete restrict,
  position_code text not null check (position_code in (
    'technical_director', 'parish_priest', 'president', 'secretary', 'pro',
    'financial_secretary', 'provost', 'welfare', 'socials', 'faith_formator',
    'treasurer', 'youth_chaplain', 'other_executive'
  )),
  org_unit_id uuid not null,
  org_unit_type text not null default 'parish' check (org_unit_type = 'parish'),
  appointment_reference text not null check (length(btrim(appointment_reference)) between 1 and 200),
  assigned_by_auth_user_id uuid references auth.users(id) on delete restrict,
  assigned_by_reference text not null,
  assigned_at timestamptz not null default clock_timestamp(),
  revoked_by_auth_user_id uuid references auth.users(id) on delete restrict,
  revoked_at timestamptz,
  revocation_reference text,
  foreign key (org_unit_id, org_unit_type) references public.org_units(id, unit_type) on delete restrict,
  constraint executive_appointments_revocation_pair check (
    (revoked_at is null and revoked_by_auth_user_id is null and revocation_reference is null)
    or (revoked_at is not null and revoked_by_auth_user_id is not null and revocation_reference is not null
        and length(btrim(revocation_reference)) between 1 and 200 and revoked_at >= assigned_at)
  ),
  constraint executive_appointments_assignor_ck check (
    (assigned_by_auth_user_id is not null and assigned_by_reference = 'authenticated-authorized-operation')
    or (assigned_by_auth_user_id is null and position_code = 'technical_director'
        and assigned_by_reference like 'controlled-bootstrap:%')
  )
);
create unique index executive_appointments_one_active_td
  on authorization_private.executive_appointments(position_code)
  where position_code = 'technical_director' and revoked_at is null;
create index executive_appointments_effective_idx
  on authorization_private.executive_appointments(account_id, org_unit_id, position_code)
  where revoked_at is null;
create unique index executive_appointments_one_active_account_position_scope
  on authorization_private.executive_appointments(account_id, position_code, org_unit_id)
  where revoked_at is null;

create table authorization_private.executive_permission_grants (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references authorization_private.executive_appointments(id) on delete restrict,
  permission_code text not null references authorization_private.executive_permission_definitions(code) on delete restrict,
  granted_by_auth_user_id uuid references auth.users(id) on delete restrict,
  granted_by_reference text not null,
  grant_reference text not null check (length(btrim(grant_reference)) between 1 and 200),
  granted_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz,
  revoked_by_auth_user_id uuid references auth.users(id) on delete restrict,
  revoked_at timestamptz,
  revocation_reference text,
  constraint executive_permission_grants_revocation_pair check (
    (revoked_at is null and revoked_by_auth_user_id is null and revocation_reference is null)
    or (revoked_at is not null and revoked_by_auth_user_id is not null and revocation_reference is not null
        and length(btrim(revocation_reference)) between 1 and 200 and revoked_at >= granted_at)
  ),
  constraint executive_permission_grants_grantor_ck check (
    (granted_by_auth_user_id is not null and granted_by_reference = 'authenticated-authorized-operation')
    or (granted_by_auth_user_id is null and granted_by_reference like 'controlled-bootstrap:%')
  ),
  constraint executive_permission_grants_expiry_ck check (expires_at is null or expires_at > granted_at)
);
create unique index executive_permission_grants_one_active
  on authorization_private.executive_permission_grants(appointment_id, permission_code)
  where revoked_at is null;
create index executive_permission_grants_effective_idx
  on authorization_private.executive_permission_grants(appointment_id, permission_code, expires_at)
  where revoked_at is null;

create table authorization_private.executive_authority_history (
  id uuid primary key default gen_random_uuid(),
  subject_account_id uuid not null references public.user_accounts(id) on delete restrict,
  appointment_id uuid references authorization_private.executive_appointments(id) on delete restrict,
  permission_grant_id uuid references authorization_private.executive_permission_grants(id) on delete restrict,
  position_code text,
  permission_code text,
  scope_id uuid not null references public.org_units(id) on delete restrict,
  event_type text not null check (event_type in ('role_assigned','role_revoked','permission_granted','permission_revoked','technical_director_bootstrapped')),
  actor_auth_user_id uuid references auth.users(id) on delete restrict,
  actor_reference text not null,
  evidence_reference text not null check (length(btrim(evidence_reference)) between 1 and 200),
  occurred_at timestamptz not null default clock_timestamp(),
  constraint executive_authority_history_actor_ck check (
    actor_auth_user_id is not null or actor_reference like 'controlled-bootstrap:%'
  ),
  constraint executive_authority_history_event_shape_ck check (
    (event_type in ('role_assigned','role_revoked','technical_director_bootstrapped') and appointment_id is not null and position_code is not null)
    or (event_type in ('permission_granted','permission_revoked') and permission_grant_id is not null and permission_code is not null)
  )
);

create table authorization_private.authorization_audit (
  id uuid primary key default gen_random_uuid(),
  actor_auth_user_id uuid references auth.users(id) on delete restrict,
  actor_reference text not null,
  action_code text not null check (action_code in (
    'membership_application.guidance_consent.verify',
    'membership_application.guidance_consent.evidence.read',
    'membership_application.guidance_consent.status.read',
    'executive.role.assign','executive.role.revoke',
    'executive.permission.grant','executive.permission.revoke','membership_review_security_audit.read',
    'executive.technical_director.bootstrap'
  )),
  resource_id uuid,
  scope_id uuid not null references public.org_units(id) on delete restrict,
  outcome text not null check (outcome = 'allowed'),
  occurred_at timestamptz not null default clock_timestamp()
);

create table authorization_private.technical_director_bootstrap_state (
  singleton boolean primary key default true check (singleton),
  project_ref text not null check (project_ref = 'crfcglxcsnmeovnipnko'),
  consumed_at timestamptz,
  operation_id uuid unique
);
insert into authorization_private.technical_director_bootstrap_state(singleton, project_ref)
values (true, 'crfcglxcsnmeovnipnko');

create table authorization_private.technical_director_bootstrap_operations (
  operation_id uuid primary key,
  manifest_digest bytea not null unique,
  appointment_id uuid not null unique references authorization_private.executive_appointments(id) on delete restrict,
  target_auth_user_id uuid not null references auth.users(id) on delete restrict,
  target_account_id uuid not null references public.user_accounts(id) on delete restrict,
  scope_id uuid not null references public.org_units(id) on delete restrict,
  project_ref text not null check (project_ref = 'crfcglxcsnmeovnipnko'),
  owner_confirmation_reference text not null check (length(btrim(owner_confirmation_reference)) between 1 and 200),
  identity_verification_reference text not null check (length(btrim(identity_verification_reference)) between 1 and 200),
  consumed_at timestamptz not null default clock_timestamp()
);

create function authorization_private.guard_executive_appointment_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.id is distinct from new.id or old.account_id is distinct from new.account_id
     or old.position_code is distinct from new.position_code or old.org_unit_id is distinct from new.org_unit_id
     or old.org_unit_type is distinct from new.org_unit_type
     or old.appointment_reference is distinct from new.appointment_reference
     or old.assigned_by_auth_user_id is distinct from new.assigned_by_auth_user_id
     or old.assigned_by_reference is distinct from new.assigned_by_reference
     or old.assigned_at is distinct from new.assigned_at or old.revoked_at is not null
     or new.revoked_at is null or new.revoked_by_auth_user_id is null
     or new.revocation_reference is null then
    raise exception 'executive appointment may only be revoked once';
  end if;
  new.revoked_at := clock_timestamp();
  return new;
end;
$$;
create trigger executive_appointments_update_guard before update on authorization_private.executive_appointments
for each row execute function authorization_private.guard_executive_appointment_update();

create function authorization_private.guard_permission_grant_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.id is distinct from new.id or old.appointment_id is distinct from new.appointment_id
     or old.permission_code is distinct from new.permission_code
     or old.granted_by_auth_user_id is distinct from new.granted_by_auth_user_id
     or old.granted_by_reference is distinct from new.granted_by_reference
     or old.grant_reference is distinct from new.grant_reference or old.granted_at is distinct from new.granted_at
     or old.expires_at is distinct from new.expires_at or old.revoked_at is not null
     or new.revoked_at is null or new.revoked_by_auth_user_id is null or new.revocation_reference is null then
    raise exception 'executive permission grant may only be revoked once';
  end if;
  new.revoked_at := clock_timestamp();
  return new;
end;
$$;
create trigger executive_permission_grants_update_guard before update on authorization_private.executive_permission_grants
for each row execute function authorization_private.guard_permission_grant_update();

create function authorization_private.reject_authorization_history_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'authorization history is append-only';
end;
$$;
create trigger executive_authority_history_append_only before update or delete on authorization_private.executive_authority_history
for each row execute function authorization_private.reject_authorization_history_mutation();
create trigger authorization_audit_append_only before update or delete on authorization_private.authorization_audit
for each row execute function authorization_private.reject_authorization_history_mutation();
create trigger technical_director_bootstrap_operations_append_only before update or delete on authorization_private.technical_director_bootstrap_operations
for each row execute function authorization_private.reject_authorization_history_mutation();

create function authorization_private.record_executive_appointment_history()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into authorization_private.executive_authority_history(
    subject_account_id, appointment_id, position_code, scope_id, event_type, actor_auth_user_id, actor_reference, evidence_reference
  ) values (
    new.account_id, new.id, new.position_code, new.org_unit_id,
    case when tg_op = 'INSERT' then 'role_assigned' else 'role_revoked' end,
    case when tg_op = 'INSERT' then new.assigned_by_auth_user_id else new.revoked_by_auth_user_id end,
    case when tg_op = 'INSERT' then new.assigned_by_reference else 'authenticated-authorized-operation' end,
    case when tg_op = 'INSERT' then new.appointment_reference else new.revocation_reference end
  );
  return new;
end;
$$;
create trigger executive_appointments_history after insert or update on authorization_private.executive_appointments
for each row execute function authorization_private.record_executive_appointment_history();

create function authorization_private.record_executive_permission_history()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_appointment authorization_private.executive_appointments%rowtype;
begin
  select * into v_appointment from authorization_private.executive_appointments where id = new.appointment_id;
  insert into authorization_private.executive_authority_history(
    subject_account_id, appointment_id, permission_grant_id, position_code, permission_code,
    scope_id, event_type, actor_auth_user_id, actor_reference, evidence_reference
  ) values (
    v_appointment.account_id, v_appointment.id, new.id, v_appointment.position_code, new.permission_code,
    v_appointment.org_unit_id,
    case when tg_op = 'INSERT' then 'permission_granted' else 'permission_revoked' end,
    case when tg_op = 'INSERT' then new.granted_by_auth_user_id else new.revoked_by_auth_user_id end,
    case when tg_op = 'INSERT' then new.granted_by_reference else 'authenticated-authorized-operation' end,
    case when tg_op = 'INSERT' then new.grant_reference else new.revocation_reference end
  );
  return new;
end;
$$;
create trigger executive_permission_grants_history after insert or update on authorization_private.executive_permission_grants
for each row execute function authorization_private.record_executive_permission_history();

create function authorization_private.has_executive_permission(p_permission text, p_scope uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1
    from public.user_accounts ua
    join public.members m on m.id = ua.member_id and m.membership_status = 'active'
    join authorization_private.executive_appointments ap
      on ap.account_id = ua.id and ap.org_unit_id = p_scope and ap.revoked_at is null
    join authorization_private.executive_position_permission_ceiling ceiling
      on ceiling.position_code = ap.position_code and ceiling.permission_code = p_permission
    join authorization_private.executive_permission_grants grant_row
      on grant_row.appointment_id = ap.id and grant_row.permission_code = p_permission
      and grant_row.revoked_at is null and (grant_row.expires_at is null or grant_row.expires_at > clock_timestamp())
    where ua.auth_user_id = auth.uid() and ua.account_status = 'active'
      and ap.org_unit_type = 'parish' and ap.org_unit_id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
  )
$$;

create function authorization_private.lock_executive_permission(p_permission text, p_scope uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return false; end if;
  perform 1
  from public.user_accounts ua
  join public.members m on m.id = ua.member_id and m.membership_status = 'active'
  join authorization_private.executive_appointments ap
    on ap.account_id = ua.id and ap.org_unit_id = p_scope and ap.revoked_at is null
  join authorization_private.executive_position_permission_ceiling ceiling
    on ceiling.position_code = ap.position_code and ceiling.permission_code = p_permission
  join authorization_private.executive_permission_grants grant_row
    on grant_row.appointment_id = ap.id and grant_row.permission_code = p_permission
    and grant_row.revoked_at is null and (grant_row.expires_at is null or grant_row.expires_at > clock_timestamp())
  where ua.auth_user_id = auth.uid() and ua.account_status = 'active'
    and ap.org_unit_type = 'parish'
    and ap.org_unit_id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
  for share of ap, grant_row;
  return found;
end;
$$;

create function authorization_private.authorized_actor_account(p_auth_user_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select ua.id from public.user_accounts ua
  join public.members m on m.id = ua.member_id and m.membership_status = 'active'
  where ua.auth_user_id = p_auth_user_id and ua.account_status = 'active'
$$;

create function public.assign_cyon_executive_role(
  p_target_account_id uuid, p_position_code text, p_scope_id uuid, p_appointment_reference text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_actor_account uuid; v_appointment uuid;
begin
  v_actor_account := authorization_private.authorized_actor_account(v_actor);
  if v_actor is null or v_actor_account is null or p_target_account_id = v_actor_account
     or p_position_code is null or p_position_code = 'technical_director'
     or p_scope_id is distinct from '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or p_appointment_reference is null or length(btrim(p_appointment_reference)) not between 1 and 200
     or not authorization_private.lock_executive_permission('executive.role.assign', p_scope_id) then
    raise exception using errcode = '42501', message = 'Executive role assignment denied.';
  end if;
  if not exists (
    select 1 from public.user_accounts ua join public.members m on m.id = ua.member_id
    where ua.id = p_target_account_id and ua.account_status = 'active' and m.membership_status = 'active'
      and m.org_unit_id = p_scope_id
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

create function public.revoke_cyon_executive_role(p_appointment_id uuid, p_reason_reference text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_actor_account uuid; v_ap authorization_private.executive_appointments%rowtype;
begin
  v_actor_account := authorization_private.authorized_actor_account(v_actor);
  select * into v_ap from authorization_private.executive_appointments where id = p_appointment_id for update;
  if v_actor is null or v_actor_account is null or not found or v_ap.revoked_at is not null
     or v_ap.position_code = 'technical_director' or v_ap.account_id = v_actor_account
     or p_reason_reference is null or length(btrim(p_reason_reference)) not between 1 and 200
     or not authorization_private.lock_executive_permission('executive.role.revoke', v_ap.org_unit_id) then
    raise exception using errcode = '42501', message = 'Executive role revocation denied.';
  end if;
  update authorization_private.executive_appointments
    set revoked_by_auth_user_id = v_actor, revoked_at = clock_timestamp(), revocation_reference = btrim(p_reason_reference)
    where id = p_appointment_id;
  insert into authorization_private.authorization_audit(actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome)
  values (v_actor, 'authenticated-authorized-operation', 'executive.role.revoke', p_appointment_id, v_ap.org_unit_id, 'allowed');
end;
$$;

create function public.transfer_technical_director(
  p_successor_account_id uuid, p_scope_id uuid, p_appointment_reference text,
  p_transfer_reference text, p_identity_verification_reference text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_actor_account uuid;
  v_current authorization_private.executive_appointments%rowtype;
  v_successor public.user_accounts%rowtype;
  v_successor_member public.members%rowtype;
  v_new_appointment uuid;
  v_permission text;
begin
  v_actor_account := authorization_private.authorized_actor_account(v_actor);
  if v_actor is null or v_actor_account is null or p_successor_account_id = v_actor_account
     or p_scope_id is distinct from '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or p_appointment_reference is null or length(btrim(p_appointment_reference)) not between 1 and 200
     or p_transfer_reference is null or length(btrim(p_transfer_reference)) not between 1 and 200
     or p_identity_verification_reference is null or length(btrim(p_identity_verification_reference)) not between 1 and 200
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
  if not found then raise exception using errcode = '42501', message = 'Technical Director transfer denied.'; end if;
  select * into v_successor_member from public.members
  where id = v_successor.member_id and org_unit_id = p_scope_id and membership_status = 'active' for update;
  if not found or v_successor_member.org_unit_type <> 'parish' then
    raise exception using errcode = '42501', message = 'Technical Director transfer denied.';
  end if;

  -- The predecessor is revoked before the successor is provisioned, in this transaction.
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

create function public.grant_cyon_executive_permission(
  p_target_account_id uuid, p_permission_code text, p_scope_id uuid,
  p_grant_reference text, p_expires_at timestamptz default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_actor_account uuid; v_target_appointment uuid; v_grant uuid;
begin
  v_actor_account := authorization_private.authorized_actor_account(v_actor);
  if v_actor is null or v_actor_account is null or p_target_account_id = v_actor_account
     or p_scope_id is distinct from '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or p_permission_code is null or p_grant_reference is null
     or length(btrim(p_grant_reference)) not between 1 and 200
     or (p_expires_at is not null and p_expires_at <= clock_timestamp())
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
  -- The President's delegation is limited to other non-apex executives and its approved ceiling.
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
  -- Permission administration is not transitively delegable by the President.
  -- Only the Technical Director can provision another grantor/revoker.
  if p_permission_code in ('executive.permission.grant', 'executive.permission.revoke')
     and exists (
       select 1 from authorization_private.executive_appointments actor_ap
       join authorization_private.executive_permission_grants actor_grant
         on actor_grant.appointment_id = actor_ap.id
        and actor_grant.permission_code = 'executive.permission.grant'
        and actor_grant.revoked_at is null
        and (actor_grant.expires_at is null or actor_grant.expires_at > clock_timestamp())
       where actor_ap.account_id = v_actor_account
         and actor_ap.position_code = 'president'
         and actor_ap.org_unit_id = p_scope_id
         and actor_ap.revoked_at is null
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

create function public.revoke_cyon_executive_permission(p_grant_id uuid, p_reason_reference text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_actor_account uuid;
  v_grant authorization_private.executive_permission_grants%rowtype;
  v_ap authorization_private.executive_appointments%rowtype;
begin
  v_actor_account := authorization_private.authorized_actor_account(v_actor);
  select * into v_grant from authorization_private.executive_permission_grants where id = p_grant_id for update;
  if found then select * into v_ap from authorization_private.executive_appointments where id = v_grant.appointment_id; end if;
  if v_actor is null or v_actor_account is null or not found or v_grant.revoked_at is not null
     or v_ap.account_id = v_actor_account or p_reason_reference is null
     or length(btrim(p_reason_reference)) not between 1 and 200
     or not authorization_private.lock_executive_permission('executive.permission.revoke', v_ap.org_unit_id) then
    raise exception using errcode = '42501', message = 'Executive permission revocation denied.';
  end if;
  if v_ap.position_code = 'technical_director' and exists (
    select 1 from authorization_private.executive_appointments actor_ap
    where actor_ap.account_id = v_actor_account and actor_ap.position_code = 'president'
      and actor_ap.org_unit_id = v_ap.org_unit_id and actor_ap.revoked_at is null
  ) then raise exception using errcode = '42501', message = 'Executive permission revocation denied.'; end if;
  update authorization_private.executive_permission_grants
    set revoked_by_auth_user_id = v_actor, revoked_at = clock_timestamp(), revocation_reference = btrim(p_reason_reference)
    where id = p_grant_id;
  insert into authorization_private.authorization_audit(actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome)
  values (v_actor, 'authenticated-authorized-operation', 'executive.permission.revoke', p_grant_id, v_ap.org_unit_id, 'allowed');
end;
$$;

create function authorization_private.bootstrap_manifest_bytes(p_manifest jsonb)
returns bytea language plpgsql immutable set search_path = '' as $$
declare v_payload bytea := ''::bytea; v_value text;
begin
  foreach v_value in array array[
    p_manifest ->> 'version', p_manifest ->> 'project_ref', p_manifest ->> 'operation_id',
    p_manifest ->> 'target_auth_user_id', p_manifest ->> 'target_account_id',
    p_manifest ->> 'target_member_id', p_manifest ->> 'target_org_unit_id',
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

create function public.bootstrap_initial_technical_director(p_manifest jsonb, p_mac_hex text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_state authorization_private.technical_director_bootstrap_state%rowtype;
  v_secret jsonb; v_key bytea; v_expected bytea; v_supplied bytea; v_payload bytea;
  v_account public.user_accounts%rowtype; v_member public.members%rowtype;
  v_appointment uuid; v_operation uuid; v_issued timestamptz; v_expires timestamptz;
  v_ceiling constant text := 'executive.role.assign,executive.role.revoke,executive.permission.grant,executive.permission.revoke,executive.contingency.activate,membership_application.guidance_consent.evidence.read,membership_application.safeguarding.read,membership_review_security_audit.read';
  v_code text;
begin
  if p_manifest is null or jsonb_typeof(p_manifest) <> 'object'
     or (select count(*) from jsonb_object_keys(p_manifest)) <> 13
     or p_manifest ->> 'version' <> 'cyon-technical-director-bootstrap/v1'
     or p_manifest ->> 'project_ref' <> 'crfcglxcsnmeovnipnko'
     or p_manifest ->> 'target_org_unit_id' <> '3f1937e0-5f82-44d9-b919-7189649763b2'
     or p_manifest ->> 'permission_ceiling' <> v_ceiling
     or length(coalesce(p_manifest ->> 'owner_confirmation_reference','')) not between 1 and 200
     or length(coalesce(p_manifest ->> 'identity_verification_reference','')) not between 1 and 200
     or length(coalesce(p_manifest ->> 'appointment_reference','')) not between 1 and 200
     or p_mac_hex !~ '^[0-9a-f]{64}$' then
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
  if octet_length(v_supplied) <> 32 or not public._platform_bootstrap_constant_time_equal(v_expected, v_supplied) then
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

  select * into v_account from public.user_accounts
  where id = (p_manifest ->> 'target_account_id')::uuid
    and auth_user_id = (p_manifest ->> 'target_auth_user_id')::uuid and account_status = 'active' for update;
  if not found then raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.'; end if;
  select * into v_member from public.members
  where id = (p_manifest ->> 'target_member_id')::uuid and id = v_account.member_id
    and org_unit_id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid and membership_status = 'active' for update;
  if not found or not exists (
    select 1 from public.org_units where id = v_member.org_unit_id and unit_type = 'parish'
      and name = 'SS Joachim and Anne Catholic Church, Ijegun'
  ) then raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.'; end if;

  insert into authorization_private.executive_appointments(
    account_id, position_code, org_unit_id, appointment_reference, assigned_by_auth_user_id, assigned_by_reference
  ) values (
    v_account.id, 'technical_director', v_member.org_unit_id,
    'Project Owner confirmation: ' || btrim(p_manifest ->> 'owner_confirmation_reference'), null,
    'controlled-bootstrap:operation=' || (p_manifest ->> 'operation_id') || ';session_user=' || session_user
  ) returning id into v_appointment;

  -- These are an explicit, signed, fixed bootstrap ceiling, not automatic access for the title.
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
    v_account.id, v_member.org_unit_id, p_manifest ->> 'project_ref',
    btrim(p_manifest ->> 'owner_confirmation_reference'), btrim(p_manifest ->> 'identity_verification_reference')
  );
  insert into authorization_private.executive_authority_history(
    subject_account_id, appointment_id, position_code, scope_id, event_type,
    actor_reference, evidence_reference
  ) values (
    v_account.id, v_appointment, 'technical_director', v_member.org_unit_id,
    'technical_director_bootstrapped',
    'controlled-bootstrap:operation=' || (p_manifest ->> 'operation_id') || ';session_user=' || session_user,
    btrim(p_manifest ->> 'owner_confirmation_reference')
  );
  update authorization_private.technical_director_bootstrap_state
  set consumed_at = clock_timestamp(), operation_id = v_operation where singleton and consumed_at is null;
  if not found then raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.'; end if;
  insert into authorization_private.authorization_audit(actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome)
  values (null, 'controlled-bootstrap:operation=' || (p_manifest ->> 'operation_id') || ';session_user=' || session_user,
    'executive.technical_director.bootstrap', v_appointment, v_member.org_unit_id, 'allowed');
  return v_appointment;
exception when others then
  raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.';
end;
$$;

create table membership_private.application_guidance_consent_evidence_refs (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references membership_private.applications(id) on delete restrict,
  operation_id uuid not null unique,
  decision text not null check (decision in ('verified','rejected')),
  evidence_reference text not null check (length(btrim(evidence_reference)) between 1 and 200),
  recorded_by_auth_user_id uuid not null references auth.users(id) on delete restrict,
  recorded_at timestamptz not null default clock_timestamp()
);
create index application_guidance_consent_evidence_refs_app_idx
  on membership_private.application_guidance_consent_evidence_refs(application_id, recorded_at, id);
alter table membership_private.application_guidance_consent_evidence_refs enable row level security;
revoke all on membership_private.application_guidance_consent_evidence_refs from public, anon, authenticated, service_role;

create trigger application_guidance_consent_evidence_refs_append_only
before update or delete on membership_private.application_guidance_consent_evidence_refs
for each row execute function membership_private.reject_history_mutation();

create or replace function membership_private.record_guidance_consent_history()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_operation_id uuid;
begin
  v_operation_id := nullif(current_setting('cyon.consent.operation_id', true), '')::uuid;
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then raise exception 'consent verification must begin pending'; end if;
    insert into membership_private.application_guidance_consent_history(
      application_id, previous_status, resulting_status, verifier_auth_id, correlation_id
    ) values (new.application_id, null, new.status, null, coalesce(v_operation_id, gen_random_uuid()));
  else
    if old.application_id is distinct from new.application_id then
      raise exception 'consent application linkage is immutable';
    end if;
    if old.status is distinct from new.status
       or old.verifier_auth_id is distinct from new.verifier_auth_id
       or old.verified_at is distinct from new.verified_at then
      if old.status <> 'pending' or new.status not in ('verified', 'rejected') then
        raise exception 'consent verification is final once reviewed';
      end if;
      if new.verifier_auth_id is null then raise exception 'consent decision requires an attributable verifier'; end if;
      new.verified_at := clock_timestamp();
      insert into membership_private.application_guidance_consent_history(
        application_id, previous_status, resulting_status, verifier_auth_id, correlation_id
      ) values (new.application_id, old.status, new.status, new.verifier_auth_id, coalesce(v_operation_id, gen_random_uuid()));
    end if;
    new.updated_at := clock_timestamp();
  end if;
  return new;
end;
$$;
alter function membership_private.record_guidance_consent_history() owner to postgres;
revoke all on function membership_private.record_guidance_consent_history() from public, anon, authenticated, service_role;

create function public.verify_application_guidance_consent(
  p_application_id uuid, p_decision text, p_evidence_reference text, p_operation_id uuid
)
returns table (status text, verified_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_scope uuid; v_required boolean; v_state membership_private.application_guidance_consent%rowtype;
begin
  if v_actor is null or p_application_id is null or p_operation_id is null
     or p_decision not in ('verified','rejected') or p_evidence_reference is null
     or length(btrim(p_evidence_reference)) not between 1 and 200 then
    raise exception using errcode = '42501', message = 'Consent verification denied.';
  end if;
  perform pg_catalog.set_config('cyon.consent.operation_id', p_operation_id::text, true);
  select org_unit_id, guidance_consent_required into v_scope, v_required
  from membership_private.applications where id = p_application_id for update;
  if not found or not v_required or v_scope <> '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or not authorization_private.lock_executive_permission('membership_application.guidance_consent.verify', v_scope) then
    raise exception using errcode = '42501', message = 'Consent verification denied.';
  end if;
  if exists (select 1 from membership_private.application_guidance_consent_evidence_refs where operation_id = p_operation_id) then
    select * into v_state from membership_private.application_guidance_consent where application_id = p_application_id;
    if v_state.status = p_decision and v_state.verifier_auth_id = v_actor and exists (
      select 1 from membership_private.application_guidance_consent_evidence_refs e
      where e.operation_id = p_operation_id and e.application_id = p_application_id
        and e.decision = p_decision and e.evidence_reference = btrim(p_evidence_reference)
        and e.recorded_by_auth_user_id = v_actor
    ) then
      return query select v_state.status, v_state.verified_at; return;
    end if;
    raise exception using errcode = '22023', message = 'Consent operation identifier conflict.';
  end if;
  select * into v_state from membership_private.application_guidance_consent
  where application_id = p_application_id for update;
  if not found then
    insert into membership_private.application_guidance_consent(application_id, status)
    values (p_application_id, 'pending');
    select * into v_state from membership_private.application_guidance_consent
    where application_id = p_application_id for update;
  end if;
  if v_state.status <> 'pending' then raise exception using errcode = '23514', message = 'Consent decision is final.'; end if;
  insert into membership_private.application_guidance_consent_evidence_refs(
    application_id, operation_id, decision, evidence_reference, recorded_by_auth_user_id
  ) values (p_application_id, p_operation_id, p_decision, btrim(p_evidence_reference), v_actor);
  update membership_private.application_guidance_consent
  set status = p_decision, verifier_auth_id = v_actor, verified_at = clock_timestamp()
  where application_id = p_application_id;
  select * into v_state from membership_private.application_guidance_consent where application_id = p_application_id;
  insert into authorization_private.authorization_audit(actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome)
  values (v_actor, 'authenticated-authorized-operation', 'membership_application.guidance_consent.verify', p_application_id, v_scope, 'allowed');
  return query select v_state.status, v_state.verified_at;
end;
$$;

create function public.read_application_guidance_consent_evidence(p_application_id uuid)
returns table (evidence_reference text, recorded_by_auth_user_id uuid, recorded_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_scope uuid;
begin
  select org_unit_id into v_scope from membership_private.applications where id = p_application_id;
  if v_actor is null or v_scope is null or v_scope <> '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or not authorization_private.has_executive_permission('membership_application.guidance_consent.evidence.read', v_scope) then
    raise exception using errcode = '42501', message = 'Consent evidence access denied.';
  end if;
  insert into authorization_private.authorization_audit(actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome)
  values (v_actor, 'authenticated-authorized-operation', 'membership_application.guidance_consent.evidence.read', p_application_id, v_scope, 'allowed');
  return query select e.evidence_reference, e.recorded_by_auth_user_id, e.recorded_at
  from membership_private.application_guidance_consent_evidence_refs e
  where e.application_id = p_application_id order by e.recorded_at, e.id;
end;
$$;

create function public.get_application_guidance_consent_gate(p_application_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_scope uuid; v_required boolean; v_status text; v_result text;
begin
  select a.org_unit_id, a.guidance_consent_required, c.status
    into v_scope, v_required, v_status
  from membership_private.applications a
  left join membership_private.application_guidance_consent c on c.application_id = a.id
  where a.id = p_application_id;
  if v_actor is null or v_scope is null or v_scope <> '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or not authorization_private.has_executive_permission('membership_application.guidance_consent.status.read', v_scope) then
    raise exception using errcode = '42501', message = 'Consent status access denied.';
  end if;
  v_result := case when not v_required or v_status = 'verified' then 'clear' else 'blocked' end;
  insert into authorization_private.authorization_audit(actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome)
  values (v_actor, 'authenticated-authorized-operation', 'membership_application.guidance_consent.status.read', p_application_id, v_scope, 'allowed');
  return v_result;
end;
$$;

create function public.read_membership_authorization_audit(p_scope_id uuid)
returns table (
  actor_auth_user_id uuid, actor_reference text, action_code text,
  resource_id uuid, occurred_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null or p_scope_id is distinct from '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or not authorization_private.has_executive_permission('membership_review_security_audit.read', p_scope_id) then
    raise exception using errcode = '42501', message = 'Membership authorization audit access denied.';
  end if;
  insert into authorization_private.authorization_audit(
    actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome
  ) values (v_actor, 'authenticated-authorized-operation', 'membership_review_security_audit.read', null, p_scope_id, 'allowed');
  return query
  select a.actor_auth_user_id, a.actor_reference, a.action_code, a.resource_id, a.occurred_at
  from authorization_private.authorization_audit a
  where a.scope_id = p_scope_id and a.action_code <> 'membership_review_security_audit.read'
  order by a.occurred_at, a.id;
end;
$$;

-- A trusted submission sets this marker from its transient server-side age evaluation;
-- create pending state whenever that gate is first established.
create function membership_private.ensure_pending_guidance_consent()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.guidance_consent_required then
    if not exists (select 1 from membership_private.application_guidance_consent where application_id = new.id) then
      insert into membership_private.application_guidance_consent(application_id, status)
      values (new.id, 'pending');
    end if;
  end if;
  return new;
end;
$$;
create trigger membership_application_pending_consent_insert
after insert or update of guidance_consent_required on membership_private.applications
for each row execute function membership_private.ensure_pending_guidance_consent();

-- Keep the existing submission transaction while adding the server-derived consent gate.
-- The older RPC is no longer directly callable by service_role; this wrapper applies the
-- gate in the same transaction, so a 16–17-year-old application cannot exist ungated.
create function public.submit_membership_application_with_consent(
  p_applicant_auth_id uuid, p_org_unit_id uuid, p_applicant_payload jsonb,
  p_idempotency_key_digest bytea, p_payload_digest bytea, p_correlation_id uuid,
  p_passport_photo_id uuid, p_passport_photo_verified boolean,
  p_guidance_consent_required boolean
)
returns table (application_id uuid, application_reference uuid, application_status text, was_replay boolean)
language plpgsql security definer set search_path = '' as $$
declare v_result record;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_guidance_consent_required is null then
    raise exception using errcode = '42501', message = 'submission_not_authorized';
  end if;
  select * into v_result from public.submit_membership_application(
    p_applicant_auth_id, p_org_unit_id, p_applicant_payload,
    p_idempotency_key_digest, p_payload_digest, p_correlation_id,
    p_passport_photo_id, p_passport_photo_verified
  );
  if p_guidance_consent_required then
    update membership_private.applications
      set guidance_consent_required = true
      where id = v_result.application_id;
    if not found then raise exception 'submission_consent_gate_failed'; end if;
  end if;
  return query select v_result.application_id, v_result.application_reference,
    v_result.application_status, v_result.was_replay;
end;
$$;
alter function public.submit_membership_application_with_consent(uuid,uuid,jsonb,bytea,bytea,uuid,uuid,boolean,boolean) owner to postgres;
revoke all on function public.submit_membership_application(uuid,uuid,jsonb,bytea,bytea,uuid,uuid,boolean)
  from public, anon, authenticated, service_role;
revoke all on function public.submit_membership_application_with_consent(uuid,uuid,jsonb,bytea,bytea,uuid,uuid,boolean,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.submit_membership_application_with_consent(uuid,uuid,jsonb,bytea,bytea,uuid,uuid,boolean,boolean)
  to service_role;

create function membership_private.prevent_consent_gate_downgrade()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.guidance_consent_required and not new.guidance_consent_required then
    raise exception using errcode = '23514', message = 'guidance_consent_requirement_immutable';
  end if;
  return new;
end;
$$;
create trigger membership_application_consent_requirement_immutable
before update of guidance_consent_required on membership_private.applications
for each row execute function membership_private.prevent_consent_gate_downgrade();

-- No table access is granted to API roles. All access uses authenticated, scope-checked RPCs.
revoke all on all tables in schema authorization_private from public, anon, authenticated, service_role;
revoke all on all sequences in schema authorization_private from public, anon, authenticated, service_role;
revoke all on schema authorization_private from public, anon, authenticated, service_role;
revoke all on function authorization_private.guard_executive_appointment_update() from public, anon, authenticated, service_role;
revoke all on function authorization_private.guard_permission_grant_update() from public, anon, authenticated, service_role;
revoke all on function authorization_private.reject_authorization_history_mutation() from public, anon, authenticated, service_role;
revoke all on function authorization_private.record_executive_appointment_history() from public, anon, authenticated, service_role;
revoke all on function authorization_private.record_executive_permission_history() from public, anon, authenticated, service_role;
revoke all on function authorization_private.has_executive_permission(text,uuid) from public, anon, authenticated, service_role;
revoke all on function authorization_private.lock_executive_permission(text,uuid) from public, anon, authenticated, service_role;
revoke all on function authorization_private.authorized_actor_account(uuid) from public, anon, authenticated, service_role;
revoke all on function authorization_private.bootstrap_manifest_bytes(jsonb) from public, anon, authenticated, service_role;
revoke all on function membership_private.ensure_pending_guidance_consent() from public, anon, authenticated, service_role;
revoke all on function membership_private.prevent_consent_gate_downgrade() from public, anon, authenticated, service_role;

alter function authorization_private.bootstrap_manifest_bytes(jsonb) owner to postgres;
alter function authorization_private.has_executive_permission(text,uuid) owner to postgres;
alter function authorization_private.lock_executive_permission(text,uuid) owner to postgres;
alter function authorization_private.authorized_actor_account(uuid) owner to postgres;
alter function public.assign_cyon_executive_role(uuid,text,uuid,text) owner to postgres;
alter function public.revoke_cyon_executive_role(uuid,text) owner to postgres;
alter function public.transfer_technical_director(uuid,uuid,text,text,text) owner to postgres;
alter function public.grant_cyon_executive_permission(uuid,text,uuid,text,timestamptz) owner to postgres;
alter function public.revoke_cyon_executive_permission(uuid,text) owner to postgres;
alter function public.bootstrap_initial_technical_director(jsonb,text) owner to postgres;
alter function public.verify_application_guidance_consent(uuid,text,text,uuid) owner to postgres;
alter function public.read_application_guidance_consent_evidence(uuid) owner to postgres;
alter function public.get_application_guidance_consent_gate(uuid) owner to postgres;
alter function public.read_membership_authorization_audit(uuid) owner to postgres;
alter function membership_private.ensure_pending_guidance_consent() owner to postgres;
alter function membership_private.prevent_consent_gate_downgrade() owner to postgres;

revoke all on function public.assign_cyon_executive_role(uuid,text,uuid,text) from public, anon, service_role;
revoke all on function public.revoke_cyon_executive_role(uuid,text) from public, anon, service_role;
revoke all on function public.transfer_technical_director(uuid,uuid,text,text,text) from public, anon, service_role;
revoke all on function public.grant_cyon_executive_permission(uuid,text,uuid,text,timestamptz) from public, anon, service_role;
revoke all on function public.revoke_cyon_executive_permission(uuid,text) from public, anon, service_role;
revoke all on function public.bootstrap_initial_technical_director(jsonb,text) from public, anon, authenticated;
revoke all on function public.verify_application_guidance_consent(uuid,text,text,uuid) from public, anon, service_role;
revoke all on function public.read_application_guidance_consent_evidence(uuid) from public, anon, service_role;
revoke all on function public.get_application_guidance_consent_gate(uuid) from public, anon, service_role;
revoke all on function public.read_membership_authorization_audit(uuid) from public, anon, service_role;
grant execute on function public.assign_cyon_executive_role(uuid,text,uuid,text) to authenticated;
grant execute on function public.revoke_cyon_executive_role(uuid,text) to authenticated;
grant execute on function public.transfer_technical_director(uuid,uuid,text,text,text) to authenticated;
grant execute on function public.grant_cyon_executive_permission(uuid,text,uuid,text,timestamptz) to authenticated;
grant execute on function public.revoke_cyon_executive_permission(uuid,text) to authenticated;
grant execute on function public.bootstrap_initial_technical_director(jsonb,text) to service_role;
grant execute on function public.verify_application_guidance_consent(uuid,text,text,uuid) to authenticated;
grant execute on function public.read_application_guidance_consent_evidence(uuid) to authenticated;
grant execute on function public.get_application_guidance_consent_gate(uuid) to authenticated;
grant execute on function public.read_membership_authorization_audit(uuid) to authenticated;

alter table authorization_private.executive_permission_definitions enable row level security;
alter table authorization_private.executive_position_permission_ceiling enable row level security;
alter table authorization_private.executive_appointments enable row level security;
alter table authorization_private.executive_permission_grants enable row level security;
alter table authorization_private.executive_authority_history enable row level security;
alter table authorization_private.authorization_audit enable row level security;
alter table authorization_private.technical_director_bootstrap_state enable row level security;
alter table authorization_private.technical_director_bootstrap_operations enable row level security;

comment on table authorization_private.executive_position_permission_ceiling is
  'Owner-approved maximum permission mapping by executive position. A ceiling is not an effective assignment; an explicit scoped grant and active appointment are also required.';
comment on table authorization_private.executive_appointments is
  'Parish-scoped CYON executive appointments, separate from organization-unit membership, account state, and individual permission grants.';
comment on table authorization_private.executive_permission_grants is
  'Explicit parish-scoped grants constrained by the approved position ceiling. Revocation is attributable and history is append-only.';
comment on function public.bootstrap_initial_technical_director(jsonb,text) is
  'One-time development-project-only Technical Director role bootstrap. Requires an existing active Auth/account/member link and a valid short-lived HMAC manifest held outside the application. Never creates or links identities.';
comment on function public.verify_application_guidance_consent(uuid,text,text,uuid) is
  'Secretary-only, exact-parish authenticated consent decision RPC. Stores only a protected evidence reference; does not ingest or verify external evidence documents.';
comment on function public.get_application_guidance_consent_gate(uuid) is
  'Returns only clear/blocked to explicitly granted Secretary, President, or PRO reviewers; never returns DOB, consent evidence, verifier, or underlying status.';
