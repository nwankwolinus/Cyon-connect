-- Consolidate attendance management behind one explicit permission.
-- Legacy grant rows remain untouched for audit history, but no longer authorize
-- attendance actions or appear as effective permissions in identity context.

alter table authorization_private.executive_position_permission_ceiling
  drop constraint if exists executive_position_permission_ceiling_position_code_check;
alter table authorization_private.executive_position_permission_ceiling
  add constraint executive_position_permission_ceiling_position_code_check check (
    position_code in (
      'technical_director', 'parish_priest', 'president', 'vice_president', 'secretary', 'pro',
      'financial_secretary', 'provost', 'welfare', 'socials', 'faith_formator',
      'treasurer', 'youth_chaplain', 'other_executive'
    )
  );

alter table authorization_private.executive_appointments
  drop constraint if exists executive_appointments_position_code_check;
alter table authorization_private.executive_appointments
  add constraint executive_appointments_position_code_check check (
    position_code in (
      'technical_director', 'parish_priest', 'president', 'vice_president', 'secretary', 'pro',
      'financial_secretary', 'provost', 'welfare', 'socials', 'faith_formator',
      'treasurer', 'youth_chaplain', 'other_executive'
    )
  );

insert into authorization_private.executive_permission_definitions (code, description)
values (
  'attendance.manage',
  'Create and view attendance sessions, manage QR attendance, mark and correct attendance, and read attendance reports.'
)
on conflict (code) do update
set description = excluded.description;

update authorization_private.executive_permission_definitions
set description = 'Retired; retained only for historical grant records.'
where code in (
  'attendance.session.create',
  'attendance.session.read',
  'attendance.qr.manage',
  'attendance.record.manual_mark',
  'attendance.record.correct',
  'attendance.report.read'
);

delete from authorization_private.executive_position_permission_ceiling
where permission_code in (
  'attendance.session.create',
  'attendance.session.read',
  'attendance.qr.manage',
  'attendance.record.manual_mark',
  'attendance.record.correct',
  'attendance.report.read'
);

insert into authorization_private.executive_position_permission_ceiling (
  position_code,
  permission_code
)
values
  ('president', 'attendance.manage'),
  ('vice_president', 'attendance.manage'),
  ('secretary', 'attendance.manage')
on conflict (position_code, permission_code) do nothing;

create or replace function authorization_private.resolve_executive_permission_code(
  p_permission text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_permission in (
      'attendance.session.create',
      'attendance.session.read',
      'attendance.qr.manage',
      'attendance.record.manual_mark',
      'attendance.record.correct',
      'attendance.report.read'
    ) then 'attendance.manage'
    else p_permission
  end
$$;

create or replace function authorization_private.has_executive_permission(
  p_permission text,
  p_scope uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.user_accounts ua
    join authorization_private.executive_appointments ap
      on ap.account_id = ua.id
     and ap.org_unit_id = p_scope
     and ap.revoked_at is null
     and ap.assigned_at <= statement_timestamp()
    join authorization_private.executive_position_permission_ceiling ceiling
      on ceiling.position_code = ap.position_code
     and ceiling.permission_code =
       authorization_private.resolve_executive_permission_code(p_permission)
    join authorization_private.executive_permission_grants grant_row
      on grant_row.appointment_id = ap.id
     and grant_row.permission_code =
       authorization_private.resolve_executive_permission_code(p_permission)
     and grant_row.revoked_at is null
     and grant_row.granted_at <= statement_timestamp()
     and (grant_row.expires_at is null or grant_row.expires_at > statement_timestamp())
    join public.org_units scope_unit
      on scope_unit.id = ap.org_unit_id
     and scope_unit.unit_type = 'parish'
    where ua.auth_user_id = auth.uid()
      and ua.account_status = 'active'
      and (
        authorization_private.resolve_executive_permission_code(p_permission) <> 'attendance.manage'
        or ap.org_unit_id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
      )
      and (
        (
          ua.account_type = 'member'
          and ua.member_id is not null
          and exists (
            select 1
            from public.members m
            where m.id = ua.member_id
              and m.membership_status = 'active'
              and m.org_unit_id = ap.org_unit_id
              and m.org_unit_type = ap.org_unit_type
              and m.org_unit_type = 'parish'
          )
        )
        or (ua.account_type = 'non_member_executive' and ua.member_id is null)
      )
  )
$$;

create or replace function authorization_private.lock_executive_permission(
  p_permission text,
  p_scope uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_permission text :=
    authorization_private.resolve_executive_permission_code(p_permission);
begin
  if auth.uid() is null then
    return false;
  end if;

  perform 1
  from public.user_accounts ua
  join authorization_private.executive_appointments ap
    on ap.account_id = ua.id
   and ap.org_unit_id = p_scope
   and ap.revoked_at is null
   and ap.assigned_at <= statement_timestamp()
  join authorization_private.executive_position_permission_ceiling ceiling
    on ceiling.position_code = ap.position_code
   and ceiling.permission_code = v_permission
  join authorization_private.executive_permission_grants grant_row
    on grant_row.appointment_id = ap.id
   and grant_row.permission_code = v_permission
   and grant_row.revoked_at is null
   and grant_row.granted_at <= statement_timestamp()
   and (grant_row.expires_at is null or grant_row.expires_at > statement_timestamp())
  join public.org_units scope_unit
    on scope_unit.id = ap.org_unit_id
   and scope_unit.unit_type = 'parish'
  where ua.auth_user_id = auth.uid()
    and ua.account_status = 'active'
    and (
      v_permission <> 'attendance.manage'
      or ap.org_unit_id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
    )
    and (
      (
        ua.account_type = 'member'
        and ua.member_id is not null
        and exists (
          select 1
          from public.members m
          where m.id = ua.member_id
            and m.membership_status = 'active'
            and m.org_unit_id = ap.org_unit_id
            and m.org_unit_type = ap.org_unit_type
            and m.org_unit_type = 'parish'
        )
      )
      or (ua.account_type = 'non_member_executive' and ua.member_id is null)
    )
  for share of ua, ap, grant_row;

  return found;
end;
$$;

create or replace function attendance_private.lock_actor_permission_appointment(
  p_permission text,
  p_scope_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_permission text :=
    authorization_private.resolve_executive_permission_code(p_permission);
  v_appointment_id uuid;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated'
     or not authorization_private.lock_executive_permission(v_permission, p_scope_id) then
    return null;
  end if;

  select ap.id into v_appointment_id
  from public.user_accounts ua
  join authorization_private.executive_appointments ap
    on ap.account_id = ua.id
   and ap.org_unit_id = p_scope_id
   and ap.revoked_at is null
   and ap.assigned_at <= statement_timestamp()
  join authorization_private.executive_position_permission_ceiling ceiling
    on ceiling.position_code = ap.position_code
   and ceiling.permission_code = v_permission
  join authorization_private.executive_permission_grants grant_row
    on grant_row.appointment_id = ap.id
   and grant_row.permission_code = v_permission
   and grant_row.revoked_at is null
   and grant_row.granted_at <= statement_timestamp()
   and (grant_row.expires_at is null or grant_row.expires_at > statement_timestamp())
  where ua.auth_user_id = v_actor
    and ua.account_status = 'active'
    and (
      (
        ua.account_type = 'member'
        and ua.member_id is not null
        and exists (
          select 1
          from public.members m
          where m.id = ua.member_id
            and m.membership_status = 'active'
            and m.org_unit_id = ap.org_unit_id
            and m.org_unit_type = ap.org_unit_type
            and m.org_unit_type = 'parish'
        )
      )
      or (ua.account_type = 'non_member_executive' and ua.member_id is null)
    )
  order by ap.assigned_at desc, ap.id
  limit 1;

  return v_appointment_id;
end;
$$;

create or replace function authorization_private.enforce_attendance_manage_scope()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.permission_code = 'attendance.manage'
     and not exists (
       select 1
       from authorization_private.executive_appointments ap
       join public.org_units parish
         on parish.id = ap.org_unit_id
        and parish.unit_type = 'parish'
        and parish.name = 'SS Joachim and Anne Catholic Church, Ijegun'
       where ap.id = new.appointment_id
         and ap.org_unit_id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
         and ap.position_code in ('president', 'vice_president', 'secretary')
         and ap.org_unit_type = 'parish'
     ) then
    raise exception using errcode = '42501', message = 'attendance_manage_scope_denied';
  end if;
  return new;
end;
$$;

drop trigger if exists executive_permission_grants_attendance_manage_scope
  on authorization_private.executive_permission_grants;
create trigger executive_permission_grants_attendance_manage_scope
before insert or update of appointment_id, permission_code
on authorization_private.executive_permission_grants
for each row execute function authorization_private.enforce_attendance_manage_scope();

create or replace function public.get_my_attendance_actor_capabilities(
  p_parish_id uuid default '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
)
returns table (
  account_type text,
  member_id uuid,
  can_member_attend boolean,
  can_create_session boolean,
  can_read_session boolean,
  can_manage_qr boolean,
  can_manual_mark boolean,
  can_correct_record boolean,
  can_read_report boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_account public.user_accounts%rowtype;
  v_member_active boolean := false;
  v_can_manage_attendance boolean;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'attendance_unauthenticated';
  end if;

  select * into v_account
  from public.user_accounts
  where auth_user_id = v_actor;

  if not found or v_account.account_status <> 'active' then
    return query select null::text, null::uuid, false, false, false, false, false, false, false;
    return;
  end if;

  if v_account.account_type = 'member' and v_account.member_id is not null then
    select exists (
      select 1
      from public.members m
      where m.id = v_account.member_id
        and m.org_unit_id = p_parish_id
        and m.org_unit_type = 'parish'
        and m.membership_status = 'active'
    ) into v_member_active;
  end if;

  v_can_manage_attendance :=
    authorization_private.has_executive_permission('attendance.manage', p_parish_id);

  return query select
    v_account.account_type,
    v_account.member_id,
    v_member_active,
    v_can_manage_attendance,
    v_can_manage_attendance,
    v_can_manage_attendance,
    v_can_manage_attendance,
    v_can_manage_attendance,
    v_can_manage_attendance;
end;
$$;

create or replace function public.get_current_member_executive_authority_context()
returns table (
  account_id uuid,
  account_type text,
  account_status text,
  member_id uuid,
  appointment_id uuid,
  position_code text,
  parish_id uuid,
  parish_name text,
  permission_codes text[],
  has_unapproved_live_permissions boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'authenticated' or auth.uid() is null then
    raise exception using errcode = '42501', message = 'executive_authority_not_authorized';
  end if;

  return query
  select
    ua.id,
    ua.account_type,
    ua.account_status,
    m.id,
    ap.id,
    ap.position_code,
    parish.id,
    parish.name,
    coalesce(
      array_agg(grant_row.permission_code order by grant_row.permission_code)
        filter (
          where ceiling.permission_code is not null
            and (
              grant_row.permission_code <> 'attendance.manage'
              or parish.id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
            )
            and grant_row.permission_code not in (
              'attendance.session.create',
              'attendance.session.read',
              'attendance.qr.manage',
              'attendance.record.manual_mark',
              'attendance.record.correct',
              'attendance.report.read'
            )
        ),
      array[]::text[]
    ),
    exists (
      select 1
      from authorization_private.executive_permission_grants unapproved
      where unapproved.appointment_id = ap.id
        and unapproved.revoked_at is null
        and unapproved.granted_at <= statement_timestamp()
        and (unapproved.expires_at is null or unapproved.expires_at > statement_timestamp())
        and unapproved.permission_code not in (
          'attendance.session.create',
          'attendance.session.read',
          'attendance.qr.manage',
          'attendance.record.manual_mark',
          'attendance.record.correct',
          'attendance.report.read'
        )
        and not exists (
          select 1
          from authorization_private.executive_position_permission_ceiling unapproved_ceiling
          where unapproved_ceiling.position_code = ap.position_code
            and unapproved_ceiling.permission_code = unapproved.permission_code
        )
    )
  from public.user_accounts ua
  join public.members m
    on m.id = ua.member_id
   and m.membership_status = 'active'
  join authorization_private.executive_appointments ap
    on ap.account_id = ua.id
   and ap.org_unit_id = m.org_unit_id
   and ap.org_unit_type = m.org_unit_type
   and ap.revoked_at is null
   and ap.assigned_at <= statement_timestamp()
  join public.org_units parish
    on parish.id = ap.org_unit_id
   and parish.unit_type = 'parish'
  left join authorization_private.executive_permission_grants grant_row
    on grant_row.appointment_id = ap.id
   and grant_row.revoked_at is null
   and grant_row.granted_at <= statement_timestamp()
   and (grant_row.expires_at is null or grant_row.expires_at > statement_timestamp())
  left join authorization_private.executive_position_permission_ceiling ceiling
    on ceiling.position_code = ap.position_code
   and ceiling.permission_code = grant_row.permission_code
  where ua.auth_user_id = auth.uid()
    and ua.account_type = 'member'
    and ua.member_id is not null
    and ua.account_status = 'active'
    and m.org_unit_type = 'parish'
  group by ua.id, ua.account_type, ua.account_status, m.id, ap.id, parish.id, parish.name
  order by ap.assigned_at desc, ap.id;
end;
$$;

alter function authorization_private.resolve_executive_permission_code(text) owner to postgres;
alter function authorization_private.has_executive_permission(text, uuid) owner to postgres;
alter function authorization_private.lock_executive_permission(text, uuid) owner to postgres;
alter function attendance_private.lock_actor_permission_appointment(text, uuid) owner to postgres;
alter function authorization_private.enforce_attendance_manage_scope() owner to postgres;
alter function public.get_my_attendance_actor_capabilities(uuid) owner to postgres;
alter function public.get_current_member_executive_authority_context() owner to postgres;

revoke all on function authorization_private.resolve_executive_permission_code(text)
  from public, anon, authenticated, service_role;
revoke all on function authorization_private.has_executive_permission(text, uuid)
  from public, anon, authenticated, service_role;
revoke all on function authorization_private.lock_executive_permission(text, uuid)
  from public, anon, authenticated, service_role;
revoke all on function attendance_private.lock_actor_permission_appointment(text, uuid)
  from public, anon, authenticated, service_role;
revoke all on function authorization_private.enforce_attendance_manage_scope()
  from public, anon, authenticated, service_role;
revoke all on function public.get_my_attendance_actor_capabilities(uuid)
  from public, anon, service_role;
grant execute on function public.get_my_attendance_actor_capabilities(uuid)
  to authenticated;
revoke all on function public.get_current_member_executive_authority_context()
  from public, anon, service_role;
grant execute on function public.get_current_member_executive_authority_context()
  to authenticated;

create or replace function public.assign_cyon_executive_role(
  p_target_account_id uuid,
  p_position_code text,
  p_scope_id uuid,
  p_appointment_reference text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_account uuid;
  v_appointment uuid;
begin
  v_actor_account := authorization_private.authorized_actor_account(v_actor);

  if v_actor is null or v_actor_account is null or p_target_account_id = v_actor_account
     or p_position_code is null or p_position_code = 'technical_director'
     or p_scope_id is null
     or p_appointment_reference is null
     or length(btrim(p_appointment_reference)) not between 1 and 200
     or not exists (
       select 1
       from public.org_units
       where id = p_scope_id and unit_type = 'parish'
     )
     or not authorization_private.lock_executive_permission('executive.role.assign', p_scope_id) then
    raise exception using errcode = '42501', message = 'Executive role assignment denied.';
  end if;

  if not exists (
    select 1
    from public.user_accounts ua
    where ua.id = p_target_account_id
      and ua.account_status = 'active'
      and (
        (
          ua.account_type = 'member'
          and ua.member_id is not null
          and exists (
            select 1
            from public.members m
            where m.id = ua.member_id
              and m.membership_status = 'active'
              and m.org_unit_id = p_scope_id
              and m.org_unit_type = 'parish'
          )
        )
        or (ua.account_type = 'non_member_executive' and ua.member_id is null)
      )
  ) then
    raise exception using errcode = '42501', message = 'Executive role assignment denied.';
  end if;

  if p_position_code not in (
    'parish_priest', 'president', 'vice_president', 'secretary', 'pro',
    'financial_secretary', 'provost', 'welfare', 'socials', 'faith_formator',
    'treasurer', 'youth_chaplain', 'other_executive'
  ) then
    raise exception using errcode = '22023', message = 'Invalid executive position.';
  end if;

  if exists (
    select 1
    from authorization_private.executive_appointments
    where account_id = p_target_account_id
      and org_unit_id = p_scope_id
      and revoked_at is null
  ) then
    raise exception using errcode = '23505',
      message = 'An active executive appointment already exists for this account and scope.';
  end if;

  insert into authorization_private.executive_appointments (
    account_id,
    position_code,
    org_unit_id,
    appointment_reference,
    assigned_by_auth_user_id,
    assigned_by_reference
  )
  values (
    p_target_account_id,
    p_position_code,
    p_scope_id,
    btrim(p_appointment_reference),
    v_actor,
    'authenticated-authorized-operation'
  )
  returning id into v_appointment;

  insert into authorization_private.authorization_audit (
    actor_auth_user_id,
    actor_reference,
    action_code,
    resource_id,
    scope_id,
    outcome
  )
  values (
    v_actor,
    'authenticated-authorized-operation',
    'executive.role.assign',
    v_appointment,
    p_scope_id,
    'allowed'
  );

  return v_appointment;
end;
$$;

alter function public.assign_cyon_executive_role(uuid, text, uuid, text) owner to postgres;
revoke all on function public.assign_cyon_executive_role(uuid, text, uuid, text)
  from public, anon, service_role;
grant execute on function public.assign_cyon_executive_role(uuid, text, uuid, text)
  to authenticated;

comment on function public.get_my_attendance_actor_capabilities(uuid) is
  'Returns attendance member eligibility and six management capabilities derived from the single explicit parish-scoped attendance.manage grant.';
