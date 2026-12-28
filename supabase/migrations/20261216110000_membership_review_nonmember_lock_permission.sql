create or replace function authorization_private.lock_executive_permission_for_actor(
  p_actor_auth_id uuid,
  p_permission text,
  p_scope uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_actor_auth_id is null or p_permission is null or p_scope is null then
    return false;
  end if;

  perform 1
  from public.user_accounts ua
  join authorization_private.executive_appointments ap
    on ap.account_id = ua.id
   and ap.org_unit_id = p_scope
   and ap.revoked_at is null
  join authorization_private.executive_position_permission_ceiling ceiling
    on ceiling.position_code = ap.position_code
   and ceiling.permission_code = p_permission
  join authorization_private.executive_permission_grants g
    on g.appointment_id = ap.id
   and g.permission_code = p_permission
   and g.revoked_at is null
   and (g.expires_at is null or g.expires_at > clock_timestamp())
  join public.org_units scope_unit
    on scope_unit.id = ap.org_unit_id
   and scope_unit.unit_type = 'parish'
  where ua.auth_user_id = p_actor_auth_id
    and ua.account_status = 'active'
    and ap.org_unit_type = 'parish'
    and (
      (
        ua.account_type = 'member'
        and ua.member_id is not null
        and exists (
          select 1
          from public.members m
          where m.id = ua.member_id
            and m.membership_status = 'active'
        )
      )
      or (ua.account_type = 'non_member_executive' and ua.member_id is null)
    )
  for share of ua, ap, g;

  return found;
end;
$$;

alter function authorization_private.lock_executive_permission_for_actor(uuid,text,uuid)
  owner to postgres;
revoke all on function authorization_private.lock_executive_permission_for_actor(uuid,text,uuid)
  from public, anon, authenticated, service_role;
