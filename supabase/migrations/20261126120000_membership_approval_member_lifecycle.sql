-- Sprint 3.4C.3B: transactional application decision and member association.
-- This migration adds no applicant/member profile fields and does not create accounts.

alter table membership_private.applications
  drop constraint membership_applications_approval_screening_ck;
alter table membership_private.applications
  add constraint membership_applications_approval_screening_ck
  check (status <> 'approved' or coalesce(screening_outcome in ('not_duplicate', 'confirmed_duplicate'), false));

create table membership_private.application_screening_history (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references membership_private.applications(id) on delete restrict,
  outcome text not null check (outcome in ('confirmed_duplicate', 'not_duplicate', 'inconclusive')),
  reviewer_auth_id uuid not null references auth.users(id) on delete restrict,
  org_unit_id uuid not null references public.org_units(id) on delete restrict,
  rationale text not null check (length(btrim(rationale)) between 1 and 2000),
  evidence_reference text check (evidence_reference is null or length(btrim(evidence_reference)) between 1 and 500),
  operation_id uuid not null unique,
  payload_digest bytea not null check (octet_length(payload_digest) = 32),
  occurred_at timestamptz not null default clock_timestamp()
);
create index application_screening_history_latest_idx
  on membership_private.application_screening_history(application_id, occurred_at desc, id desc);

create table membership_private.application_member_decisions (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references membership_private.applications(id) on delete restrict,
  reviewer_auth_id uuid not null references auth.users(id) on delete restrict,
  org_unit_id uuid not null references public.org_units(id) on delete restrict,
  decision text not null check (decision in ('approved', 'rejected')),
  member_resolution text check (member_resolution is null or member_resolution in ('new_member', 'existing_member')),
  member_id uuid references public.members(id) on delete restrict,
  rationale text not null check (length(btrim(rationale)) between 1 and 2000),
  evidence_reference text check (evidence_reference is null or length(btrim(evidence_reference)) between 1 and 500),
  operation_id uuid not null unique,
  payload_digest bytea not null check (octet_length(payload_digest) = 32),
  occurred_at timestamptz not null default clock_timestamp(),
  constraint application_member_decisions_shape_ck check (
    (decision = 'approved' and member_resolution is not null and member_id is not null)
    or (decision = 'rejected' and member_resolution is null and member_id is null)
  ),
  constraint application_member_decisions_one_outcome_per_application unique (application_id)
);

create table membership_private.application_member_associations (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references membership_private.applications(id) on delete restrict,
  member_id uuid not null references public.members(id) on delete restrict,
  decision_id uuid not null unique references membership_private.application_member_decisions(id) on delete restrict,
  resolution text not null check (resolution in ('new_member', 'existing_member')),
  associated_by_auth_id uuid not null references auth.users(id) on delete restrict,
  associated_at timestamptz not null default clock_timestamp(),
  constraint application_member_associations_one_current_per_application unique (application_id)
);
create index application_member_associations_member_idx
  on membership_private.application_member_associations(member_id, associated_at);

create function membership_private.reject_application_lifecycle_history_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'membership application lifecycle history is append-only';
end;
$$;
create trigger application_screening_history_append_only
  before update or delete on membership_private.application_screening_history
  for each row execute function membership_private.reject_application_lifecycle_history_mutation();
create trigger application_member_decisions_append_only
  before update or delete on membership_private.application_member_decisions
  for each row execute function membership_private.reject_application_lifecycle_history_mutation();
create trigger application_member_associations_append_only
  before update or delete on membership_private.application_member_associations
  for each row execute function membership_private.reject_application_lifecycle_history_mutation();

alter table membership_private.application_screening_history enable row level security;
alter table membership_private.application_member_decisions enable row level security;
alter table membership_private.application_member_associations enable row level security;
revoke all on membership_private.application_screening_history,
  membership_private.application_member_decisions,
  membership_private.application_member_associations from public, anon, authenticated, service_role;
revoke all on function membership_private.reject_application_lifecycle_history_mutation()
  from public, anon, authenticated, service_role;

create function public.record_membership_application_screening(
  p_application_id uuid,
  p_outcome text,
  p_rationale text,
  p_evidence_reference text,
  p_operation_id uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_app membership_private.applications%rowtype;
  v_digest bytea;
  v_old membership_private.application_screening_history%rowtype;
  v_id uuid;
begin
  if v_actor is null or p_application_id is null or p_outcome is null
     or p_outcome not in ('confirmed_duplicate', 'not_duplicate', 'inconclusive')
     or p_operation_id is null or p_rationale is null or length(btrim(p_rationale)) not between 1 and 2000
     or (p_evidence_reference is not null and length(btrim(p_evidence_reference)) not between 1 and 500) then
    raise exception using errcode = '22023', message = 'screening_input_invalid';
  end if;
  v_digest := extensions.digest(convert_to(pg_catalog.jsonb_build_array(
    p_application_id, p_outcome, btrim(p_rationale), nullif(btrim(p_evidence_reference), '')
  )::text, 'UTF8'), 'sha256');
  select * into v_old from membership_private.application_screening_history where operation_id = p_operation_id;
  if found then
    if v_old.reviewer_auth_id <> v_actor or v_old.payload_digest <> v_digest then
      raise exception using errcode = '23505', message = 'screening_operation_conflict';
    end if;
    return v_old.id;
  end if;
  select * into v_app from membership_private.applications where id = p_application_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'application_not_found'; end if;
  -- Re-check after taking the application lock so concurrent identical retries reconcile.
  select * into v_old from membership_private.application_screening_history where operation_id = p_operation_id;
  if found then
    if v_old.reviewer_auth_id <> v_actor or v_old.payload_digest <> v_digest then
      raise exception using errcode = '23505', message = 'screening_operation_conflict';
    end if;
    return v_old.id;
  end if;
  if v_app.applicant_auth_id = v_actor then
    raise exception using errcode = '42501', message = 'self_review_denied';
  end if;
  if v_app.status not in ('submitted', 'under_review', 'on_hold') then
    raise exception using errcode = '40001', message = 'application_not_reviewable';
  end if;
  if not authorization_private.lock_executive_permission('membership_application.details.read', v_app.org_unit_id)
     or not (authorization_private.lock_executive_permission('membership_application.approve', v_app.org_unit_id)
          or authorization_private.lock_executive_permission('membership_application.reject', v_app.org_unit_id)) then
    raise exception using errcode = '42501', message = 'application_screening_denied';
  end if;
  insert into membership_private.application_screening_history(
    application_id, outcome, reviewer_auth_id, org_unit_id, rationale,
    evidence_reference, operation_id, payload_digest
  ) values (
    v_app.id, p_outcome, v_actor, v_app.org_unit_id, btrim(p_rationale),
    nullif(btrim(p_evidence_reference), ''), p_operation_id, v_digest
  ) returning id into v_id;
  update membership_private.applications set screening_outcome = p_outcome, updated_at = clock_timestamp()
    where id = v_app.id;
  insert into membership_private.application_history(
    application_id, actor_kind, actor_auth_id, action, previous_status, resulting_status,
    rationale, evidence_reference, correlation_id
  ) values (
    v_app.id, 'authenticated_user', v_actor, 'screening_' || p_outcome, v_app.status, v_app.status,
    btrim(p_rationale), nullif(btrim(p_evidence_reference), ''), p_operation_id
  );
  insert into membership_private.security_audit_events(
    actor_kind, actor_auth_id, target_application_id, action, outcome, correlation_id
  ) values ('authenticated_user', v_actor, v_app.id, 'membership_application.screening.record', 'succeeded', p_operation_id);
  return v_id;
end;
$$;

create function public.decide_membership_application(
  p_application_id uuid,
  p_decision text,
  p_member_resolution text,
  p_existing_member_id uuid,
  p_rationale text,
  p_evidence_reference text,
  p_operation_id uuid
)
returns table(decision_id uuid, member_id uuid, was_replay boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_app membership_private.applications%rowtype;
  v_digest bytea;
  v_old membership_private.application_member_decisions%rowtype;
  v_screen membership_private.application_screening_history%rowtype;
  v_member uuid;
  v_permission text;
  v_decision_id uuid;
begin
  if v_actor is null or p_application_id is null or p_decision is null
     or p_decision not in ('approved', 'rejected') or p_operation_id is null
     or p_rationale is null or length(btrim(p_rationale)) not between 1 and 2000
     or (p_evidence_reference is not null and length(btrim(p_evidence_reference)) not between 1 and 500)
     or (p_decision = 'approved' and (p_member_resolution is null or p_member_resolution not in ('new_member', 'existing_member')))
     or (p_decision = 'rejected' and (p_member_resolution is not null or p_existing_member_id is not null))
     or (p_member_resolution = 'new_member' and p_existing_member_id is not null)
     or (p_member_resolution = 'existing_member' and p_existing_member_id is null) then
    raise exception using errcode = '22023', message = 'application_decision_input_invalid';
  end if;
  v_digest := extensions.digest(convert_to(pg_catalog.jsonb_build_array(
    p_application_id, p_decision, p_member_resolution, p_existing_member_id,
    btrim(p_rationale), nullif(btrim(p_evidence_reference), '')
  )::text, 'UTF8'), 'sha256');
  select * into v_old from membership_private.application_member_decisions where operation_id = p_operation_id;
  if found then
    if v_old.reviewer_auth_id <> v_actor or v_old.payload_digest <> v_digest then
      raise exception using errcode = '23505', message = 'application_decision_operation_conflict';
    end if;
    return query select v_old.id, v_old.member_id, true;
    return;
  end if;
  select * into v_app from membership_private.applications where id = p_application_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'application_not_found'; end if;
  -- Re-check after taking the application lock so concurrent identical retries reconcile.
  select * into v_old from membership_private.application_member_decisions where operation_id = p_operation_id;
  if found then
    if v_old.reviewer_auth_id <> v_actor or v_old.payload_digest <> v_digest then
      raise exception using errcode = '23505', message = 'application_decision_operation_conflict';
    end if;
    return query select v_old.id, v_old.member_id, true;
    return;
  end if;
  if v_app.applicant_auth_id = v_actor then
    raise exception using errcode = '42501', message = 'self_review_denied';
  end if;
  if v_app.status not in ('submitted', 'under_review', 'on_hold') then
    raise exception using errcode = '40001', message = 'application_not_decidable';
  end if;
  v_permission := case when p_decision = 'approved'
    then 'membership_application.approve' else 'membership_application.reject' end;
  if not authorization_private.lock_executive_permission('membership_application.details.read', v_app.org_unit_id)
     or not authorization_private.lock_executive_permission(v_permission, v_app.org_unit_id) then
    raise exception using errcode = '42501', message = 'application_decision_denied';
  end if;
  if exists (select 1 from membership_private.application_member_decisions d where d.application_id = v_app.id) then
    raise exception using errcode = '23505', message = 'application_already_decided';
  end if;
  if p_decision = 'approved' then
    select * into v_screen from membership_private.application_screening_history s
      where s.application_id = v_app.id order by s.occurred_at desc, s.id desc limit 1;
    if not found
       or (p_member_resolution = 'new_member' and v_screen.outcome <> 'not_duplicate')
       or (p_member_resolution = 'existing_member' and v_screen.outcome <> 'confirmed_duplicate') then
      raise exception using errcode = '23514', message = 'application_screening_unresolved';
    end if;
    if p_member_resolution = 'new_member' then
      insert into public.members(org_unit_id, org_unit_type, membership_status)
      values (v_app.org_unit_id, 'parish', 'active') returning id into v_member;
    else
      select m.id into v_member from public.members m
        where m.id = p_existing_member_id and m.org_unit_id = v_app.org_unit_id
          and m.org_unit_type = 'parish' and m.membership_status = 'active'
        for update;
      if v_member is null then
        raise exception using errcode = '23503', message = 'existing_member_not_eligible';
      end if;
    end if;
  end if;
  insert into membership_private.application_member_decisions(
    application_id, reviewer_auth_id, org_unit_id, decision, member_resolution, member_id,
    rationale, evidence_reference, operation_id, payload_digest
  ) values (
    v_app.id, v_actor, v_app.org_unit_id, p_decision,
    case when p_decision = 'approved' then p_member_resolution end,
    v_member, btrim(p_rationale), nullif(btrim(p_evidence_reference), ''), p_operation_id, v_digest
  ) returning id into v_decision_id;
  if p_decision = 'approved' then
    insert into membership_private.application_member_associations(
      application_id, member_id, decision_id, resolution, associated_by_auth_id
    ) values (v_app.id, v_member, v_decision_id, p_member_resolution, v_actor);
  end if;
  update membership_private.applications
    set status = p_decision,
        updated_at = clock_timestamp()
    where id = v_app.id;
  insert into membership_private.application_history(
    application_id, actor_kind, actor_auth_id, action, previous_status, resulting_status,
    rationale, evidence_reference, correlation_id
  ) values (
    v_app.id, 'authenticated_user', v_actor, 'review_' || p_decision, v_app.status, p_decision,
    btrim(p_rationale), nullif(btrim(p_evidence_reference), ''), p_operation_id
  );
  insert into membership_private.security_audit_events(
    actor_kind, actor_auth_id, target_application_id, action, outcome, correlation_id
  ) values ('authenticated_user', v_actor, v_app.id, 'membership_application.' || p_decision, 'succeeded', p_operation_id);
  return query select v_decision_id, v_member, false;
end;
$$;

alter function membership_private.reject_application_lifecycle_history_mutation() owner to postgres;
alter function public.record_membership_application_screening(uuid,text,text,text,uuid) owner to postgres;
alter function public.decide_membership_application(uuid,text,text,uuid,text,text,uuid) owner to postgres;
revoke all on function public.record_membership_application_screening(uuid,text,text,text,uuid) from public, anon, service_role;
revoke all on function public.decide_membership_application(uuid,text,text,uuid,text,text,uuid) from public, anon, service_role;
grant execute on function public.record_membership_application_screening(uuid,text,text,text,uuid) to authenticated;
grant execute on function public.decide_membership_application(uuid,text,text,uuid,text,text,uuid) to authenticated;

comment on table membership_private.application_screening_history is
  'Append-only human screening outcomes. Not an automated identity matcher; rationale/evidence references must follow approved privacy procedures.';
comment on table membership_private.application_member_decisions is
  'Append-only application approval/rejection decisions; approval and member association commit in one transaction. Account and executive lifecycles remain separate.';
comment on table membership_private.application_member_associations is
  'Append-only application-to-member resolution history. One current association per application; historical applications may refer to the same member.';
