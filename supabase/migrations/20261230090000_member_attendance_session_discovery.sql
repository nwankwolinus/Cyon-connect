create function public.list_my_available_attendance_sessions(p_limit integer default 20)
returns table (
  session_reference uuid,
  meeting_title text,
  meeting_category text,
  scheduled_starts_at timestamptz,
  window_opens_at timestamptz,
  late_after_at timestamptz,
  window_closes_at timestamptz,
  check_in_available boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := statement_timestamp();
  v_account public.user_accounts%rowtype;
  v_member public.members%rowtype;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'attendance_unauthenticated';
  end if;
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception using errcode = '22023', message = 'attendance_session_limit_invalid';
  end if;

  select * into v_account
  from public.user_accounts
  where auth_user_id = v_actor;
  if not found or v_account.account_status <> 'active'
     or v_account.account_type <> 'member' or v_account.member_id is null then
    raise exception using errcode = '42501', message = 'attendance_member_account_ineligible';
  end if;

  select * into v_member
  from public.members
  where id = v_account.member_id;
  if not found or v_member.membership_status <> 'active'
     or v_member.org_unit_type <> 'parish' then
    raise exception using errcode = '42501', message = 'attendance_member_status_ineligible';
  end if;

  return query
  select
    s.public_reference,
    s.meeting_title,
    s.meeting_category,
    s.scheduled_starts_at,
    s.window_opens_at,
    s.late_after_at,
    s.window_closes_at,
    s.window_opens_at <= v_now
  from attendance_private.attendance_sessions s
  where s.org_unit_id = v_member.org_unit_id
    and s.org_unit_type = 'parish'
    and s.status = 'open'
    and s.window_closes_at >= v_now
  order by s.scheduled_starts_at asc, s.created_at asc
  limit p_limit;
end;
$$;
alter function public.list_my_available_attendance_sessions(integer) owner to postgres;
revoke all on function public.list_my_available_attendance_sessions(integer) from public, anon, service_role;
grant execute on function public.list_my_available_attendance_sessions(integer) to authenticated;
