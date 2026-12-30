-- Resolve member-linked executive authority through an authenticated projection and
-- require the member's active home parish to match the appointment parish.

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
     and ceiling.permission_code = p_permission
    join authorization_private.executive_permission_grants grant_row
      on grant_row.appointment_id = ap.id
     and grant_row.permission_code = p_permission
     and grant_row.revoked_at is null
     and grant_row.granted_at <= statement_timestamp()
     and (grant_row.expires_at is null or grant_row.expires_at > statement_timestamp())
    join public.org_units scope_unit
      on scope_unit.id = ap.org_unit_id
     and scope_unit.unit_type = 'parish'
    where ua.auth_user_id = auth.uid()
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
begin
  if auth.uid() is null then return false; end if;
  perform 1
  from public.user_accounts ua
  join authorization_private.executive_appointments ap
    on ap.account_id = ua.id
   and ap.org_unit_id = p_scope
   and ap.revoked_at is null
   and ap.assigned_at <= statement_timestamp()
  join authorization_private.executive_position_permission_ceiling ceiling
    on ceiling.position_code = ap.position_code
   and ceiling.permission_code = p_permission
  join authorization_private.executive_permission_grants grant_row
    on grant_row.appointment_id = ap.id
   and grant_row.permission_code = p_permission
   and grant_row.revoked_at is null
   and grant_row.granted_at <= statement_timestamp()
   and (grant_row.expires_at is null or grant_row.expires_at > statement_timestamp())
  join public.org_units scope_unit
    on scope_unit.id = ap.org_unit_id
   and scope_unit.unit_type = 'parish'
  where ua.auth_user_id = auth.uid()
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
  for share of ua, ap, grant_row;
  return found;
end;
$$;

create function public.get_current_member_executive_authority_context()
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
        filter (where ceiling.permission_code is not null),
      array[]::text[]
    ),
    exists (
      select 1
      from authorization_private.executive_permission_grants unapproved
      where unapproved.appointment_id = ap.id
        and unapproved.revoked_at is null
        and unapproved.granted_at <= statement_timestamp()
        and (unapproved.expires_at is null or unapproved.expires_at > statement_timestamp())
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

alter function authorization_private.has_executive_permission(text, uuid) owner to postgres;
alter function authorization_private.lock_executive_permission(text, uuid) owner to postgres;
alter function public.get_current_member_executive_authority_context() owner to postgres;
revoke all on function public.get_current_member_executive_authority_context()
  from public, anon, service_role;
grant execute on function public.get_current_member_executive_authority_context()
  to authenticated;

comment on function public.get_current_member_executive_authority_context() is
  'Returns only the authenticated member account’s active parish appointments and live, position-ceiling-bounded explicit grants.';
