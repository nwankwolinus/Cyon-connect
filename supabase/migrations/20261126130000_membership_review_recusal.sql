-- Stage 3.4C.4: append-only reviewer recusal for a case-level conflict.
-- This records the reviewer's declaration; it does not assign a replacement reviewer.

create table membership_private.application_review_recusals (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references membership_private.applications(id) on delete restrict,
  reviewer_auth_id uuid not null references auth.users(id) on delete restrict,
  org_unit_id uuid not null references public.org_units(id) on delete restrict,
  rationale text not null check (length(btrim(rationale)) between 1 and 2000),
  operation_id uuid not null unique,
  payload_digest bytea not null check (octet_length(payload_digest) = 32),
  occurred_at timestamptz not null default clock_timestamp(),
  constraint application_review_recusals_one_per_reviewer unique (application_id, reviewer_auth_id)
);

alter table membership_private.application_review_recusals enable row level security;
revoke all on membership_private.application_review_recusals from public, anon, authenticated, service_role;

create function membership_private.reject_review_recusal_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'membership review recusal is append-only';
end;
$$;
create trigger application_review_recusals_append_only
  before update or delete on membership_private.application_review_recusals
  for each row execute function membership_private.reject_review_recusal_mutation();
revoke all on function membership_private.reject_review_recusal_mutation() from public, anon, authenticated, service_role;

create function public.recuse_from_membership_application(
  p_application_id uuid,
  p_rationale text,
  p_operation_id uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_app membership_private.applications%rowtype;
  v_digest bytea;
  v_existing membership_private.application_review_recusals%rowtype;
  v_id uuid;
begin
  if v_actor is null or p_application_id is null or p_operation_id is null
     or p_rationale is null or length(btrim(p_rationale)) not between 1 and 2000 then
    raise exception using errcode = '22023', message = 'review_recusal_input_invalid';
  end if;
  v_digest := extensions.digest(convert_to(pg_catalog.jsonb_build_array(
    p_application_id, btrim(p_rationale)
  )::text, 'UTF8'), 'sha256');
  select * into v_existing from membership_private.application_review_recusals
    where operation_id = p_operation_id;
  if found then
    if v_existing.reviewer_auth_id <> v_actor or v_existing.payload_digest <> v_digest then
      raise exception using errcode = '23505', message = 'review_recusal_operation_conflict';
    end if;
    return v_existing.id;
  end if;
  select * into v_app from membership_private.applications where id = p_application_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'application_not_found'; end if;
  select * into v_existing from membership_private.application_review_recusals
    where operation_id = p_operation_id;
  if found then
    if v_existing.reviewer_auth_id <> v_actor or v_existing.payload_digest <> v_digest then
      raise exception using errcode = '23505', message = 'review_recusal_operation_conflict';
    end if;
    return v_existing.id;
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
    raise exception using errcode = '42501', message = 'application_recusal_denied';
  end if;
  insert into membership_private.application_review_recusals(
    application_id, reviewer_auth_id, org_unit_id, rationale, operation_id, payload_digest
  ) values (v_app.id, v_actor, v_app.org_unit_id, btrim(p_rationale), p_operation_id, v_digest)
    returning id into v_id;
  insert into membership_private.application_history(
    application_id, actor_kind, actor_auth_id, action, previous_status, resulting_status,
    rationale, correlation_id
  ) values (v_app.id, 'authenticated_user', v_actor, 'review_recused', v_app.status, v_app.status,
    btrim(p_rationale), p_operation_id);
  insert into membership_private.security_audit_events(
    actor_kind, actor_auth_id, target_application_id, action, outcome, correlation_id
  ) values ('authenticated_user', v_actor, v_app.id, 'membership_application.review.recuse', 'succeeded', p_operation_id);
  return v_id;
end;
$$;

create function membership_private.reject_recused_reviewer_activity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from membership_private.application_review_recusals r
    where r.application_id = new.application_id
      and r.reviewer_auth_id = new.reviewer_auth_id
  ) then
    raise exception using errcode = '42501', message = 'reviewer_recused_from_application';
  end if;
  return new;
end;
$$;
create trigger application_member_decision_recusal_guard
  before insert on membership_private.application_member_decisions
  for each row execute function membership_private.reject_recused_reviewer_activity();
create trigger application_screening_recusal_guard
  before insert on membership_private.application_screening_history
  for each row execute function membership_private.reject_recused_reviewer_activity();

alter function public.recuse_from_membership_application(uuid,text,uuid) owner to postgres;
alter function membership_private.reject_recused_reviewer_activity() owner to postgres;
revoke all on function public.recuse_from_membership_application(uuid,text,uuid) from public, anon, service_role;
revoke all on function membership_private.reject_recused_reviewer_activity() from public, anon, authenticated, service_role;
grant execute on function public.recuse_from_membership_application(uuid,text,uuid) to authenticated;

comment on table membership_private.application_review_recusals is
  'Append-only reviewer recusal declarations. Does not designate a replacement or grant decision authority.';
