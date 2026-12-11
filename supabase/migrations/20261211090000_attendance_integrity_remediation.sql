-- Sprint 4 attendance integrity remediation.
-- Forward migration: preserve historical attendance semantics and expose exact
-- session metadata without relying on a bounded session-list fallback.

drop function public.record_manual_attendance(uuid,uuid,text,text,text,text);

create function public.record_manual_attendance(
  p_session_reference uuid,
  p_target_member_id uuid,
  p_attendance_status text,
  p_source_kind text,
  p_reason text,
  p_evidence_reference text default null
)
returns table (
  record_id uuid,
  session_reference uuid,
  member_id uuid,
  attendance_status text,
  source_kind text,
  recorded_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_appointment_id uuid;
  v_session attendance_private.attendance_sessions%rowtype;
  v_member public.members%rowtype;
  v_reason text := nullif(btrim(p_reason), '');
  v_evidence text := nullif(btrim(p_evidence_reference), '');
  v_record attendance_private.attendance_records%rowtype;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'attendance_manual_mark_denied';
  end if;

  if p_session_reference is null or p_target_member_id is null
     or p_attendance_status not in ('present', 'late', 'excused')
     or p_source_kind not in ('manual_executive', 'paper_reconciliation')
     or (v_reason is not null and length(v_reason) > 1000)
     or (v_evidence is not null and length(v_evidence) > 500)
     or (p_attendance_status = 'excused' and v_reason is null)
     or (p_source_kind = 'paper_reconciliation' and (v_reason is null or v_evidence is null)) then
    raise exception using errcode = '22023', message = 'attendance_manual_mark_input_invalid';
  end if;

  select * into v_session
  from attendance_private.attendance_sessions
  where public_reference = p_session_reference
  for share;

  if not found then
    raise exception using errcode = '42501', message = 'attendance_manual_mark_denied';
  end if;

  v_appointment_id := attendance_private.lock_actor_permission_appointment(
    'attendance.record.manual_mark', v_session.org_unit_id
  );
  if v_appointment_id is null then
    raise exception using errcode = '42501', message = 'attendance_manual_mark_denied';
  end if;

  if p_source_kind = 'manual_executive' and v_session.status <> 'open' then
    raise exception using errcode = '40001', message = 'attendance_session_not_open_for_manual';
  end if;
  if p_source_kind = 'paper_reconciliation' and v_session.status not in ('open', 'closed') then
    raise exception using errcode = '40001', message = 'attendance_session_not_reconcilable';
  end if;

  select * into v_member
  from public.members
  where id = p_target_member_id
  for share;

  if not found or v_member.org_unit_id <> v_session.org_unit_id
     or v_member.org_unit_type <> 'parish' then
    raise exception using errcode = '42501', message = 'attendance_target_member_ineligible';
  end if;

  if p_source_kind = 'paper_reconciliation' and v_session.status = 'closed' then
    if not exists (
      select 1 from attendance_private.attendance_session_roster_snapshots snap
      where snap.session_id = v_session.id and snap.member_id = v_member.id
    ) then
      raise exception using errcode = '42501', message = 'attendance_target_member_ineligible';
    end if;
  elsif v_member.membership_status <> 'active'
     or v_member.created_at > (case
       when v_now > v_session.window_closes_at then v_session.window_closes_at
       else v_now
     end) then
    raise exception using errcode = '42501', message = 'attendance_target_member_ineligible';
  end if;

  perform pg_advisory_xact_lock(hashtext('att:' || v_session.id::text || ':' || v_member.id::text));

  if exists (
    select 1 from attendance_private.attendance_records r
    where r.session_id = v_session.id and r.member_id = v_member.id
  ) then
    raise exception using errcode = '23505', message = 'attendance_record_exists_use_correction';
  end if;

  if v_session.status = 'closed' or v_now > v_session.window_closes_at then
    perform set_config('cyon.attendance_correction_previous_status', 'absent', true);
  else
    perform set_config('cyon.attendance_correction_previous_status', '', true);
  end if;

  insert into attendance_private.attendance_records (
    session_id, member_id, org_unit_id, org_unit_type,
    attendance_status, source_kind, qr_token_id,
    recorded_at, recorded_by_auth_user_id, recorded_by_appointment_id,
    reason, evidence_reference
  ) values (
    v_session.id, v_member.id, v_session.org_unit_id, v_session.org_unit_type,
    p_attendance_status, p_source_kind, null,
    v_now, v_actor, v_appointment_id,
    v_reason, v_evidence
  ) returning * into v_record;

  insert into attendance_private.attendance_security_audit (
    actor_kind, actor_auth_user_id, actor_appointment_id, org_unit_id,
    target_session_id, target_member_id, action_code, outcome
  ) values (
    'authenticated_executive', v_actor, v_appointment_id, v_session.org_unit_id,
    v_session.id, v_member.id,
    case when p_source_kind = 'paper_reconciliation'
      then 'attendance.record.reconcile'
      else 'attendance.record.manual_mark' end,
    'allowed'
  );

  return query select
    v_record.id, v_session.public_reference, v_record.member_id,
    v_record.attendance_status, v_record.source_kind, v_record.recorded_at;
end;
$$;
alter function public.record_manual_attendance(uuid,uuid,text,text,text,text) owner to postgres;
revoke all on function public.record_manual_attendance(uuid,uuid,text,text,text,text) from public, anon, service_role;
grant execute on function public.record_manual_attendance(uuid,uuid,text,text,text,text) to authenticated;

drop function public.correct_attendance_record(uuid,uuid,text,text,text);

create function public.correct_attendance_record(
  p_session_reference uuid,
  p_target_member_id uuid,
  p_new_status text,
  p_reason text,
  p_evidence_reference text default null
)
returns table (
  record_id uuid,
  session_reference uuid,
  member_id uuid,
  previous_status text,
  resulting_status text,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_appointment_id uuid;
  v_session attendance_private.attendance_sessions%rowtype;
  v_member public.members%rowtype;
  v_existing attendance_private.attendance_records%rowtype;
  v_reason text := nullif(btrim(p_reason), '');
  v_evidence text := nullif(btrim(p_evidence_reference), '');
  v_prev text;
  v_record attendance_private.attendance_records%rowtype;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'attendance_correction_denied';
  end if;

  if p_session_reference is null or p_target_member_id is null
     or p_new_status not in ('present', 'late', 'excused', 'absent')
     or v_reason is null or length(v_reason) > 1000
     or (v_evidence is not null and length(v_evidence) > 500) then
    raise exception using errcode = '22023', message = 'attendance_correction_input_invalid';
  end if;

  select * into v_session
  from attendance_private.attendance_sessions
  where public_reference = p_session_reference
  for share;

  if not found then
    raise exception using errcode = '42501', message = 'attendance_correction_denied';
  end if;

  v_appointment_id := attendance_private.lock_actor_permission_appointment(
    'attendance.record.correct', v_session.org_unit_id
  );
  if v_appointment_id is null then
    raise exception using errcode = '42501', message = 'attendance_correction_denied';
  end if;

  if v_session.status not in ('open', 'closed') then
    raise exception using errcode = '40001', message = 'attendance_session_not_correctable';
  end if;

  select * into v_member
  from public.members
  where id = p_target_member_id
  for share;

  if not found or v_member.org_unit_id <> v_session.org_unit_id or v_member.org_unit_type <> 'parish' then
    raise exception using errcode = '42501', message = 'attendance_target_member_scope_mismatch';
  end if;

  perform pg_advisory_xact_lock(hashtext('att:' || v_session.id::text || ':' || v_member.id::text));

  select * into v_existing
  from attendance_private.attendance_records r
  where r.session_id = v_session.id and r.member_id = v_member.id
  for update;

  if found then
    v_prev := v_existing.attendance_status;
    if v_prev = p_new_status then
      raise exception using errcode = '22023', message = 'attendance_correction_same_status';
    end if;

    update attendance_private.attendance_records
    set attendance_status = p_new_status,
        source_kind = 'administrative_correction',
        qr_token_id = null,
        recorded_by_auth_user_id = v_actor,
        recorded_by_appointment_id = v_appointment_id,
        reason = v_reason,
        evidence_reference = v_evidence
    where id = v_existing.id
    returning * into v_record;
  else
    if not (v_session.status = 'closed' or v_now > v_session.window_closes_at) then
      raise exception using errcode = '40001', message = 'attendance_no_existing_record_before_window_close';
    end if;
    if p_new_status = 'absent' then
      raise exception using errcode = '22023', message = 'attendance_correction_same_status';
    end if;

    if v_session.status = 'closed' then
      if not exists (
        select 1 from attendance_private.attendance_session_roster_snapshots snap
        where snap.session_id = v_session.id and snap.member_id = v_member.id
      ) then
        raise exception using errcode = '42501', message = 'attendance_target_member_ineligible';
      end if;
    elsif v_member.membership_status <> 'active'
       or v_member.created_at > v_session.window_closes_at then
      raise exception using errcode = '42501', message = 'attendance_target_member_ineligible';
    end if;

    v_prev := 'absent';
    perform set_config('cyon.attendance_correction_previous_status', 'absent', true);
    insert into attendance_private.attendance_records (
      session_id, member_id, org_unit_id, org_unit_type,
      attendance_status, source_kind, qr_token_id,
      recorded_at, recorded_by_auth_user_id, recorded_by_appointment_id,
      reason, evidence_reference
    ) values (
      v_session.id, v_member.id, v_session.org_unit_id, v_session.org_unit_type,
      p_new_status, 'administrative_correction', null,
      v_now, v_actor, v_appointment_id,
      v_reason, v_evidence
    ) returning * into v_record;
  end if;

  insert into attendance_private.attendance_security_audit (
    actor_kind, actor_auth_user_id, actor_appointment_id, org_unit_id,
    target_session_id, target_member_id, action_code, outcome
  ) values (
    'authenticated_executive', v_actor, v_appointment_id, v_session.org_unit_id,
    v_session.id, v_member.id, 'attendance.record.correct', 'allowed'
  );

  return query select
    v_record.id, v_session.public_reference, v_record.member_id,
    v_prev, v_record.attendance_status, v_record.updated_at;
end;
$$;
alter function public.correct_attendance_record(uuid,uuid,text,text,text) owner to postgres;
revoke all on function public.correct_attendance_record(uuid,uuid,text,text,text) from public, anon, service_role;
grant execute on function public.correct_attendance_record(uuid,uuid,text,text,text) to authenticated;

create function public.get_attendance_session_header(
  p_session_reference uuid,
  p_parish_id uuid default '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
)
returns table (
  session_reference uuid,
  meeting_title text,
  meeting_category text,
  meeting_reference text,
  session_status text,
  window_opens_at timestamptz,
  late_after_at timestamptz,
  window_closes_at timestamptz,
  closed_at timestamptz,
  paper_fallback_enabled boolean,
  paper_fallback_note text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_session attendance_private.attendance_sessions%rowtype;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated'
     or p_session_reference is null or p_parish_id is null then
    raise exception using errcode = '42501', message = 'attendance_report_denied';
  end if;

  select * into v_session
  from attendance_private.attendance_sessions
  where public_reference = p_session_reference
    and org_unit_id = p_parish_id
    and org_unit_type = 'parish';

  if not found or not authorization_private.has_executive_permission(
    'attendance.report.read', p_parish_id
  ) then
    raise exception using errcode = '42501', message = 'attendance_report_denied';
  end if;

  return query select
    v_session.public_reference,
    v_session.meeting_title,
    v_session.meeting_category,
    v_session.meeting_reference,
    v_session.status,
    v_session.window_opens_at,
    v_session.late_after_at,
    v_session.window_closes_at,
    v_session.closed_at,
    v_session.paper_fallback_enabled,
    v_session.paper_fallback_note;
end;
$$;
alter function public.get_attendance_session_header(uuid,uuid) owner to postgres;
revoke all on function public.get_attendance_session_header(uuid,uuid) from public, anon, service_role;
grant execute on function public.get_attendance_session_header(uuid,uuid) to authenticated;
