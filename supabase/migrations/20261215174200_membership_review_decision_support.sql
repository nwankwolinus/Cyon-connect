-- Membership review support for private applicant material and bound member matching.

-- Keep service-side actor checks aligned with the main executive permission predicate:
-- Technical Admin is a valid active non-member executive account.
create or replace function authorization_private.has_executive_permission_for_actor(
  p_actor_auth_id uuid,
  p_permission text,
  p_scope uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_actor_auth_id is not null and exists (
    select 1
    from public.user_accounts ua
    join authorization_private.executive_appointments ap
      on ap.account_id = ua.id
     and ap.org_unit_id = p_scope
     and ap.revoked_at is null
    join authorization_private.executive_position_permission_ceiling ceiling
      on ceiling.position_code = ap.position_code
     and ceiling.permission_code = p_permission
    join authorization_private.executive_permission_grants grant_row
      on grant_row.appointment_id = ap.id
     and grant_row.permission_code = p_permission
     and grant_row.revoked_at is null
     and (grant_row.expires_at is null or grant_row.expires_at > clock_timestamp())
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
  )
$$;
alter function authorization_private.has_executive_permission_for_actor(uuid,text,uuid)
  owner to postgres;
revoke all on function authorization_private.has_executive_permission_for_actor(uuid,text,uuid)
  from public, anon, authenticated, service_role;

alter table membership_private.application_screening_history
  add column matched_member_id uuid references public.members(id) on delete restrict;

drop function public.record_membership_application_screening(uuid,text,text,text,uuid);
create function public.record_membership_application_screening(
  p_application_id uuid,
  p_outcome text,
  p_rationale text,
  p_evidence_reference text,
  p_operation_id uuid,
  p_matched_member_id uuid default null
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
     or p_operation_id is null or p_rationale is null
     or length(btrim(p_rationale)) not between 1 and 2000
     or (p_evidence_reference is not null
         and length(btrim(p_evidence_reference)) not between 1 and 500)
     or (p_matched_member_id is not null and p_outcome <> 'confirmed_duplicate') then
    raise exception using errcode = '22023', message = 'screening_input_invalid';
  end if;

  select * into v_app
  from membership_private.applications
  where id = p_application_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'application_not_found';
  end if;
  if v_app.applicant_auth_id = v_actor then
    raise exception using errcode = '42501', message = 'self_review_denied';
  end if;
  if exists (
    select 1 from membership_private.application_review_recusals r
    where r.application_id = v_app.id and r.reviewer_auth_id = v_actor
  ) then
    raise exception using errcode = '42501', message = 'reviewer_recused_from_application';
  end if;
  if not authorization_private.lock_executive_permission(
       'membership_application.details.read', v_app.org_unit_id
     )
     or not (
       authorization_private.lock_executive_permission(
         'membership_application.approve', v_app.org_unit_id
       )
       or authorization_private.lock_executive_permission(
         'membership_application.reject', v_app.org_unit_id
       )
     ) then
    raise exception using errcode = '42501', message = 'application_screening_denied';
  end if;

  v_digest := extensions.digest(
    pg_catalog.convert_to(pg_catalog.jsonb_build_array(
      p_application_id, p_outcome, btrim(p_rationale),
      nullif(btrim(p_evidence_reference), ''), p_matched_member_id
    )::text, 'UTF8'),
    'sha256'
  );
  select * into v_old
  from membership_private.application_screening_history
  where operation_id = p_operation_id;
  if found then
    if v_old.reviewer_auth_id <> v_actor
       or v_old.application_id <> p_application_id
       or v_old.payload_digest <> v_digest then
      raise exception using errcode = '23505', message = 'screening_operation_conflict';
    end if;
    return v_old.id;
  end if;

  if v_app.status not in ('submitted', 'under_review', 'on_hold') then
    raise exception using errcode = '40001', message = 'application_not_reviewable';
  end if;
  if p_matched_member_id is not null and not exists (
    select 1
    from public.members m
    join membership_private.application_member_associations association
      on association.member_id = m.id
    join membership_private.applications prior
      on prior.id = association.application_id
    join membership_private.application_member_decisions decision
      on decision.id = association.decision_id
     and decision.application_id = prior.id
     and decision.decision = 'approved'
     and decision.member_id = m.id
    where m.id = p_matched_member_id
      and m.org_unit_id = v_app.org_unit_id
      and m.org_unit_type = 'parish'
      and m.membership_status = 'active'
      and prior.org_unit_id = v_app.org_unit_id
      and prior.org_unit_type = 'parish'
      and prior.status = 'approved'
      and prior.id <> v_app.id
  ) then
    raise exception using errcode = '23503', message = 'existing_member_not_eligible';
  end if;

  insert into membership_private.application_screening_history(
    application_id, outcome, reviewer_auth_id, org_unit_id, rationale,
    evidence_reference, operation_id, payload_digest, matched_member_id
  ) values (
    v_app.id, p_outcome, v_actor, v_app.org_unit_id, btrim(p_rationale),
    nullif(btrim(p_evidence_reference), ''), p_operation_id, v_digest, p_matched_member_id
  ) returning id into v_id;

  update membership_private.applications
  set screening_outcome = p_outcome, updated_at = clock_timestamp()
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
  ) values (
    'authenticated_user', v_actor, v_app.id,
    'membership_application.screening.record', 'succeeded', p_operation_id
  );
  return v_id;
end;
$$;
alter function public.record_membership_application_screening(uuid,text,text,text,uuid,uuid) owner to postgres;
revoke all on function public.record_membership_application_screening(uuid,text,text,text,uuid,uuid)
  from public, anon, service_role;
grant execute on function public.record_membership_application_screening(uuid,text,text,text,uuid,uuid)
  to authenticated;

create function membership_private.enforce_application_member_match()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_app membership_private.applications%rowtype;
  v_screen membership_private.application_screening_history%rowtype;
begin
  select * into v_app
  from membership_private.applications
  where id = new.application_id;
  if not found then
    raise exception using errcode = '23503', message = 'application_member_match_invalid';
  end if;

  select * into v_screen
  from membership_private.application_screening_history
  where application_id = new.application_id
  order by occurred_at desc, id desc
  limit 1;
  if not found then
    raise exception using errcode = '23514', message = 'application_screening_unresolved';
  end if;

  if new.resolution = 'existing_member' then
    if v_screen.outcome <> 'confirmed_duplicate'
       or v_screen.matched_member_id is distinct from new.member_id then
      raise exception using errcode = '23514', message = 'existing_member_screening_mismatch';
    end if;
    if not exists (
      select 1
      from public.members m
      join membership_private.application_member_associations prior_association
        on prior_association.member_id = m.id
      join membership_private.applications prior
        on prior.id = prior_association.application_id
      where m.id = new.member_id
        and m.org_unit_id = v_app.org_unit_id
        and m.org_unit_type = 'parish'
        and m.membership_status = 'active'
        and prior.org_unit_id = v_app.org_unit_id
        and prior.org_unit_type = 'parish'
        and prior.status = 'approved'
        and prior.id <> v_app.id
    ) then
      raise exception using errcode = '23503', message = 'existing_member_not_eligible';
    end if;
  else
    if v_screen.outcome <> 'not_duplicate' or v_screen.matched_member_id is not null then
      raise exception using errcode = '23514', message = 'new_member_screening_mismatch';
    end if;
    if exists (
      select 1
      from membership_private.application_member_associations previous_association
      join membership_private.applications previous_application
        on previous_application.id = previous_association.application_id
      where previous_application.applicant_auth_id = v_app.applicant_auth_id
        and previous_application.id <> v_app.id
    ) then
      raise exception using errcode = '23505', message = 'applicant_already_has_member';
    end if;
  end if;
  return new;
end;
$$;
alter function membership_private.enforce_application_member_match() owner to postgres;
revoke all on function membership_private.enforce_application_member_match()
  from public, anon, authenticated, service_role;
create trigger application_member_association_match_guard
  before insert on membership_private.application_member_associations
  for each row execute function membership_private.enforce_application_member_match();

create function membership_private.enforce_review_photo_before_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved'
     and not exists (
       select 1
       from membership_private.application_photos p
       where p.application_id = new.id
         and p.applicant_auth_id = new.applicant_auth_id
         and p.state = 'attached'
         and p.content_type = 'image/jpeg'
         and p.verified_at is not null
     ) then
    raise exception using errcode = '23514', message = 'application_photo_missing';
  end if;
  return new;
end;
$$;
alter function membership_private.enforce_review_photo_before_approval() owner to postgres;
revoke all on function membership_private.enforce_review_photo_before_approval()
  from public, anon, authenticated, service_role;
create trigger membership_application_review_photo_guard
  before update of status on membership_private.applications
  for each row execute function membership_private.enforce_review_photo_before_approval();

create function public.can_read_membership_application_review_details()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(auth.role(), '') = 'authenticated'
    and auth.uid() is not null
    and exists (
      select 1
      from authorization_private.executive_appointments ap
      where ap.org_unit_type = 'parish'
        and authorization_private.has_executive_permission(
          'membership_application.details.read', ap.org_unit_id
        )
    )
$$;
alter function public.can_read_membership_application_review_details() owner to postgres;
revoke all on function public.can_read_membership_application_review_details()
  from public, anon, service_role;
grant execute on function public.can_read_membership_application_review_details()
  to authenticated;

create function public.can_decide_membership_application_review(p_decision text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'authenticated'
     or auth.uid() is null
     or p_decision not in ('approved', 'rejected') then
    return false;
  end if;
  return exists (
    select 1
    from authorization_private.executive_appointments ap
    where ap.org_unit_type = 'parish'
      and authorization_private.has_executive_permission(
        'membership_application.details.read', ap.org_unit_id
      )
      and authorization_private.has_executive_permission(
        case when p_decision = 'approved'
          then 'membership_application.approve'
          else 'membership_application.reject'
        end,
        ap.org_unit_id
      )
  );
end;
$$;
alter function public.can_decide_membership_application_review(text) owner to postgres;
revoke all on function public.can_decide_membership_application_review(text)
  from public, anon, service_role;
grant execute on function public.can_decide_membership_application_review(text)
  to authenticated;

create function public.resolve_membership_application_review_target(
  p_application_reference uuid,
  p_actor_auth_id uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_app membership_private.applications%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_application_reference is null
     or p_actor_auth_id is null then
    raise exception using errcode = '42501', message = 'review_target_denied';
  end if;
  select * into v_app
  from membership_private.applications
  where public_reference = p_application_reference
    and status in ('submitted', 'under_review', 'on_hold', 'approved', 'rejected')
    and org_unit_type = 'parish'
    and applicant_auth_id <> p_actor_auth_id;
  if not found
     or exists (
       select 1 from membership_private.application_review_recusals r
       where r.application_id = v_app.id and r.reviewer_auth_id = p_actor_auth_id
     )
     or not authorization_private.has_executive_permission_for_actor(
       p_actor_auth_id, 'membership_application.details.read', v_app.org_unit_id
     ) then
    raise exception using errcode = '42501', message = 'review_target_denied';
  end if;
  return v_app.id;
end;
$$;
alter function public.resolve_membership_application_review_target(uuid,uuid) owner to postgres;
revoke all on function public.resolve_membership_application_review_target(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.resolve_membership_application_review_target(uuid,uuid)
  to service_role;

create function public.read_membership_application_review_supplement(
  p_application_reference uuid,
  p_actor_auth_id uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_application_id uuid;
  v_app membership_private.applications%rowtype;
  v_payload jsonb;
  v_can_read_consent boolean;
  v_can_read_safeguarding boolean;
  v_consent_status text;
  v_evidence jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_actor_auth_id is null
     or p_application_reference is null then
    raise exception using errcode = '42501', message = 'review_supplement_denied';
  end if;
  v_application_id := public.resolve_membership_application_review_target(
    p_application_reference, p_actor_auth_id
  );
  select * into v_app
  from membership_private.applications
  where id = v_application_id;
  select applicant_payload into v_payload
  from membership_private.application_data
  where application_id = v_application_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'review_supplement_missing';
  end if;

  v_can_read_consent := authorization_private.has_executive_permission_for_actor(
    p_actor_auth_id, 'membership_application.guidance_consent.evidence.read', v_app.org_unit_id
  );
  v_can_read_safeguarding := authorization_private.has_executive_permission_for_actor(
    p_actor_auth_id, 'membership_application.safeguarding.read', v_app.org_unit_id
  );
  if v_can_read_consent then
    select c.status into v_consent_status
    from membership_private.application_guidance_consent c
    where c.application_id = v_application_id;
    select coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'decision', e.decision,
          'evidenceReference', e.evidence_reference,
          'recordedAt', e.recorded_at
        ) order by e.recorded_at, e.id
      ),
      '[]'::jsonb
    ) into v_evidence
    from membership_private.application_guidance_consent_evidence_refs e
    where e.application_id = v_application_id;
    insert into authorization_private.authorization_audit(
      actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome
    ) values (
      p_actor_auth_id, 'authenticated-authorized-operation',
      'membership_application.guidance_consent.evidence.read',
      v_application_id, v_app.org_unit_id, 'allowed'
    );
  end if;

  if v_can_read_safeguarding then
    insert into authorization_private.authorization_audit(
      actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome
    ) values (
      p_actor_auth_id, 'authenticated-authorized-operation',
      'membership_application.safeguarding.read',
      v_application_id, v_app.org_unit_id, 'allowed'
    );
  end if;

  insert into membership_private.security_audit_events(
    actor_kind, actor_auth_id, target_application_id, action, outcome, correlation_id
  ) values (
    'authenticated_user', p_actor_auth_id, v_application_id,
    'membership_application.review_sensitive_details.read', 'succeeded', gen_random_uuid()
  );

  return pg_catalog.jsonb_build_object(
    'emergencyContact', case
      when v_can_read_safeguarding then v_payload -> 'emergencyContact'
      else null
    end,
    'school', case when v_can_read_safeguarding then v_payload -> 'school' else null end,
    'photoAvailable', exists (
      select 1 from membership_private.application_photos p
      where p.application_id = v_application_id
        and p.applicant_auth_id = v_app.applicant_auth_id
        and p.state = 'attached'
        and p.content_type = 'image/jpeg'
        and p.verified_at is not null
    ),
    'safeguardingAvailable', v_can_read_safeguarding,
    'guidanceConsentRequired', v_app.guidance_consent_required,
    'consentStatus', case when v_can_read_consent then v_consent_status else null end,
    'consentEvidence', case when v_can_read_consent then v_evidence else null end
  );
end;
$$;
alter function public.read_membership_application_review_supplement(uuid,uuid) owner to postgres;
revoke all on function public.read_membership_application_review_supplement(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.read_membership_application_review_supplement(uuid,uuid)
  to service_role;

create function public.resolve_membership_application_review_photo(
  p_application_reference uuid,
  p_actor_auth_id uuid
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_application_id uuid;
  v_app membership_private.applications%rowtype;
  v_object_path text;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_application_reference is null
     or p_actor_auth_id is null then
    raise exception using errcode = '42501', message = 'review_photo_denied';
  end if;
  v_application_id := public.resolve_membership_application_review_target(
    p_application_reference, p_actor_auth_id
  );
  select * into v_app
  from membership_private.applications
  where id = v_application_id;
  select p.object_path into v_object_path
  from membership_private.application_photos p
  where p.application_id = v_application_id
    and p.applicant_auth_id = v_app.applicant_auth_id
    and p.state = 'attached'
    and p.content_type = 'image/jpeg'
    and p.verified_at is not null;
  insert into membership_private.security_audit_events(
    actor_kind, actor_auth_id, target_application_id, action, outcome, correlation_id
  ) values (
    'authenticated_user', p_actor_auth_id, v_application_id,
    'membership_application.photo.review_read',
    case when v_object_path is null then 'failed' else 'succeeded' end,
    gen_random_uuid()
  );
  return v_object_path;
end;
$$;
alter function public.resolve_membership_application_review_photo(uuid,uuid) owner to postgres;
revoke all on function public.resolve_membership_application_review_photo(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.resolve_membership_application_review_photo(uuid,uuid)
  to service_role;

create function public.search_membership_review_member_matches(
  p_application_reference uuid,
  p_search text,
  p_actor_auth_id uuid
)
returns table(member_reference uuid, member_name text, associated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_app membership_private.applications%rowtype;
  v_search text := nullif(btrim(p_search), '');
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_application_reference is null
     or p_actor_auth_id is null
     or v_search is null
     or length(v_search) not between 2 and 100 then
    raise exception using errcode = '22023', message = 'member_search_invalid';
  end if;
  select * into v_app
  from membership_private.applications
  where public_reference = p_application_reference
    and status in ('submitted', 'under_review', 'on_hold')
    and org_unit_type = 'parish'
    and applicant_auth_id <> p_actor_auth_id;
  if not found
     or exists (
       select 1 from membership_private.application_review_recusals r
       where r.application_id = v_app.id and r.reviewer_auth_id = p_actor_auth_id
     )
     or not authorization_private.has_executive_permission_for_actor(
       p_actor_auth_id, 'membership_application.details.read', v_app.org_unit_id
     )
     or not authorization_private.has_executive_permission_for_actor(
       p_actor_auth_id, 'membership_application.approve', v_app.org_unit_id
     ) then
    raise exception using errcode = '42501', message = 'member_search_denied';
  end if;

  insert into membership_private.security_audit_events(
    actor_kind, actor_auth_id, target_application_id, action, outcome, correlation_id
  ) values (
    'authenticated_user', p_actor_auth_id, v_app.id,
    'membership_application.member_match.search', 'succeeded', gen_random_uuid()
  );

  return query
  with candidates as (
    select distinct on (m.id)
      prior.public_reference as member_reference,
      nullif(pg_catalog.concat_ws(' ',
        nullif(btrim(d.applicant_payload #>> '{identity,firstName}'), ''),
        nullif(btrim(d.applicant_payload #>> '{identity,middleName}'), ''),
        nullif(btrim(d.applicant_payload #>> '{identity,surname}'), '')
      ), '') as member_name,
      association.associated_at
    from public.members m
    join membership_private.application_member_associations association
      on association.member_id = m.id
    join membership_private.applications prior
      on prior.id = association.application_id
    join membership_private.application_member_decisions decision
      on decision.id = association.decision_id
     and decision.application_id = prior.id
     and decision.decision = 'approved'
     and decision.member_id = m.id
    join membership_private.application_data d
      on d.application_id = prior.id
    where m.org_unit_id = v_app.org_unit_id
      and m.org_unit_type = 'parish'
      and m.membership_status = 'active'
      and prior.org_unit_id = v_app.org_unit_id
      and prior.org_unit_type = 'parish'
      and prior.status = 'approved'
      and prior.id <> v_app.id
    order by m.id, association.associated_at desc, prior.public_reference
  )
  select c.member_reference, c.member_name, c.associated_at
  from candidates c
  where c.member_name is not null
    and pg_catalog.strpos(pg_catalog.lower(c.member_name), pg_catalog.lower(v_search)) > 0
  order by c.member_name, c.associated_at desc
  limit 25;
end;
$$;
alter function public.search_membership_review_member_matches(uuid,text,uuid) owner to postgres;
revoke all on function public.search_membership_review_member_matches(uuid,text,uuid)
  from public, anon, authenticated;
grant execute on function public.search_membership_review_member_matches(uuid,text,uuid)
  to service_role;

create function public.resolve_membership_review_member_match(
  p_application_reference uuid,
  p_member_reference uuid,
  p_actor_auth_id uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_app membership_private.applications%rowtype;
  v_member_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_application_reference is null
     or p_member_reference is null
     or p_actor_auth_id is null then
    raise exception using errcode = '42501', message = 'member_match_denied';
  end if;
  select * into v_app
  from membership_private.applications
  where public_reference = p_application_reference
    and status in ('submitted', 'under_review', 'on_hold')
    and org_unit_type = 'parish'
    and applicant_auth_id <> p_actor_auth_id;
  if not found
     or exists (
       select 1 from membership_private.application_review_recusals r
       where r.application_id = v_app.id and r.reviewer_auth_id = p_actor_auth_id
     )
     or not authorization_private.has_executive_permission_for_actor(
       p_actor_auth_id, 'membership_application.details.read', v_app.org_unit_id
     )
     or not authorization_private.has_executive_permission_for_actor(
       p_actor_auth_id, 'membership_application.approve', v_app.org_unit_id
     ) then
    raise exception using errcode = '42501', message = 'member_match_denied';
  end if;

  select m.id into v_member_id
  from public.members m
  join membership_private.application_member_associations association
    on association.member_id = m.id
  join membership_private.applications prior
    on prior.id = association.application_id
  join membership_private.application_member_decisions decision
    on decision.id = association.decision_id
   and decision.application_id = prior.id
   and decision.decision = 'approved'
   and decision.member_id = m.id
  where prior.public_reference = p_member_reference
    and prior.org_unit_id = v_app.org_unit_id
    and prior.org_unit_type = 'parish'
    and prior.status = 'approved'
    and prior.id <> v_app.id
    and m.org_unit_id = v_app.org_unit_id
    and m.org_unit_type = 'parish'
    and m.membership_status = 'active';
  if v_member_id is null then
    raise exception using errcode = '23503', message = 'existing_member_not_eligible';
  end if;

  insert into membership_private.security_audit_events(
    actor_kind, actor_auth_id, target_application_id, action, outcome, correlation_id
  ) values (
    'authenticated_user', p_actor_auth_id, v_app.id,
    'membership_application.member_match.selected', 'succeeded', gen_random_uuid()
  );
  return v_member_id;
end;
$$;
alter function public.resolve_membership_review_member_match(uuid,uuid,uuid) owner to postgres;
revoke all on function public.resolve_membership_review_member_match(uuid,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.resolve_membership_review_member_match(uuid,uuid,uuid)
  to service_role;
