-- Sprint 4: Attendance sessions, session-specific QR attendance, administrative manual
-- marking, paper reconciliation, audited corrections, derived post-close absence, and reporting.
-- Scope: attendance_private schema + explicit executive permission catalog/ceilings + caller-JWT RPCs.
-- No physical deletes; direct table access revoked from anon/authenticated/service_role.

create schema if not exists attendance_private;
revoke all on schema attendance_private from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. Executive permission definitions & role ceilings (no automatic grants)
-- ---------------------------------------------------------------------------
insert into authorization_private.executive_permission_definitions (code, description) values
  ('attendance.session.create', 'Create attendance sessions and transition parish attendance windows.'),
  ('attendance.session.read', 'View parish attendance sessions and window state.'),
  ('attendance.qr.manage', 'Issue, rotate, and revoke session-specific attendance QR tokens.'),
  ('attendance.record.manual_mark', 'Record initial manual or paper-reconciliation attendance for parish members.'),
  ('attendance.record.correct', 'Correct existing or post-close derived attendance states with mandatory reason.'),
  ('attendance.report.read', 'View parish attendance reports and derived post-close attendance summaries.')
on conflict (code) do nothing;

-- Technical Director ceiling remains untouched per Stage 3.4A / 20261201100000 boundary.
insert into authorization_private.executive_position_permission_ceiling (position_code, permission_code) values
  ('president', 'attendance.session.create'),
  ('president', 'attendance.session.read'),
  ('president', 'attendance.qr.manage'),
  ('president', 'attendance.record.manual_mark'),
  ('president', 'attendance.record.correct'),
  ('president', 'attendance.report.read'),
  ('secretary', 'attendance.session.create'),
  ('secretary', 'attendance.session.read'),
  ('secretary', 'attendance.qr.manage'),
  ('secretary', 'attendance.record.manual_mark'),
  ('secretary', 'attendance.record.correct'),
  ('secretary', 'attendance.report.read'),
  ('provost', 'attendance.session.create'),
  ('provost', 'attendance.session.read'),
  ('provost', 'attendance.qr.manage'),
  ('provost', 'attendance.record.manual_mark'),
  ('provost', 'attendance.record.correct'),
  ('provost', 'attendance.report.read'),
  ('parish_priest', 'attendance.session.read'),
  ('parish_priest', 'attendance.report.read'),
  ('youth_chaplain', 'attendance.session.read'),
  ('youth_chaplain', 'attendance.report.read')
on conflict (position_code, permission_code) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Private attendance tables
-- ---------------------------------------------------------------------------
create table attendance_private.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  public_reference uuid not null unique default gen_random_uuid(),
  org_unit_id uuid not null,
  org_unit_type text not null default 'parish' check (org_unit_type = 'parish'),
  meeting_title text not null check (length(btrim(meeting_title)) between 1 and 200),
  meeting_category text not null check (
    meeting_category in (
      'monthly_general_meeting',
      'executive_meeting',
      'faith_formation',
      'special_meeting',
      'other_meeting'
    )
  ),
  meeting_reference text check (
    meeting_reference is null or length(btrim(meeting_reference)) between 1 and 200
  ),
  scheduled_starts_at timestamptz not null,
  scheduled_ends_at timestamptz not null,
  status text not null default 'draft' check (status in ('draft', 'open', 'closed', 'cancelled')),
  window_opens_at timestamptz not null,
  late_after_at timestamptz not null,
  window_closes_at timestamptz not null,
  opened_at timestamptz,
  opened_by_auth_user_id uuid references auth.users(id) on delete restrict,
  closed_at timestamptz,
  closed_by_auth_user_id uuid references auth.users(id) on delete restrict,
  cancelled_at timestamptz,
  cancelled_by_auth_user_id uuid references auth.users(id) on delete restrict,
  cancellation_reason text check (
    cancellation_reason is null or length(btrim(cancellation_reason)) between 1 and 500
  ),
  paper_fallback_enabled boolean not null default false,
  paper_fallback_note text check (
    paper_fallback_note is null or length(btrim(paper_fallback_note)) between 1 and 500
  ),
  created_by_auth_user_id uuid not null references auth.users(id) on delete restrict,
  created_by_appointment_id uuid not null references authorization_private.executive_appointments(id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  foreign key (org_unit_id, org_unit_type)
    references public.org_units(id, unit_type) on delete restrict,
  constraint attendance_sessions_schedule_order check (scheduled_ends_at > scheduled_starts_at),
  constraint attendance_sessions_window_order check (
    window_opens_at <= late_after_at and late_after_at <= window_closes_at
  ),
  constraint attendance_sessions_open_pair check (
    (opened_at is null and opened_by_auth_user_id is null)
    or (opened_at is not null and opened_by_auth_user_id is not null)
  ),
  constraint attendance_sessions_close_pair check (
    (closed_at is null and closed_by_auth_user_id is null)
    or (closed_at is not null and closed_by_auth_user_id is not null)
  ),
  constraint attendance_sessions_cancel_pair check (
    (cancelled_at is null and cancelled_by_auth_user_id is null and cancellation_reason is null)
    or (
      cancelled_at is not null
      and cancelled_by_auth_user_id is not null
      and cancellation_reason is not null
    )
  )
);

create index attendance_sessions_parish_status_idx
  on attendance_private.attendance_sessions (org_unit_id, status, window_opens_at desc);

create table attendance_private.attendance_session_history (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references attendance_private.attendance_sessions(id) on delete restrict,
  org_unit_id uuid not null references public.org_units(id) on delete restrict,
  previous_status text check (previous_status in ('draft', 'open', 'closed', 'cancelled')),
  resulting_status text not null check (resulting_status in ('draft', 'open', 'closed', 'cancelled')),
  action text not null check (
    action in ('session_created', 'session_opened', 'session_closed', 'session_cancelled')
  ),
  actor_auth_user_id uuid not null references auth.users(id) on delete restrict,
  actor_appointment_id uuid not null references authorization_private.executive_appointments(id) on delete restrict,
  reason text,
  occurred_at timestamptz not null default clock_timestamp()
);

create index attendance_session_history_session_idx
  on attendance_private.attendance_session_history (session_id, occurred_at asc);

create table attendance_private.attendance_qr_tokens (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references attendance_private.attendance_sessions(id) on delete restrict,
  org_unit_id uuid not null,
  org_unit_type text not null default 'parish' check (org_unit_type = 'parish'),
  token_sequence integer not null check (token_sequence >= 1),
  token_digest bytea not null unique,
  issued_by_auth_user_id uuid not null references auth.users(id) on delete restrict,
  issued_by_appointment_id uuid not null references authorization_private.executive_appointments(id) on delete restrict,
  issued_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by_auth_user_id uuid references auth.users(id) on delete restrict,
  revocation_reason text check (
    revocation_reason is null or length(btrim(revocation_reason)) between 1 and 200
  ),
  foreign key (org_unit_id, org_unit_type)
    references public.org_units(id, unit_type) on delete restrict,
  constraint attendance_qr_tokens_seq_key unique (session_id, token_sequence),
  constraint attendance_qr_tokens_expiry_ck check (expires_at > issued_at),
  constraint attendance_qr_tokens_revoke_pair check (
    (revoked_at is null and revoked_by_auth_user_id is null and revocation_reason is null)
    or (
      revoked_at is not null
      and revoked_by_auth_user_id is not null
      and revocation_reason is not null
      and revoked_at >= issued_at
    )
  )
);

create index attendance_qr_tokens_session_active_idx
  on attendance_private.attendance_qr_tokens (session_id, revoked_at, expires_at);

create table attendance_private.attendance_session_roster_snapshots (
  session_id uuid not null references attendance_private.attendance_sessions(id) on delete restrict,
  member_id uuid not null references public.members(id) on delete restrict,
  org_unit_id uuid not null references public.org_units(id) on delete restrict,
  snapshotted_at timestamptz not null default clock_timestamp(),
  primary key (session_id, member_id)
);

create index attendance_session_roster_snapshots_member_idx
  on attendance_private.attendance_session_roster_snapshots (member_id, session_id);

create table attendance_private.attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references attendance_private.attendance_sessions(id) on delete restrict,
  member_id uuid not null references public.members(id) on delete restrict,
  org_unit_id uuid not null,
  org_unit_type text not null default 'parish' check (org_unit_type = 'parish'),
  attendance_status text not null check (
    attendance_status in ('present', 'late', 'excused', 'absent')
  ),
  source_kind text not null check (
    source_kind in (
      'qr_self_checkin',
      'manual_executive',
      'paper_reconciliation',
      'administrative_correction'
    )
  ),
  qr_token_id uuid references attendance_private.attendance_qr_tokens(id) on delete restrict,
  recorded_at timestamptz not null default clock_timestamp(),
  recorded_by_auth_user_id uuid not null references auth.users(id) on delete restrict,
  recorded_by_appointment_id uuid references authorization_private.executive_appointments(id) on delete restrict,
  reason text check (reason is null or length(btrim(reason)) between 1 and 1000),
  evidence_reference text check (
    evidence_reference is null or length(btrim(evidence_reference)) between 1 and 500
  ),
  updated_at timestamptz not null default clock_timestamp(),
  foreign key (org_unit_id, org_unit_type)
    references public.org_units(id, unit_type) on delete restrict,
  constraint attendance_records_one_per_member_session unique (session_id, member_id),
  constraint attendance_records_source_shape_ck check (
    (
      source_kind = 'qr_self_checkin'
      and qr_token_id is not null
      and recorded_by_appointment_id is null
      and attendance_status in ('present', 'late')
    )
    or (
      source_kind in ('manual_executive', 'paper_reconciliation')
      and qr_token_id is null
      and recorded_by_appointment_id is not null
      and attendance_status in ('present', 'late', 'excused')
      and (attendance_status <> 'excused' or reason is not null)
      and (
        source_kind <> 'paper_reconciliation'
        or (reason is not null and evidence_reference is not null)
      )
    )
    or (
      source_kind = 'administrative_correction'
      and qr_token_id is null
      and recorded_by_appointment_id is not null
      and reason is not null
    )
  )
);

create index attendance_records_member_idx
  on attendance_private.attendance_records (member_id, recorded_at desc);

create table attendance_private.attendance_record_history (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references attendance_private.attendance_records(id) on delete restrict,
  session_id uuid not null references attendance_private.attendance_sessions(id) on delete restrict,
  member_id uuid not null references public.members(id) on delete restrict,
  org_unit_id uuid not null references public.org_units(id) on delete restrict,
  previous_status text check (previous_status in ('present', 'late', 'excused', 'absent')),
  resulting_status text not null check (resulting_status in ('present', 'late', 'excused', 'absent')),
  source_kind text not null check (
    source_kind in (
      'qr_self_checkin',
      'manual_executive',
      'paper_reconciliation',
      'administrative_correction'
    )
  ),
  actor_auth_user_id uuid not null references auth.users(id) on delete restrict,
  actor_appointment_id uuid references authorization_private.executive_appointments(id) on delete restrict,
  reason text,
  evidence_reference text,
  occurred_at timestamptz not null default clock_timestamp()
);

create index attendance_record_history_record_idx
  on attendance_private.attendance_record_history (record_id, occurred_at asc);

create table attendance_private.attendance_security_audit (
  id uuid primary key default gen_random_uuid(),
  actor_kind text not null check (
    actor_kind in ('authenticated_executive', 'authenticated_member', 'authenticated_caller')
  ),
  actor_auth_user_id uuid references auth.users(id) on delete restrict,
  actor_appointment_id uuid references authorization_private.executive_appointments(id) on delete restrict,
  org_unit_id uuid references public.org_units(id) on delete restrict,
  target_session_id uuid references attendance_private.attendance_sessions(id) on delete restrict,
  target_member_id uuid references public.members(id) on delete restrict,
  action_code text not null check (
    action_code in (
      'attendance.session.create',
      'attendance.session.open',
      'attendance.session.close',
      'attendance.session.cancel',
      'attendance.qr.issue',
      'attendance.qr.revoke',
      'attendance.qr.checkin',
      'attendance.record.manual_mark',
      'attendance.record.reconcile',
      'attendance.record.correct'
    )
  ),
  outcome text not null check (outcome in ('allowed', 'denied', 'failed')),
  failure_category text check (
    failure_category is null
    or (
      outcome <> 'allowed'
      and failure_category in (
        'unauthenticated',
        'unauthorized',
        'member_ineligible',
        'scope_mismatch',
        'invalid_input',
        'session_unavailable',
        'qr_invalid_or_expired',
        'duplicate_or_conflict',
        'unavailable'
      )
    )
  ),
  occurred_at timestamptz not null default clock_timestamp()
);

-- ---------------------------------------------------------------------------
-- 3. Immutability, append-only history, and state-transition triggers
-- ---------------------------------------------------------------------------
create function attendance_private.reject_attendance_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'attendance history and security audit are append-only'
    using errcode = 'restrict_violation';
end;
$$;

create function attendance_private.guard_attendance_session_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.id is distinct from new.id
     or old.public_reference is distinct from new.public_reference
     or old.org_unit_id is distinct from new.org_unit_id
     or old.org_unit_type is distinct from new.org_unit_type
     or old.created_by_auth_user_id is distinct from new.created_by_auth_user_id
     or old.created_by_appointment_id is distinct from new.created_by_appointment_id
     or old.created_at is distinct from new.created_at then
    raise exception 'attendance session identity fields are immutable'
      using errcode = 'restrict_violation';
  end if;

  if old.status is distinct from new.status then
    if not (
      (old.status = 'draft' and new.status in ('open', 'cancelled'))
      or (old.status = 'open' and new.status in ('closed', 'cancelled'))
    ) then
      raise exception 'invalid attendance session status transition: % -> %', old.status, new.status
        using errcode = '40001';
    end if;
  end if;

  new.updated_at := clock_timestamp();
  return new;
end;
$$;

create function attendance_private.guard_attendance_qr_token_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.id is distinct from new.id
     or old.session_id is distinct from new.session_id
     or old.org_unit_id is distinct from new.org_unit_id
     or old.org_unit_type is distinct from new.org_unit_type
     or old.token_sequence is distinct from new.token_sequence
     or old.token_digest is distinct from new.token_digest
     or old.issued_by_auth_user_id is distinct from new.issued_by_auth_user_id
     or old.issued_by_appointment_id is distinct from new.issued_by_appointment_id
     or old.issued_at is distinct from new.issued_at
     or old.expires_at is distinct from new.expires_at
     or old.revoked_at is not null
     or new.revoked_at is null then
    raise exception 'attendance QR token may only be revoked once'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

create function attendance_private.guard_attendance_record_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.id is distinct from new.id
     or old.session_id is distinct from new.session_id
     or old.member_id is distinct from new.member_id
     or old.org_unit_id is distinct from new.org_unit_id
     or old.org_unit_type is distinct from new.org_unit_type then
    raise exception 'attendance record ownership fields are immutable'
      using errcode = 'restrict_violation';
  end if;
  if new.source_kind <> 'administrative_correction'
     or old.attendance_status = new.attendance_status then
    raise exception 'attendance updates require administrative_correction changing status'
      using errcode = 'restrict_violation';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

create function attendance_private.record_attendance_change_history()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_prev text;
begin
  if tg_op = 'INSERT' then
    v_prev := nullif(current_setting('cyon.attendance_correction_previous_status', true), '');
  else
    v_prev := old.attendance_status;
  end if;

  insert into attendance_private.attendance_record_history (
    record_id, session_id, member_id, org_unit_id,
    previous_status, resulting_status, source_kind,
    actor_auth_user_id, actor_appointment_id, reason, evidence_reference
  ) values (
    new.id, new.session_id, new.member_id, new.org_unit_id,
    v_prev, new.attendance_status, new.source_kind,
    new.recorded_by_auth_user_id, new.recorded_by_appointment_id, new.reason, new.evidence_reference
  );
  return new;
end;
$$;

create trigger attendance_sessions_update_guard
  before update on attendance_private.attendance_sessions
  for each row execute function attendance_private.guard_attendance_session_update();

create trigger attendance_qr_tokens_update_guard
  before update on attendance_private.attendance_qr_tokens
  for each row execute function attendance_private.guard_attendance_qr_token_update();

create trigger attendance_records_update_guard
  before update on attendance_private.attendance_records
  for each row execute function attendance_private.guard_attendance_record_update();

create trigger attendance_records_history_after
  after insert or update on attendance_private.attendance_records
  for each row execute function attendance_private.record_attendance_change_history();

create trigger attendance_session_history_append_only
  before update or delete on attendance_private.attendance_session_history
  for each row execute function attendance_private.reject_attendance_mutation();
create trigger attendance_record_history_append_only
  before update or delete on attendance_private.attendance_record_history
  for each row execute function attendance_private.reject_attendance_mutation();
create trigger attendance_security_audit_append_only
  before update or delete on attendance_private.attendance_security_audit
  for each row execute function attendance_private.reject_attendance_mutation();

create trigger attendance_sessions_prevent_delete
  before delete on attendance_private.attendance_sessions
  for each row execute function public.prevent_delete();
create trigger attendance_qr_tokens_prevent_delete
  before delete on attendance_private.attendance_qr_tokens
  for each row execute function public.prevent_delete();
create trigger attendance_records_prevent_delete
  before delete on attendance_private.attendance_records
  for each row execute function public.prevent_delete();
create trigger attendance_roster_snapshots_prevent_delete
  before update or delete on attendance_private.attendance_session_roster_snapshots
  for each row execute function attendance_private.reject_attendance_mutation();

revoke all on function
  attendance_private.reject_attendance_mutation(),
  attendance_private.guard_attendance_session_update(),
  attendance_private.guard_attendance_qr_token_update(),
  attendance_private.guard_attendance_record_update(),
  attendance_private.record_attendance_change_history()
from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. RLS & default deny across all attendance_private tables
-- ---------------------------------------------------------------------------
alter table attendance_private.attendance_sessions enable row level security;
alter table attendance_private.attendance_session_history enable row level security;
alter table attendance_private.attendance_qr_tokens enable row level security;
alter table attendance_private.attendance_session_roster_snapshots enable row level security;
alter table attendance_private.attendance_records enable row level security;
alter table attendance_private.attendance_record_history enable row level security;
alter table attendance_private.attendance_security_audit enable row level security;

revoke all on
  attendance_private.attendance_sessions,
  attendance_private.attendance_session_history,
  attendance_private.attendance_qr_tokens,
  attendance_private.attendance_session_roster_snapshots,
  attendance_private.attendance_records,
  attendance_private.attendance_record_history,
  attendance_private.attendance_security_audit
from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Private authorization/resolution helpers
-- ---------------------------------------------------------------------------
create function attendance_private.lock_actor_permission_appointment(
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
  v_appointment_id uuid;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then
    return null;
  end if;

  if not authorization_private.lock_executive_permission(p_permission, p_scope_id) then
    return null;
  end if;

  select ap.id into v_appointment_id
  from public.user_accounts ua
  join authorization_private.executive_appointments ap
    on ap.account_id = ua.id and ap.org_unit_id = p_scope_id and ap.revoked_at is null
  join authorization_private.executive_position_permission_ceiling ceiling
    on ceiling.position_code = ap.position_code and ceiling.permission_code = p_permission
  join authorization_private.executive_permission_grants g
    on g.appointment_id = ap.id and g.permission_code = p_permission
    and g.revoked_at is null and (g.expires_at is null or g.expires_at > clock_timestamp())
  where ua.auth_user_id = v_actor
    and ua.account_status = 'active'
    and ap.org_unit_type = 'parish'
    and (
      (ua.account_type = 'member' and ua.member_id is not null and exists (
        select 1 from public.members m where m.id = ua.member_id and m.membership_status = 'active'
      ))
      or (ua.account_type = 'non_member_executive' and ua.member_id is null)
    )
  order by ap.assigned_at desc
  limit 1;

  return v_appointment_id;
end;
$$;

alter function attendance_private.lock_actor_permission_appointment(text, uuid) owner to postgres;
revoke all on function attendance_private.lock_actor_permission_appointment(text, uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Public caller-authenticated RPCs
-- ---------------------------------------------------------------------------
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
  p_parish_id uuid default '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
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
     or p_window_opens_at > p_late_after_at or p_late_after_at > p_window_closes_at then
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
    created_by_auth_user_id, created_by_appointment_id
  ) values (
    p_parish_id, 'parish', v_title, p_meeting_category, v_ref,
    p_scheduled_starts_at, p_scheduled_ends_at, 'draft',
    p_window_opens_at, p_late_after_at, p_window_closes_at,
    coalesce(p_paper_fallback_enabled, false), v_note,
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
alter function public.create_attendance_session(text,text,text,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,boolean,text,uuid) owner to postgres;
revoke all on function public.create_attendance_session(text,text,text,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,boolean,text,uuid) from public, anon, service_role;
grant execute on function public.create_attendance_session(text,text,text,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,boolean,text,uuid) to authenticated;

create function public.transition_attendance_session_status(
  p_session_reference uuid,
  p_target_status text,
  p_reason text default null,
  p_paper_fallback_enabled boolean default null,
  p_paper_fallback_note text default null
)
returns table (
  session_reference uuid,
  previous_status text,
  resulting_status text,
  closed_at timestamptz,
  cancelled_at timestamptz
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
  v_reason text := nullif(btrim(p_reason), '');
  v_note text := nullif(btrim(p_paper_fallback_note), '');
  v_prev_status text;
  v_action_hist text;
  v_action_audit text;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'attendance_session_transition_denied';
  end if;
  if p_session_reference is null or p_target_status not in ('open', 'closed', 'cancelled') then
    raise exception using errcode = '22023', message = 'attendance_session_input_invalid';
  end if;

  select * into v_session
  from attendance_private.attendance_sessions
  where public_reference = p_session_reference
  for update;

  if not found then
    raise exception using errcode = '42501', message = 'attendance_session_transition_denied';
  end if;

  v_appointment_id := attendance_private.lock_actor_permission_appointment(
    'attendance.session.create', v_session.org_unit_id
  );
  if v_appointment_id is null then
    raise exception using errcode = '42501', message = 'attendance_session_transition_denied';
  end if;

  v_prev_status := v_session.status;
  if not (
    (v_prev_status = 'draft' and p_target_status in ('open', 'cancelled'))
    or (v_prev_status = 'open' and p_target_status in ('closed', 'cancelled'))
  ) then
    raise exception using errcode = '40001', message = 'attendance_session_transition_invalid';
  end if;

  if p_target_status = 'open' and v_now > v_session.window_closes_at then
    raise exception using errcode = '40001', message = 'attendance_session_window_elapsed';
  end if;

  if p_target_status = 'cancelled' and (v_reason is null or length(v_reason) > 500) then
    raise exception using errcode = '22023', message = 'attendance_session_cancellation_reason_required';
  end if;

  if p_target_status = 'open' then
    v_action_hist := 'session_opened';
    v_action_audit := 'attendance.session.open';
    update attendance_private.attendance_sessions
    set status = 'open',
        opened_at = v_now,
        opened_by_auth_user_id = v_actor,
        paper_fallback_enabled = coalesce(p_paper_fallback_enabled, paper_fallback_enabled),
        paper_fallback_note = coalesce(v_note, paper_fallback_note)
    where id = v_session.id
    returning * into v_session;
  elsif p_target_status = 'closed' then
    v_action_hist := 'session_closed';
    v_action_audit := 'attendance.session.close';
    update attendance_private.attendance_sessions
    set status = 'closed',
        closed_at = v_now,
        closed_by_auth_user_id = v_actor,
        paper_fallback_enabled = coalesce(p_paper_fallback_enabled, paper_fallback_enabled),
        paper_fallback_note = coalesce(v_note, paper_fallback_note)
    where id = v_session.id
    returning * into v_session;

    update attendance_private.attendance_qr_tokens
    set revoked_at = v_now,
        revoked_by_auth_user_id = v_actor,
        revocation_reason = 'session_closed'
    where session_id = v_session.id and revoked_at is null;

    -- Snapshot active parish members at closure so future new members are never falsely derived absent.
    insert into attendance_private.attendance_session_roster_snapshots (
      session_id, member_id, org_unit_id, snapshotted_at
    )
    select v_session.id, m.id, m.org_unit_id, v_now
    from public.members m
    where m.org_unit_id = v_session.org_unit_id
      and m.org_unit_type = 'parish'
      and m.membership_status = 'active'
    on conflict (session_id, member_id) do nothing;
  else
    v_action_hist := 'session_cancelled';
    v_action_audit := 'attendance.session.cancel';
    update attendance_private.attendance_sessions
    set status = 'cancelled',
        cancelled_at = v_now,
        cancelled_by_auth_user_id = v_actor,
        cancellation_reason = v_reason
    where id = v_session.id
    returning * into v_session;

    update attendance_private.attendance_qr_tokens
    set revoked_at = v_now,
        revoked_by_auth_user_id = v_actor,
        revocation_reason = 'session_cancelled'
    where session_id = v_session.id and revoked_at is null;
  end if;

  insert into attendance_private.attendance_session_history (
    session_id, org_unit_id, previous_status, resulting_status, action,
    actor_auth_user_id, actor_appointment_id, reason
  ) values (
    v_session.id, v_session.org_unit_id, v_prev_status, v_session.status, v_action_hist,
    v_actor, v_appointment_id, coalesce(v_reason, v_note)
  );

  insert into attendance_private.attendance_security_audit (
    actor_kind, actor_auth_user_id, actor_appointment_id, org_unit_id,
    target_session_id, action_code, outcome
  ) values (
    'authenticated_executive', v_actor, v_appointment_id, v_session.org_unit_id,
    v_session.id, v_action_audit, 'allowed'
  );

  return query select v_session.public_reference, v_prev_status, v_session.status, v_session.closed_at, v_session.cancelled_at;
end;
$$;
alter function public.transition_attendance_session_status(uuid,text,text,boolean,text) owner to postgres;
revoke all on function public.transition_attendance_session_status(uuid,text,text,boolean,text) from public, anon, service_role;
grant execute on function public.transition_attendance_session_status(uuid,text,text,boolean,text) to authenticated;

create function public.issue_attendance_qr_token(
  p_session_reference uuid,
  p_ttl_seconds integer default 900
)
returns table (
  session_reference uuid,
  raw_token text,
  token_sequence integer,
  issued_at timestamptz,
  expires_at timestamptz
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
  v_seq integer;
  v_raw text;
  v_digest bytea;
  v_expires timestamptz;
  v_qr attendance_private.attendance_qr_tokens%rowtype;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'attendance_qr_manage_denied';
  end if;
  if p_session_reference is null or p_ttl_seconds is null or p_ttl_seconds not between 60 and 3600 then
    raise exception using errcode = '22023', message = 'attendance_qr_ttl_invalid';
  end if;

  select * into v_session
  from attendance_private.attendance_sessions
  where public_reference = p_session_reference
  for update;

  if not found then
    raise exception using errcode = '42501', message = 'attendance_qr_manage_denied';
  end if;

  v_appointment_id := attendance_private.lock_actor_permission_appointment(
    'attendance.qr.manage', v_session.org_unit_id
  );
  if v_appointment_id is null then
    raise exception using errcode = '42501', message = 'attendance_qr_manage_denied';
  end if;

  if v_session.status <> 'open' or v_now > v_session.window_closes_at then
    raise exception using errcode = '40001', message = 'attendance_session_not_open_for_qr';
  end if;

  v_expires := least(v_now + make_interval(secs => p_ttl_seconds), v_session.window_closes_at);
  if v_expires <= v_now then
    raise exception using errcode = '40001', message = 'attendance_session_window_elapsed';
  end if;

  -- Rotate previous live tokens for this session so leaked stale tokens cannot persist.
  update attendance_private.attendance_qr_tokens
  set revoked_at = v_now,
      revoked_by_auth_user_id = v_actor,
      revocation_reason = 'rotated'
  where session_id = v_session.id and revoked_at is null;

  select coalesce(max(t.token_sequence), 0) + 1 into v_seq
  from attendance_private.attendance_qr_tokens t
  where t.session_id = v_session.id;

  v_raw := translate(
    replace(replace(encode(extensions.gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'),
    '=',
    ''
  );
  v_digest := extensions.digest(convert_to(v_raw, 'UTF8'), 'sha256');

  insert into attendance_private.attendance_qr_tokens (
    session_id, org_unit_id, org_unit_type, token_sequence, token_digest,
    issued_by_auth_user_id, issued_by_appointment_id, issued_at, expires_at
  ) values (
    v_session.id, v_session.org_unit_id, v_session.org_unit_type, v_seq, v_digest,
    v_actor, v_appointment_id, v_now, v_expires
  ) returning * into v_qr;

  insert into attendance_private.attendance_security_audit (
    actor_kind, actor_auth_user_id, actor_appointment_id, org_unit_id,
    target_session_id, action_code, outcome
  ) values (
    'authenticated_executive', v_actor, v_appointment_id, v_session.org_unit_id,
    v_session.id, 'attendance.qr.issue', 'allowed'
  );

  return query select v_session.public_reference, v_raw, v_qr.token_sequence, v_qr.issued_at, v_qr.expires_at;
end;
$$;
alter function public.issue_attendance_qr_token(uuid,integer) owner to postgres;
revoke all on function public.issue_attendance_qr_token(uuid,integer) from public, anon, service_role;
grant execute on function public.issue_attendance_qr_token(uuid,integer) to authenticated;

create function public.revoke_attendance_qr_tokens(
  p_session_reference uuid,
  p_reason text default 'manual_revocation'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_appointment_id uuid;
  v_session attendance_private.attendance_sessions%rowtype;
  v_reason text := nullif(btrim(p_reason), '');
  v_count integer;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'attendance_qr_manage_denied';
  end if;
  if p_session_reference is null or v_reason is null or length(v_reason) > 200 then
    raise exception using errcode = '22023', message = 'attendance_qr_revoke_input_invalid';
  end if;

  select * into v_session
  from attendance_private.attendance_sessions
  where public_reference = p_session_reference
  for update;

  if not found then
    raise exception using errcode = '42501', message = 'attendance_qr_manage_denied';
  end if;

  v_appointment_id := attendance_private.lock_actor_permission_appointment(
    'attendance.qr.manage', v_session.org_unit_id
  );
  if v_appointment_id is null then
    raise exception using errcode = '42501', message = 'attendance_qr_manage_denied';
  end if;

  update attendance_private.attendance_qr_tokens
  set revoked_at = v_now,
      revoked_by_auth_user_id = v_actor,
      revocation_reason = v_reason
  where session_id = v_session.id and revoked_at is null;
  get diagnostics v_count = row_count;

  insert into attendance_private.attendance_security_audit (
    actor_kind, actor_auth_user_id, actor_appointment_id, org_unit_id,
    target_session_id, action_code, outcome
  ) values (
    'authenticated_executive', v_actor, v_appointment_id, v_session.org_unit_id,
    v_session.id, 'attendance.qr.revoke', 'allowed'
  );

  return v_count;
end;
$$;
alter function public.revoke_attendance_qr_tokens(uuid,text) owner to postgres;
revoke all on function public.revoke_attendance_qr_tokens(uuid,text) from public, anon, service_role;
grant execute on function public.revoke_attendance_qr_tokens(uuid,text) to authenticated;

create function public.record_qr_attendance(
  p_session_reference uuid,
  p_raw_token text
)
returns table (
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

  return query select v_record.id, v_session.public_reference, v_record.attendance_status, v_record.recorded_at;
end;
$$;
alter function public.record_qr_attendance(uuid,text) owner to postgres;
revoke all on function public.record_qr_attendance(uuid,text) from public, anon, service_role;
grant execute on function public.record_qr_attendance(uuid,text) to authenticated;

create function public.record_manual_attendance(
  p_session_reference uuid,
  p_target_member_id uuid,
  p_attendance_status text,
  p_source_kind text default 'manual_executive',
  p_reason text default null,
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
     or v_member.org_unit_type <> 'parish' or v_member.membership_status <> 'active' then
    raise exception using errcode = '42501', message = 'attendance_target_member_ineligible';
  end if;

  perform pg_advisory_xact_lock(hashtext('att:' || v_session.id::text || ':' || v_member.id::text));

  if exists (
    select 1 from attendance_private.attendance_records r
    where r.session_id = v_session.id and r.member_id = v_member.id
  ) then
    raise exception using errcode = '23505', message = 'attendance_record_exists_use_correction';
  end if;

  if v_session.status = 'closed' then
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
    -- Correcting an absent member after window closure requires window closed and active/snapshotted eligibility.
    if not (v_session.status = 'closed' or v_now > v_session.window_closes_at) then
      raise exception using errcode = '40001', message = 'attendance_no_existing_record_before_window_close';
    end if;
    if p_new_status = 'absent' then
      raise exception using errcode = '22023', message = 'attendance_correction_same_status';
    end if;
    if v_member.membership_status <> 'active' and not exists (
      select 1 from attendance_private.attendance_session_roster_snapshots snap
      where snap.session_id = v_session.id and snap.member_id = v_member.id
    ) then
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

create function public.list_my_attendance_history(p_limit integer default 50)
returns table (
  session_reference uuid,
  meeting_title text,
  meeting_category text,
  meeting_reference text,
  scheduled_starts_at timestamptz,
  scheduled_ends_at timestamptz,
  session_status text,
  window_opens_at timestamptz,
  late_after_at timestamptz,
  window_closes_at timestamptz,
  effective_status text,
  is_derived_absent boolean,
  source_kind text,
  recorded_at timestamptz,
  reason text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_account public.user_accounts%rowtype;
  v_member public.members%rowtype;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'attendance_unauthenticated';
  end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception using errcode = '22023', message = 'attendance_history_limit_invalid';
  end if;

  select * into v_account from public.user_accounts where auth_user_id = v_actor;
  if not found or v_account.account_status <> 'active'
     or v_account.account_type <> 'member' or v_account.member_id is null then
    raise exception using errcode = '42501', message = 'attendance_member_account_ineligible';
  end if;

  select * into v_member from public.members where id = v_account.member_id;
  if not found or v_member.membership_status <> 'active' or v_member.org_unit_type <> 'parish' then
    raise exception using errcode = '42501', message = 'attendance_member_status_ineligible';
  end if;

  return query
  select
    s.public_reference,
    s.meeting_title,
    s.meeting_category,
    s.meeting_reference,
    s.scheduled_starts_at,
    s.scheduled_ends_at,
    s.status,
    s.window_opens_at,
    s.late_after_at,
    s.window_closes_at,
    case
      when ar.id is not null then ar.attendance_status
      when s.status = 'closed' or (s.status = 'open' and v_now > s.window_closes_at) then 'absent'
      else 'pending'
    end as effective_status,
    (ar.id is null and (s.status = 'closed' or (s.status = 'open' and v_now > s.window_closes_at))) as is_derived_absent,
    ar.source_kind,
    ar.recorded_at,
    ar.reason
  from attendance_private.attendance_sessions s
  left join attendance_private.attendance_records ar
    on ar.session_id = s.id and ar.member_id = v_member.id
  left join attendance_private.attendance_session_roster_snapshots snap
    on snap.session_id = s.id and snap.member_id = v_member.id
  where s.org_unit_id = v_member.org_unit_id
    and s.org_unit_type = 'parish'
    and (
      ar.id is not null
      or (
        s.status in ('open', 'closed')
        and (
          snap.member_id is not null
          or (s.status = 'open' and v_member.created_at <= s.window_closes_at)
        )
      )
    )
  order by s.scheduled_starts_at desc, s.created_at desc
  limit p_limit;
end;
$$;
alter function public.list_my_attendance_history(integer) owner to postgres;
revoke all on function public.list_my_attendance_history(integer) from public, anon, service_role;
grant execute on function public.list_my_attendance_history(integer) to authenticated;

create function public.list_parish_attendance_sessions(
  p_status text default null,
  p_limit integer default 50,
  p_parish_id uuid default '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
)
returns table (
  session_reference uuid,
  meeting_title text,
  meeting_category text,
  meeting_reference text,
  scheduled_starts_at timestamptz,
  scheduled_ends_at timestamptz,
  status text,
  window_opens_at timestamptz,
  late_after_at timestamptz,
  window_closes_at timestamptz,
  paper_fallback_enabled boolean,
  created_at timestamptz,
  present_count integer,
  late_count integer,
  excused_count integer,
  derived_absent_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated'
     or not (
       authorization_private.has_executive_permission('attendance.session.read', p_parish_id)
       or authorization_private.has_executive_permission('attendance.report.read', p_parish_id)
     ) then
    raise exception using errcode = '42501', message = 'attendance_sessions_read_denied';
  end if;
  if (p_status is not null and p_status not in ('draft', 'open', 'closed', 'cancelled'))
     or p_limit is null or p_limit not between 1 and 100 then
    raise exception using errcode = '22023', message = 'attendance_sessions_query_invalid';
  end if;

  return query
  select
    s.public_reference,
    s.meeting_title,
    s.meeting_category,
    s.meeting_reference,
    s.scheduled_starts_at,
    s.scheduled_ends_at,
    s.status,
    s.window_opens_at,
    s.late_after_at,
    s.window_closes_at,
    s.paper_fallback_enabled,
    s.created_at,
    (select count(*)::integer from attendance_private.attendance_records r
      where r.session_id = s.id and r.attendance_status = 'present') as present_count,
    (select count(*)::integer from attendance_private.attendance_records r
      where r.session_id = s.id and r.attendance_status = 'late') as late_count,
    (select count(*)::integer from attendance_private.attendance_records r
      where r.session_id = s.id and r.attendance_status = 'excused') as excused_count,
    case
      when s.status = 'closed' then (
        select count(*)::integer
        from attendance_private.attendance_session_roster_snapshots snap
        left join attendance_private.attendance_records r
          on r.session_id = s.id and r.member_id = snap.member_id
        where snap.session_id = s.id and r.id is null
      )
      when s.status = 'open' and v_now > s.window_closes_at then (
        select count(*)::integer
        from public.members m
        left join attendance_private.attendance_records r
          on r.session_id = s.id and r.member_id = m.id
        where m.org_unit_id = s.org_unit_id
          and m.org_unit_type = 'parish'
          and m.membership_status = 'active'
          and m.created_at <= s.window_closes_at
          and r.id is null
      )
      else 0
    end as derived_absent_count
  from attendance_private.attendance_sessions s
  where s.org_unit_id = p_parish_id
    and s.org_unit_type = 'parish'
    and (p_status is null or s.status = p_status)
  order by s.scheduled_starts_at desc, s.created_at desc
  limit p_limit;
end;
$$;
alter function public.list_parish_attendance_sessions(text,integer,uuid) owner to postgres;
revoke all on function public.list_parish_attendance_sessions(text,integer,uuid) from public, anon, service_role;
grant execute on function public.list_parish_attendance_sessions(text,integer,uuid) to authenticated;

create function public.get_attendance_session_report(p_session_reference uuid)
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
  paper_fallback_note text,
  member_id uuid,
  membership_status text,
  effective_status text,
  is_derived_absent boolean,
  source_kind text,
  recorded_at timestamptz,
  recorded_by_auth_user_id uuid,
  reason text,
  evidence_reference text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_session attendance_private.attendance_sessions%rowtype;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' or p_session_reference is null then
    raise exception using errcode = '42501', message = 'attendance_report_denied';
  end if;

  select * into v_session
  from attendance_private.attendance_sessions
  where public_reference = p_session_reference;

  if not found or not authorization_private.has_executive_permission(
    'attendance.report.read', v_session.org_unit_id
  ) then
    raise exception using errcode = '42501', message = 'attendance_report_denied';
  end if;

  return query
  with roster as (
    select r.member_id as roster_member_id
    from attendance_private.attendance_records r
    where r.session_id = v_session.id
    union
    select snap.member_id as roster_member_id
    from attendance_private.attendance_session_roster_snapshots snap
    where snap.session_id = v_session.id and v_session.status = 'closed'
    union
    select m.id as roster_member_id
    from public.members m
    where m.org_unit_id = v_session.org_unit_id
      and m.org_unit_type = 'parish'
      and m.membership_status = 'active'
      and v_session.status = 'open'
      and m.created_at <= v_session.window_closes_at
  )
  select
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
    v_session.paper_fallback_note,
    m.id as member_id,
    m.membership_status,
    case
      when ar.id is not null then ar.attendance_status
      when v_session.status = 'closed' or (v_session.status = 'open' and v_now > v_session.window_closes_at) then 'absent'
      else 'pending'
    end as effective_status,
    (ar.id is null and (v_session.status = 'closed' or (v_session.status = 'open' and v_now > v_session.window_closes_at))) as is_derived_absent,
    ar.source_kind,
    ar.recorded_at,
    ar.recorded_by_auth_user_id,
    ar.reason,
    ar.evidence_reference
  from roster ro
  join public.members m on m.id = ro.roster_member_id
  left join attendance_private.attendance_records ar
    on ar.session_id = v_session.id and ar.member_id = m.id
  order by effective_status asc, m.id asc;
end;
$$;
alter function public.get_attendance_session_report(uuid) owner to postgres;
revoke all on function public.get_attendance_session_report(uuid) from public, anon, service_role;
grant execute on function public.get_attendance_session_report(uuid) to authenticated;

create function public.get_attendance_record_history(
  p_session_reference uuid,
  p_target_member_id uuid default null
)
returns table (
  history_id uuid,
  session_reference uuid,
  member_id uuid,
  previous_status text,
  resulting_status text,
  source_kind text,
  actor_auth_user_id uuid,
  actor_appointment_id uuid,
  reason text,
  evidence_reference text,
  occurred_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_session attendance_private.attendance_sessions%rowtype;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' or p_session_reference is null then
    raise exception using errcode = '42501', message = 'attendance_report_denied';
  end if;

  select * into v_session
  from attendance_private.attendance_sessions
  where public_reference = p_session_reference;

  if not found or not authorization_private.has_executive_permission(
    'attendance.report.read', v_session.org_unit_id
  ) then
    raise exception using errcode = '42501', message = 'attendance_report_denied';
  end if;

  return query
  select
    h.id,
    v_session.public_reference,
    h.member_id,
    h.previous_status,
    h.resulting_status,
    h.source_kind,
    h.actor_auth_user_id,
    h.actor_appointment_id,
    h.reason,
    h.evidence_reference,
    h.occurred_at
  from attendance_private.attendance_record_history h
  where h.session_id = v_session.id
    and (p_target_member_id is null or h.member_id = p_target_member_id)
  order by h.occurred_at asc, h.id asc;
end;
$$;
alter function public.get_attendance_record_history(uuid,uuid) owner to postgres;
revoke all on function public.get_attendance_record_history(uuid,uuid) from public, anon, service_role;
grant execute on function public.get_attendance_record_history(uuid,uuid) to authenticated;

create function public.get_my_attendance_actor_capabilities(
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
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'attendance_unauthenticated';
  end if;

  select * into v_account from public.user_accounts where auth_user_id = v_actor;
  if not found or v_account.account_status <> 'active' then
    return query select null::text, null::uuid, false, false, false, false, false, false, false;
    return;
  end if;

  if v_account.account_type = 'member' and v_account.member_id is not null then
    select exists (
      select 1 from public.members m
      where m.id = v_account.member_id
        and m.org_unit_id = p_parish_id
        and m.org_unit_type = 'parish'
        and m.membership_status = 'active'
    ) into v_member_active;
  end if;

  return query select
    v_account.account_type,
    v_account.member_id,
    v_member_active,
    authorization_private.has_executive_permission('attendance.session.create', p_parish_id),
    authorization_private.has_executive_permission('attendance.session.read', p_parish_id),
    authorization_private.has_executive_permission('attendance.qr.manage', p_parish_id),
    authorization_private.has_executive_permission('attendance.record.manual_mark', p_parish_id),
    authorization_private.has_executive_permission('attendance.record.correct', p_parish_id),
    authorization_private.has_executive_permission('attendance.report.read', p_parish_id);
end;
$$;
alter function public.get_my_attendance_actor_capabilities(uuid) owner to postgres;
revoke all on function public.get_my_attendance_actor_capabilities(uuid) from public, anon, service_role;
grant execute on function public.get_my_attendance_actor_capabilities(uuid) to authenticated;

create function public.record_attendance_failure_audit(
  p_actor_auth_user_id uuid,
  p_session_reference uuid,
  p_action_code text,
  p_failure_category text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session attendance_private.attendance_sessions%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service_role_required';
  end if;
  if p_action_code not in (
    'attendance.session.create',
    'attendance.session.open',
    'attendance.session.close',
    'attendance.session.cancel',
    'attendance.qr.issue',
    'attendance.qr.revoke',
    'attendance.qr.checkin',
    'attendance.record.manual_mark',
    'attendance.record.reconcile',
    'attendance.record.correct'
  ) or p_failure_category not in (
    'unauthenticated',
    'unauthorized',
    'member_ineligible',
    'scope_mismatch',
    'invalid_input',
    'session_unavailable',
    'qr_invalid_or_expired',
    'duplicate_or_conflict',
    'unavailable'
  ) then
    raise exception using errcode = '22023', message = 'attendance_failure_audit_invalid';
  end if;

  if p_session_reference is not null then
    select * into v_session
    from attendance_private.attendance_sessions
    where public_reference = p_session_reference;
  end if;

  insert into attendance_private.attendance_security_audit (
    actor_kind, actor_auth_user_id, org_unit_id, target_session_id,
    action_code, outcome, failure_category
  ) values (
    'authenticated_caller', p_actor_auth_user_id, v_session.org_unit_id, v_session.id,
    p_action_code, 'denied', p_failure_category
  );
end;
$$;
alter function public.record_attendance_failure_audit(uuid,uuid,text,text) owner to postgres;
revoke all on function public.record_attendance_failure_audit(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.record_attendance_failure_audit(uuid,uuid,text,text) to service_role;
