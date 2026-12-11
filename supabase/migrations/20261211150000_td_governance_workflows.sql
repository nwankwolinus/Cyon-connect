-- Technical Director workflow projections and protected read paths.
-- Existing role/permission mutation RPCs remain the sole execution authority.

alter table authorization_private.authorization_audit
  drop constraint authorization_audit_action_code_check;
alter table authorization_private.authorization_audit
  add constraint authorization_audit_action_code_check check (action_code in (
    'membership_application.guidance_consent.verify',
    'membership_application.guidance_consent.evidence.read',
    'membership_application.guidance_consent.status.read',
    'membership_application.safeguarding.read',
    'executive.role.assign',
    'executive.role.revoke',
    'executive.permission.grant',
    'executive.permission.revoke',
    'executive.contingency.activate',
    'executive.contingency.revoke',
    'executive.non_member_account.provision',
    'executive.non_member_account.activate',
    'membership_review_security_audit.read',
    'executive.technical_director.bootstrap'
  ));

create function public.list_technical_director_governance_targets(
  p_scope_id uuid,
  p_search text default null,
  p_limit integer default 50
)
returns table (
  account_id uuid,
  auth_user_id uuid,
  email text,
  account_type text,
  member_id uuid,
  appointment_id uuid,
  position_code text,
  permission_codes text[],
  permission_grants jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_search text := nullif(btrim(p_search), '');
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated'
     or p_scope_id is distinct from '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or p_limit not between 1 and 100
     or not (
       authorization_private.has_executive_permission('executive.role.assign', p_scope_id)
       or authorization_private.has_executive_permission('executive.role.revoke', p_scope_id)
       or authorization_private.has_executive_permission('executive.permission.grant', p_scope_id)
       or authorization_private.has_executive_permission('executive.permission.revoke', p_scope_id)
     ) then
    raise exception using errcode = '42501', message = 'Technical Director governance target access denied.';
  end if;

  return query
  select
    ua.id,
    ua.auth_user_id,
    au.email,
    ua.account_type,
    ua.member_id,
    ap.id,
    ap.position_code,
    coalesce(
      array(
        select pg.permission_code
        from authorization_private.executive_permission_grants pg
        where pg.appointment_id = ap.id
          and pg.revoked_at is null
          and (pg.expires_at is null or pg.expires_at > clock_timestamp())
        order by pg.permission_code
      ),
      array[]::text[]
    ),
    coalesce(
      (
        select jsonb_agg(jsonb_build_object(
          'grant_id', pg.id,
          'permission_code', pg.permission_code,
          'expires_at', pg.expires_at
        ) order by pg.permission_code)
        from authorization_private.executive_permission_grants pg
        where pg.appointment_id = ap.id
          and pg.revoked_at is null
          and (pg.expires_at is null or pg.expires_at > clock_timestamp())
      ),
      '[]'::jsonb
    )
  from public.user_accounts ua
  join auth.users au on au.id = ua.auth_user_id
  left join authorization_private.executive_appointments ap
    on ap.account_id = ua.id and ap.org_unit_id = p_scope_id and ap.revoked_at is null
  where ua.account_status = 'active'
    and (
      (ua.account_type = 'member' and ua.member_id is not null and exists (
        select 1 from public.members m
        where m.id = ua.member_id and m.membership_status = 'active'
          and m.org_unit_id = p_scope_id and m.org_unit_type = 'parish'
      ))
      or ua.account_type = 'non_member_executive'
    )
    and (v_search is null or au.email ilike '%' || v_search || '%')
  order by au.email asc
  limit p_limit;
end;
$$;

alter function public.list_technical_director_governance_targets(uuid,text,integer) owner to postgres;
revoke all on function public.list_technical_director_governance_targets(uuid,text,integer)
  from public, anon, service_role;
grant execute on function public.list_technical_director_governance_targets(uuid,text,integer)
  to authenticated;

create table membership_private.safeguarding_records (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references membership_private.applications(id) on delete restrict,
  org_unit_id uuid not null references public.org_units(id) on delete restrict,
  org_unit_type text not null default 'parish' check (org_unit_type = 'parish'),
  category text not null check (category in ('minor_protection', 'welfare_concern', 'other_approved')),
  summary text not null check (length(btrim(summary)) between 1 and 1000),
  recorded_by_auth_user_id uuid not null references auth.users(id) on delete restrict,
  recorded_at timestamptz not null default clock_timestamp()
);

create index safeguarding_records_application_time_idx
  on membership_private.safeguarding_records(application_id, recorded_at desc, id);

create function membership_private.prevent_safeguarding_record_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using errcode = '55000', message = 'Safeguarding records are append-only.';
end;
$$;

create function membership_private.validate_safeguarding_record_scope()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from membership_private.applications a
    where a.id = new.application_id and a.org_unit_id = new.org_unit_id
  ) then
    raise exception using errcode = '23514', message = 'Safeguarding record scope mismatch.';
  end if;
  return new;
end;
$$;

create trigger safeguarding_records_scope_guard
before insert or update on membership_private.safeguarding_records
for each row execute function membership_private.validate_safeguarding_record_scope();

create trigger safeguarding_records_append_only
before update or delete on membership_private.safeguarding_records
for each row execute function membership_private.prevent_safeguarding_record_mutation();

alter table membership_private.safeguarding_records enable row level security;
revoke all on membership_private.safeguarding_records from public, anon, authenticated, service_role;
revoke all on function membership_private.prevent_safeguarding_record_mutation()
  from public, anon, authenticated, service_role;
revoke all on function membership_private.validate_safeguarding_record_scope()
  from public, anon, authenticated, service_role;

create function public.read_membership_application_safeguarding(
  p_application_id uuid,
  p_limit integer default 50
)
returns table (
  record_id uuid,
  category text,
  summary text,
  recorded_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_scope uuid;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated'
     or p_application_id is null or p_limit not between 1 and 100 then
    raise exception using errcode = '42501', message = 'Safeguarding information access denied.';
  end if;

  select a.org_unit_id into v_scope
  from membership_private.applications a
  where a.id = p_application_id;

  if not found or v_scope is distinct from '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or not authorization_private.has_executive_permission(
       'membership_application.safeguarding.read', v_scope
     ) then
    raise exception using errcode = '42501', message = 'Safeguarding information access denied.';
  end if;

  insert into authorization_private.authorization_audit(
    actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome
  ) values (
    v_actor, 'authenticated-authorized-operation',
    'membership_application.safeguarding.read', p_application_id, v_scope, 'allowed'
  );

  return query
  select r.id, r.category, r.summary, r.recorded_at
  from membership_private.safeguarding_records r
  where r.application_id = p_application_id and r.org_unit_id = v_scope
  order by r.recorded_at desc, r.id desc
  limit p_limit;
end;
$$;

alter function public.read_membership_application_safeguarding(uuid,integer) owner to postgres;
revoke all on function public.read_membership_application_safeguarding(uuid,integer)
  from public, anon, service_role;
grant execute on function public.read_membership_application_safeguarding(uuid,integer)
  to authenticated;

create function public.read_membership_authorization_audit_page(
  p_scope_id uuid,
  p_action_code text default null,
  p_before timestamptz default null,
  p_limit integer default 50
)
returns table (
  audit_id uuid,
  actor_auth_user_id uuid,
  actor_reference text,
  action_code text,
  resource_id uuid,
  occurred_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_action text := nullif(btrim(p_action_code), '');
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated'
     or p_scope_id is distinct from '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or p_limit not between 1 and 100
     or not authorization_private.has_executive_permission(
       'membership_review_security_audit.read', p_scope_id
     ) then
    raise exception using errcode = '42501', message = 'Membership authorization audit access denied.';
  end if;

  insert into authorization_private.authorization_audit(
    actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome
  ) values (
    v_actor, 'authenticated-authorized-operation',
    'membership_review_security_audit.read', null, p_scope_id, 'allowed'
  );

  return query
  select a.id, a.actor_auth_user_id, a.actor_reference, a.action_code, a.resource_id, a.occurred_at
  from authorization_private.authorization_audit a
  where a.scope_id = p_scope_id
    and a.action_code <> 'membership_review_security_audit.read'
    and (v_action is null or a.action_code = v_action)
    and (p_before is null or a.occurred_at < p_before)
  order by a.occurred_at desc, a.id desc
  limit p_limit;
end;
$$;

alter function public.read_membership_authorization_audit_page(uuid,text,timestamptz,integer)
  owner to postgres;
revoke all on function public.read_membership_authorization_audit_page(uuid,text,timestamptz,integer)
  from public, anon, service_role;
grant execute on function public.read_membership_authorization_audit_page(uuid,text,timestamptz,integer)
  to authenticated;

create table authorization_private.platform_admin_contingency_delegations (
  id uuid primary key default gen_random_uuid(),
  target_account_id uuid not null references public.user_accounts(id) on delete restrict,
  scope_id uuid not null references public.org_units(id) on delete restrict,
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  allowed_actions text[] not null,
  allowed_permission_codes text[] not null,
  authorization_reference text not null check (length(btrim(authorization_reference)) between 1 and 200),
  identity_verification_reference text not null check (length(btrim(identity_verification_reference)) between 1 and 200),
  activated_by_auth_user_id uuid not null references auth.users(id) on delete restrict,
  activated_at timestamptz not null default clock_timestamp(),
  revoked_by_auth_user_id uuid references auth.users(id) on delete restrict,
  revoked_at timestamptz,
  revocation_reference text check (revocation_reference is null or length(btrim(revocation_reference)) between 1 and 200),
  constraint contingency_interval_valid check (expires_at > starts_at),
  constraint contingency_revocation_pair check (
    (revoked_at is null and revoked_by_auth_user_id is null and revocation_reference is null)
    or (revoked_at is not null and revoked_by_auth_user_id is not null and revocation_reference is not null)
  ),
  constraint contingency_actions_allowlisted check (
    cardinality(allowed_actions) between 1 and 2
    and allowed_actions <@ array['executive.permission.grant','executive.permission.revoke']::text[]
  ),
  constraint contingency_permissions_nonempty check (cardinality(allowed_permission_codes) between 1 and 100)
);

create table authorization_private.platform_admin_contingency_history (
  id uuid primary key default gen_random_uuid(),
  delegation_id uuid not null references authorization_private.platform_admin_contingency_delegations(id) on delete restrict,
  event_type text not null check (event_type in ('activated','revoked')),
  actor_auth_user_id uuid not null references auth.users(id) on delete restrict,
  occurred_at timestamptz not null default clock_timestamp(),
  evidence_reference text not null check (length(btrim(evidence_reference)) between 1 and 200)
);

create function authorization_private.prevent_contingency_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using errcode = '55000', message = 'Contingency authority history is append-only.';
end;
$$;

create trigger platform_admin_contingency_history_append_only
before update or delete on authorization_private.platform_admin_contingency_history
for each row execute function authorization_private.prevent_contingency_mutation();

alter table authorization_private.platform_admin_contingency_delegations enable row level security;
alter table authorization_private.platform_admin_contingency_history enable row level security;
revoke all on authorization_private.platform_admin_contingency_delegations,
  authorization_private.platform_admin_contingency_history
  from public, anon, authenticated, service_role;
revoke all on function authorization_private.prevent_contingency_mutation()
  from public, anon, authenticated, service_role;

create function public.activate_platform_admin_contingency(
  p_target_account_id uuid,
  p_scope_id uuid,
  p_starts_at timestamptz,
  p_expires_at timestamptz,
  p_allowed_actions text[],
  p_allowed_permission_codes text[],
  p_authorization_reference text,
  p_identity_verification_reference text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_delegation uuid;
  v_action text;
  v_permission text;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated'
     or p_target_account_id is null or p_scope_id is distinct from '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or p_starts_at is null or p_expires_at is null or p_expires_at <= p_starts_at
     or p_authorization_reference is null or length(btrim(p_authorization_reference)) not between 1 and 200
     or p_identity_verification_reference is null
       or length(btrim(p_identity_verification_reference)) not between 1 and 200
     or not authorization_private.lock_executive_permission(
       'executive.contingency.activate', p_scope_id
     ) then
    raise exception using errcode = '42501', message = 'Contingency activation denied.';
  end if;

  if not exists (
    select 1
    from authorization_private.platform_role_assignments pra
    join public.user_accounts ua on ua.id = pra.account_id
    where pra.account_id = p_target_account_id
      and pra.role_code = 'PLATFORM_ADMIN'
      and pra.scope_type = 'platform'
      and pra.scope_id is null
      and pra.revoked_at is null
      and ua.account_status = 'active'
  ) then
    raise exception using errcode = '42501', message = 'Contingency target is not an active platform administrator.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'platform-admin-contingency:' || p_target_account_id::text || ':' || p_scope_id::text,
      0
    )
  );
  if exists (
    select 1
    from authorization_private.platform_admin_contingency_delegations d
    where d.target_account_id = p_target_account_id
      and d.scope_id = p_scope_id
      and d.revoked_at is null
      and d.expires_at > clock_timestamp()
  ) then
    raise exception using errcode = '23505', message = 'An active contingency delegation already exists.';
  end if;

  if p_allowed_actions is null or cardinality(p_allowed_actions) not between 1 and 2
     or cardinality(p_allowed_actions) <> (
       select count(distinct action) from unnest(p_allowed_actions) action
     )
     or p_allowed_actions <@ array['executive.permission.grant','executive.permission.revoke']::text[] is false
     or p_allowed_permission_codes is null or cardinality(p_allowed_permission_codes) not between 1 and 100
     or cardinality(p_allowed_permission_codes) <> (
       select count(distinct permission) from unnest(p_allowed_permission_codes) permission
     ) then
    raise exception using errcode = '22023', message = 'Contingency action or permission list is invalid.';
  end if;

  foreach v_permission in array p_allowed_permission_codes loop
    if not exists (
      select 1
      from authorization_private.executive_position_permission_ceiling ceiling
      where ceiling.permission_code = v_permission
    ) then
      raise exception using errcode = '22023', message = 'Contingency permission is not approved.';
    end if;
  end loop;

  insert into authorization_private.platform_admin_contingency_delegations(
    target_account_id, scope_id, starts_at, expires_at, allowed_actions,
    allowed_permission_codes, authorization_reference, identity_verification_reference,
    activated_by_auth_user_id
  ) values (
    p_target_account_id, p_scope_id, p_starts_at, p_expires_at, p_allowed_actions,
    p_allowed_permission_codes, btrim(p_authorization_reference),
    btrim(p_identity_verification_reference), v_actor
  ) returning id into v_delegation;

  insert into authorization_private.platform_admin_contingency_history(
    delegation_id, event_type, actor_auth_user_id, evidence_reference
  ) values (
    v_delegation, 'activated', v_actor, btrim(p_authorization_reference)
  );

  insert into authorization_private.authorization_audit(
    actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome
  ) values (
    v_actor, 'authenticated-authorized-operation',
    'executive.contingency.activate', v_delegation, p_scope_id, 'allowed'
  );
  return v_delegation;
end;
$$;

alter function public.activate_platform_admin_contingency(
  uuid,uuid,timestamptz,timestamptz,text[],text[],text,text
) owner to postgres;
revoke all on function public.activate_platform_admin_contingency(
  uuid,uuid,timestamptz,timestamptz,text[],text[],text,text
) from public, anon, service_role;
grant execute on function public.activate_platform_admin_contingency(
  uuid,uuid,timestamptz,timestamptz,text[],text[],text,text
) to authenticated;

create function public.revoke_platform_admin_contingency(
  p_delegation_id uuid,
  p_reason_reference text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_delegation authorization_private.platform_admin_contingency_delegations%rowtype;
begin
  select * into v_delegation
  from authorization_private.platform_admin_contingency_delegations
  where id = p_delegation_id
  for update;

  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated'
     or not found or v_delegation.revoked_at is not null
     or p_reason_reference is null or length(btrim(p_reason_reference)) not between 1 and 200
     or not authorization_private.lock_executive_permission(
       'executive.contingency.activate', v_delegation.scope_id
     ) then
    raise exception using errcode = '42501', message = 'Contingency revocation denied.';
  end if;

  update authorization_private.platform_admin_contingency_delegations
  set revoked_by_auth_user_id = v_actor,
      revoked_at = clock_timestamp(),
      revocation_reference = btrim(p_reason_reference)
  where id = p_delegation_id;

  insert into authorization_private.platform_admin_contingency_history(
    delegation_id, event_type, actor_auth_user_id, evidence_reference
  ) values (
    p_delegation_id, 'revoked', v_actor, btrim(p_reason_reference)
  );

  insert into authorization_private.authorization_audit(
    actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome
  ) values (
    v_actor, 'authenticated-authorized-operation',
    'executive.contingency.revoke', p_delegation_id, v_delegation.scope_id, 'allowed'
  );
end;
$$;

alter function public.revoke_platform_admin_contingency(uuid,text) owner to postgres;
revoke all on function public.revoke_platform_admin_contingency(uuid,text)
  from public, anon, service_role;
grant execute on function public.revoke_platform_admin_contingency(uuid,text)
  to authenticated;

create function public.get_platform_admin_contingency_status(p_scope_id uuid)
returns table (
  delegation_id uuid,
  target_account_id uuid,
  starts_at timestamptz,
  expires_at timestamptz,
  allowed_actions text[],
  allowed_permission_codes text[],
  authorization_reference text,
  identity_verification_reference text,
  activated_at timestamptz,
  revoked_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated'
     or p_scope_id is distinct from '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
     or not authorization_private.has_executive_permission(
       'executive.contingency.activate', p_scope_id
     ) then
    raise exception using errcode = '42501', message = 'Contingency status access denied.';
  end if;

  return query
  select d.id, d.target_account_id, d.starts_at, d.expires_at,
         d.allowed_actions, d.allowed_permission_codes,
         d.authorization_reference, d.identity_verification_reference,
         d.activated_at, d.revoked_at
  from authorization_private.platform_admin_contingency_delegations d
  where d.scope_id = p_scope_id
  order by d.activated_at desc, d.id desc
  limit 20;
end;
$$;

alter function public.get_platform_admin_contingency_status(uuid) owner to postgres;
revoke all on function public.get_platform_admin_contingency_status(uuid)
  from public, anon, service_role;
grant execute on function public.get_platform_admin_contingency_status(uuid)
  to authenticated;
