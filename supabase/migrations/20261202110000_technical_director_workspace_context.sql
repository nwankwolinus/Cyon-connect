-- Provide a caller-bound, read-only projection for the current Technical Director workspace.
-- No table grants or RLS policies are changed by this function.
create function public.get_current_technical_director_workspace_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_context jsonb;
  v_has_unapproved_permissions boolean;
begin
  if coalesce(auth.role(), '') <> 'authenticated' or v_actor is null then
    raise exception using errcode = '42501', message = 'technical_director_workspace_not_authorized';
  end if;
  if not exists (
    select 1 from auth.users u where u.id = v_actor and u.email_confirmed_at is not null
  ) then
    raise exception using errcode = '42501', message = 'technical_director_workspace_not_authorized';
  end if;

  select pg_catalog.jsonb_build_object(
    'appointment_id', ap.id,
    'appointment_reference', ap.appointment_reference,
    'assigned_at', ap.assigned_at,
    'account_type', ua.account_type,
    'account_status', ua.account_status,
    'member_id', ua.member_id,
    'position_code', ap.position_code,
    'parish_id', parish.id,
    'parish_name', parish.name,
    'permission_codes', coalesce((
      select pg_catalog.jsonb_agg(grant_row.permission_code order by grant_row.permission_code)
      from authorization_private.executive_permission_grants grant_row
      join authorization_private.executive_position_permission_ceiling ceiling
        on ceiling.position_code = ap.position_code
       and ceiling.permission_code = grant_row.permission_code
      where grant_row.appointment_id = ap.id
        and grant_row.revoked_at is null
        and grant_row.granted_at <= statement_timestamp()
        and (grant_row.expires_at is null or grant_row.expires_at > statement_timestamp())
    ), '[]'::jsonb)
  )
  into v_context
  from public.user_accounts ua
  join authorization_private.executive_appointments ap
    on ap.account_id = ua.id
   and ap.position_code = 'technical_director'
   and ap.revoked_at is null
   and ap.assigned_at <= statement_timestamp()
  join public.org_units parish
    on parish.id = ap.org_unit_id
   and parish.unit_type = 'parish'
  where ua.auth_user_id = v_actor
    and ua.account_type = 'non_member_executive'
    and ua.member_id is null
    and ua.account_status = 'active'
  order by ap.assigned_at desc
  limit 1;

  if v_context is null then return null; end if;

  select exists (
    select 1
    from authorization_private.executive_permission_grants grant_row
    where grant_row.appointment_id = (v_context ->> 'appointment_id')::uuid
      and grant_row.revoked_at is null
      and grant_row.granted_at <= statement_timestamp()
      and (grant_row.expires_at is null or grant_row.expires_at > statement_timestamp())
      and not exists (
        select 1
        from authorization_private.executive_position_permission_ceiling ceiling
        where ceiling.position_code = 'technical_director'
          and ceiling.permission_code = grant_row.permission_code
      )
  ) into v_has_unapproved_permissions;

  return v_context || pg_catalog.jsonb_build_object(
    'has_unapproved_live_permissions', v_has_unapproved_permissions
  );
end;
$$;

alter function public.get_current_technical_director_workspace_context() owner to postgres;
revoke all on function public.get_current_technical_director_workspace_context()
  from public, anon, service_role;
grant execute on function public.get_current_technical_director_workspace_context()
  to authenticated;

comment on function public.get_current_technical_director_workspace_context() is
  'Returns only the authenticated caller’s active non-member Technical Director appointment, parish and live ceiling-bounded grants.';
