alter table attendance_private.attendance_sessions
  add column location_verification_required boolean not null default false;

alter table attendance_private.attendance_sessions
  alter column location_verification_required set default true;

create table attendance_private.attendance_location_attestation_attempts (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references attendance_private.attendance_sessions(id) on delete restrict,
  member_id uuid not null references public.members(id) on delete restrict,
  actor_auth_user_id uuid not null references auth.users(id) on delete restrict,
  outcome text not null default 'location_attestation_unavailable'
    check (outcome = 'location_attestation_unavailable'),
  attempted_at timestamptz not null default clock_timestamp()
);

alter table attendance_private.attendance_location_attestation_attempts enable row level security;
revoke all on attendance_private.attendance_location_attestation_attempts
  from public, anon, authenticated, service_role;

create trigger attendance_location_attestation_attempts_append_only
  before update or delete on attendance_private.attendance_location_attestation_attempts
  for each row execute function attendance_private.reject_attendance_mutation();

create function attendance_private.require_location_exception_reason()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.source_kind = 'manual_executive'
     and nullif(btrim(new.reason), '') is null
     and exists (
       select 1
       from attendance_private.attendance_sessions s
       where s.id = new.session_id
         and s.location_verification_required
     ) then
    raise exception using errcode = '22023',
      message = 'attendance_location_exception_reason_required';
  end if;
  return new;
end;
$$;
alter function attendance_private.require_location_exception_reason() owner to postgres;
revoke all on function attendance_private.require_location_exception_reason()
  from public, anon, authenticated, service_role;
create trigger attendance_location_manual_reason_required
  before insert on attendance_private.attendance_records
  for each row execute function attendance_private.require_location_exception_reason();

drop function public.create_attendance_session(
  text, text, text, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, boolean, text, uuid
);

create function public.create_attendance_session(
  p_meeting_title text,
  p_meeting_category text,
  p_meeting_reference text,
  p_scheduled_starts_at timestamptz,
  p_scheduled_ends_at timestamptz,
  p_window_opens_at timestamptz,
  p_late_after_at timestamptz,
  p_window_closes_at timestamptz,
  p_paper_fallback_enabled boolean default false,
  p_paper_fallback_note text default null,
  p_parish_id uuid default '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid,
  p_location_verification_required boolean default true
)
returns table (session_reference uuid, status text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_appointment_id uuid;
  v_title text := nullif(btrim(p_meeting_title), '');
  v_ref text := nullif(btrim(p_meeting_reference), '');
  v_note text := nullif(btrim(p_paper_fallback_note), '');
  v_session attendance_private.attendance_sessions%rowtype;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'attendance_session_create_denied';
  end if;

  if p_parish_id is null or v_title is null or length(v_title) > 200
     or p_meeting_category not in (
       'monthly_general_meeting','executive_meeting','faith_formation','special_meeting','other_meeting'
     )
     or (v_ref is not null and length(v_ref) > 200)
     or (v_note is not null and length(v_note) > 500)
     or p_scheduled_starts_at is null or p_scheduled_ends_at is null
     or p_scheduled_ends_at <= p_scheduled_starts_at
     or p_window_opens_at is null or p_late_after_at is null or p_window_closes_at is null
     or p_window_opens_at > p_late_after_at or p_late_after_at > p_window_closes_at
     or p_location_verification_required is null then
    raise exception using errcode = '22023', message = 'attendance_session_input_invalid';
  end if;

  v_appointment_id := attendance_private.lock_actor_permission_appointment(
    'attendance.session.create', p_parish_id
  );
  if v_appointment_id is null then
    raise exception using errcode = '42501', message = 'attendance_session_create_denied';
  end if;

  insert into attendance_private.attendance_sessions (
    org_unit_id, org_unit_type, meeting_title, meeting_category, meeting_reference,
    scheduled_starts_at, scheduled_ends_at, status,
    window_opens_at, late_after_at, window_closes_at,
    paper_fallback_enabled, paper_fallback_note,
    location_verification_required,
    created_by_auth_user_id, created_by_appointment_id
  ) values (
    p_parish_id, 'parish', v_title, p_meeting_category, v_ref,
    p_scheduled_starts_at, p_scheduled_ends_at, 'draft',
    p_window_opens_at, p_late_after_at, p_window_closes_at,
    coalesce(p_paper_fallback_enabled, false), v_note,
    p_location_verification_required,
    v_actor, v_appointment_id
  ) returning * into v_session;

  insert into attendance_private.attendance_session_history (
    session_id, org_unit_id, previous_status, resulting_status, action,
    actor_auth_user_id, actor_appointment_id, reason
  ) values (
    v_session.id, v_session.org_unit_id, null, 'draft', 'session_created',
    v_actor, v_appointment_id, v_note
  );

  insert into attendance_private.attendance_security_audit (
    actor_kind, actor_auth_user_id, actor_appointment_id, org_unit_id,
    target_session_id, action_code, outcome
  ) values (
    'authenticated_executive', v_actor, v_appointment_id, v_session.org_unit_id,
    v_session.id, 'attendance.session.create', 'allowed'
  );

  return query select v_session.public_reference, v_session.status, v_session.created_at;
end;
$$;
alter function public.create_attendance_session(
  text, text, text, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz,
  boolean, text, uuid, boolean
) owner to postgres;
revoke all on function public.create_attendance_session(
  text, text, text, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz,
  boolean, text, uuid, boolean
) from public, anon, service_role;
grant execute on function public.create_attendance_session(
  text, text, text, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz,
  boolean, text, uuid, boolean
) to authenticated;

drop function public.record_qr_attendance(uuid, text);
drop function if exists public.record_qr_attendance(
  uuid, text, double precision, double precision, double precision
);

create function public.record_qr_attendance(
  p_session_reference uuid,
  p_raw_token text
)
returns table (
  result_code text,
  record_id uuid,
  session_reference uuid,
  attendance_status text,
  recorded_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_token text := nullif(btrim(p_raw_token), '');
  v_digest bytea;
  v_account public.user_accounts%rowtype;
  v_member public.members%rowtype;
  v_session attendance_private.attendance_sessions%rowtype;
  v_qr attendance_private.attendance_qr_tokens%rowtype;
  v_status text;
  v_record attendance_private.attendance_records%rowtype;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'attendance_unauthenticated';
  end if;
  if p_session_reference is null or v_token is null or length(v_token) not between 16 and 256 then
    raise exception using errcode = '22023', message = 'attendance_qr_input_invalid';
  end if;

  select * into v_account
  from public.user_accounts
  where auth_user_id = v_actor
  for share;

  if not found or v_account.account_status <> 'active'
     or v_account.account_type <> 'member' or v_account.member_id is null then
    raise exception using errcode = '42501', message = 'attendance_member_account_ineligible';
  end if;

  select * into v_member
  from public.members
  where id = v_account.member_id
  for share;

  if not found or v_member.membership_status <> 'active' or v_member.org_unit_type <> 'parish' then
    raise exception using errcode = '42501', message = 'attendance_member_status_ineligible';
  end if;

  select * into v_session
  from attendance_private.attendance_sessions
  where public_reference = p_session_reference
  for share;

  if not found then
    raise exception using errcode = 'P0002', message = 'attendance_session_not_found';
  end if;

  if v_session.org_unit_id <> v_member.org_unit_id or v_session.org_unit_type <> v_member.org_unit_type then
    raise exception using errcode = '42501', message = 'attendance_parish_scope_mismatch';
  end if;

  if v_session.status <> 'open' or v_now < v_session.window_opens_at or v_now > v_session.window_closes_at then
    raise exception using errcode = '40001', message = 'attendance_window_not_open';
  end if;

  v_digest := extensions.digest(convert_to(v_token, 'UTF8'), 'sha256');
  select * into v_qr
  from attendance_private.attendance_qr_tokens
  where token_digest = v_digest
  for share;

  if not found or v_qr.session_id <> v_session.id or v_qr.org_unit_id <> v_session.org_unit_id then
    raise exception using errcode = '42501', message = 'attendance_qr_token_invalid';
  end if;

  if v_qr.revoked_at is not null or v_now < v_qr.issued_at or v_now > v_qr.expires_at then
    raise exception using errcode = '40001', message = 'attendance_qr_token_expired_or_revoked';
  end if;

  perform pg_advisory_xact_lock(hashtext('att:' || v_session.id::text || ':' || v_member.id::text));

  if exists (
    select 1 from attendance_private.attendance_records r
    where r.session_id = v_session.id and r.member_id = v_member.id
  ) then
    raise exception using errcode = '23505', message = 'attendance_duplicate_record';
  end if;

  if v_session.location_verification_required then
    insert into attendance_private.attendance_location_attestation_attempts (
      session_id, member_id, actor_auth_user_id
    ) values (
      v_session.id, v_member.id, v_actor
    );

    insert into attendance_private.attendance_security_audit (
      actor_kind, actor_auth_user_id, org_unit_id, target_session_id,
      target_member_id, action_code, outcome
    ) values (
      'authenticated_member', v_actor, v_session.org_unit_id, v_session.id,
      v_member.id, 'attendance.qr.checkin', 'denied'
    );

    return query select
      'location_attestation_unavailable'::text,
      null::uuid,
      v_session.public_reference,
      null::text,
      null::timestamptz;
    return;
  end if;

  v_status := case when v_now <= v_session.late_after_at then 'present' else 'late' end;

  perform set_config('cyon.attendance_correction_previous_status', '', true);
  insert into attendance_private.attendance_records (
    session_id, member_id, org_unit_id, org_unit_type,
    attendance_status, source_kind, qr_token_id,
    recorded_at, recorded_by_auth_user_id, recorded_by_appointment_id
  ) values (
    v_session.id, v_member.id, v_session.org_unit_id, v_session.org_unit_type,
    v_status, 'qr_self_checkin', v_qr.id,
    v_now, v_actor, null
  ) returning * into v_record;

  insert into attendance_private.attendance_security_audit (
    actor_kind, actor_auth_user_id, org_unit_id, target_session_id,
    target_member_id, action_code, outcome
  ) values (
    'authenticated_member', v_actor, v_session.org_unit_id, v_session.id,
    v_member.id, 'attendance.qr.checkin', 'allowed'
  );

  return query select 'location_not_required'::text, v_record.id, v_session.public_reference,
    v_record.attendance_status, v_record.recorded_at;
end;
$$;
alter function public.record_qr_attendance(uuid, text)
  owner to postgres;
revoke all on function public.record_qr_attendance(uuid, text)
  from public, anon, service_role;
grant execute on function public.record_qr_attendance(uuid, text)
  to authenticated;

drop function public.list_my_available_attendance_sessions(integer);

create function public.list_my_available_attendance_sessions(p_limit integer default 20)
returns table (
  session_reference uuid,
  meeting_title text,
  meeting_category text,
  scheduled_starts_at timestamptz,
  window_opens_at timestamptz,
  late_after_at timestamptz,
  window_closes_at timestamptz,
  check_in_available boolean,
  location_verification_required boolean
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
    s.window_opens_at <= v_now,
    s.location_verification_required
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
