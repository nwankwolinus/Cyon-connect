-- Cast auth.users.email (character varying(255) on hosted Supabase PostgreSQL 17)
-- to text to match the declared return type of list_technical_director_governance_targets
-- and eliminate SQLSTATE 42804 ("structure of query does not match function result type").
create or replace function public.list_technical_director_governance_targets(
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
     or p_limit is null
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
    au.email::text,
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
