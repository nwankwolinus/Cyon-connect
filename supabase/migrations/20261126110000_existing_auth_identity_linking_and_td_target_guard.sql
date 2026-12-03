-- Existing Auth identities may be linked only to an already-existing active parish member.
-- This migration never creates an Auth user or a member, and linkage does not grant authority.

create table identity_private.application_identity_provisioning_operations (
  operation_id uuid primary key,
  operation_type text not null check (operation_type in ('account_linked','account_activated')),
  auth_user_id uuid not null references auth.users(id) on delete restrict,
  account_id uuid not null references public.user_accounts(id) on delete restrict,
  member_id uuid not null references public.members(id) on delete restrict,
  org_unit_id uuid not null references public.org_units(id) on delete restrict,
  account_status text not null check (account_status in ('pending_activation','active')),
  membership_status text not null check (membership_status = 'active'),
  project_ref text not null check (project_ref = 'crfcglxcsnmeovnipnko'),
  approval_reference text not null check (length(btrim(approval_reference)) between 1 and 200),
  identity_verification_reference text not null check (length(btrim(identity_verification_reference)) between 1 and 200),
  operator_db_role name not null,
  occurred_at timestamptz not null default clock_timestamp(),
  constraint application_identity_operation_status_ck check (
    (operation_type = 'account_linked' and account_status = 'pending_activation')
    or (operation_type = 'account_activated' and account_status = 'active')
  )
);

create index application_identity_operations_subject_idx
  on identity_private.application_identity_provisioning_operations(auth_user_id, occurred_at, operation_id);
alter table identity_private.application_identity_provisioning_operations enable row level security;
revoke all on identity_private.application_identity_provisioning_operations from public, anon, authenticated, service_role;

create function identity_private.reject_identity_operation_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'application identity provisioning history is append-only';
end;
$$;
create trigger application_identity_provisioning_operations_append_only
before update or delete on identity_private.application_identity_provisioning_operations
for each row execute function identity_private.reject_identity_operation_mutation();

create function public.link_existing_auth_user_to_member(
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
     or p_scope_id is distinct from '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or p_project_ref is distinct from 'crfcglxcsnmeovnipnko'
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
      and name = 'SS Joachim and Anne Catholic Church, Ijegun'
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
    p_operation_id, 'account_linked', p_auth_user_id, v_account_id, p_member_id, p_scope_id,
    'pending_activation', v_member.membership_status, p_project_ref,
    btrim(p_approval_reference), btrim(p_identity_verification_reference), auth.role()
  );

  return query select v_account_id, 'pending_activation'::text;
exception when others then
  raise exception using errcode = 'P0001', message = 'Existing application identity linkage rejected.';
end;
$$;

create function public.activate_existing_auth_application_account(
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
     or p_scope_id is distinct from '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or p_project_ref is distinct from 'crfcglxcsnmeovnipnko'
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
    p_operation_id, 'account_activated', p_auth_user_id, p_account_id, p_member_id, p_scope_id,
    'active', v_member.membership_status, p_project_ref,
    btrim(p_approval_reference), btrim(p_identity_verification_reference), auth.role()
  );
  return query select p_account_id, 'active'::text;
exception when others then
  raise exception using errcode = 'P0001', message = 'Application account activation rejected.';
end;
$$;

-- The previously approved bootstrap is additionally bound to the verified project-owner target.
-- The subject row is policy configuration, not an Auth/account/member record.
create table identity_private.technical_director_bootstrap_subject (
  singleton boolean primary key default true check (singleton),
  project_ref text not null check (project_ref = 'crfcglxcsnmeovnipnko'),
  auth_user_id uuid not null,
  expected_email text not null check (expected_email = lower(expected_email)),
  scope_id uuid not null check (scope_id = '3f1937e0-5f82-44d9-b919-7189649763b2')
);
insert into identity_private.technical_director_bootstrap_subject(
  singleton, project_ref, auth_user_id, expected_email, scope_id
) values (
  true, 'crfcglxcsnmeovnipnko', '5cb21e18-b2db-4729-a981-d080b52f936c',
  'nwankwolinus9@gmail.com', '3f1937e0-5f82-44d9-b919-7189649763b2'
);
alter table identity_private.technical_director_bootstrap_subject enable row level security;
revoke all on identity_private.technical_director_bootstrap_subject from public, anon, authenticated, service_role;

create function identity_private.guard_td_bootstrap_target()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_subject identity_private.technical_director_bootstrap_subject%rowtype;
begin
  select * into v_subject from identity_private.technical_director_bootstrap_subject
  where singleton for share;
  if not found or new.target_auth_user_id <> v_subject.auth_user_id
     or new.project_ref <> v_subject.project_ref or new.scope_id <> v_subject.scope_id
     or not exists (
       select 1 from auth.users au
       where au.id = v_subject.auth_user_id and au.email_confirmed_at is not null
         and lower(au.email) = v_subject.expected_email
     ) then
    raise exception using errcode = 'P0001', message = 'Technical Director bootstrap rejected.';
  end if;
  return new;
end;
$$;
create trigger technical_director_bootstrap_subject_guard
before insert on authorization_private.technical_director_bootstrap_operations
for each row execute function identity_private.guard_td_bootstrap_target();

alter function identity_private.reject_identity_operation_mutation() owner to postgres;
alter function identity_private.guard_td_bootstrap_target() owner to postgres;
alter function public.link_existing_auth_user_to_member(uuid,text,uuid,uuid,text,uuid,text,text) owner to postgres;
alter function public.activate_existing_auth_application_account(uuid,uuid,uuid,uuid,text,uuid,text,text) owner to postgres;
revoke all on function identity_private.reject_identity_operation_mutation() from public, anon, authenticated, service_role;
revoke all on function identity_private.guard_td_bootstrap_target() from public, anon, authenticated, service_role;
revoke all on function public.link_existing_auth_user_to_member(uuid,text,uuid,uuid,text,uuid,text,text) from public, anon, authenticated;
revoke all on function public.activate_existing_auth_application_account(uuid,uuid,uuid,uuid,text,uuid,text,text) from public, anon, authenticated;
grant execute on function public.link_existing_auth_user_to_member(uuid,text,uuid,uuid,text,uuid,text,text) to service_role;
grant execute on function public.activate_existing_auth_application_account(uuid,uuid,uuid,uuid,text,uuid,text,text) to service_role;

comment on function public.link_existing_auth_user_to_member(uuid,text,uuid,uuid,text,uuid,text,text) is
  'Development-only server RPC. Links an existing confirmed Auth identity to an already-existing active member in the exact parish; creates a pending_activation account only and grants no executive authority.';
comment on function public.activate_existing_auth_application_account(uuid,uuid,uuid,uuid,text,uuid,text,text) is
  'Development-only server RPC. Activates only a previously linked account with a still-active member and appends independent provenance; does not modify membership status or executive authority.';
comment on table identity_private.technical_director_bootstrap_subject is
  'Fixed project-owner-confirmed Technical Director Auth subject, project and parish guard for the one-time executive bootstrap; not an application account or member record.';
