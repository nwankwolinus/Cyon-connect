-- Sprint 3 Stage 3.4D: narrowly projected reviewer queue and application detail reads.
-- All access is caller-JWT, permission, exact persisted parish, and self-review checked.

create function public.can_read_membership_application_review_queue()
returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' then return false; end if;
  return exists (
    select 1
    from authorization_private.executive_appointments ap
    where authorization_private.has_executive_permission(
      'membership_application.queue.read', ap.org_unit_id
    )
  );
end;
$$;
alter function public.can_read_membership_application_review_queue() owner to postgres;
revoke all on function public.can_read_membership_application_review_queue() from public, anon, service_role;
grant execute on function public.can_read_membership_application_review_queue() to authenticated;

create function public.list_membership_application_review_queue(
  p_status text default null,
  p_search text default null,
  p_after_submitted_at timestamptz default null,
  p_after_reference uuid default null,
  p_limit integer default 26
)
returns table (
  application_reference uuid,
  submitted_at timestamptz,
  application_status text,
  applicant_name text,
  screening_outcome text,
  is_resubmission boolean,
  consent_gate text
)
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_query text := nullif(btrim(p_search), '');
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated'
     or not public.can_read_membership_application_review_queue() then
    raise exception using errcode = '42501', message = 'review_queue_access_denied';
  end if;
  if p_status is not null and p_status not in ('submitted','under_review','on_hold') then
    raise exception using errcode = '22023', message = 'review_queue_filter_invalid';
  end if;
  if (p_after_submitted_at is null) <> (p_after_reference is null)
     or p_limit is null or p_limit not between 1 and 51
     or (v_query is not null and length(v_query) > 100) then
    raise exception using errcode = '22023', message = 'review_queue_query_invalid';
  end if;

  return query
  select a.public_reference,
    a.submitted_at,
    a.status,
    nullif(concat_ws(' ',
      nullif(btrim(d.applicant_payload #>> '{identity,firstName}'), ''),
      nullif(btrim(d.applicant_payload #>> '{identity,middleName}'), ''),
      nullif(btrim(d.applicant_payload #>> '{identity,surname}'), '')
    ), '') as applicant_name,
    a.screening_outcome,
    a.resubmitted_from_id is not null as is_resubmission,
    case when exists (
      select 1
      from authorization_private.executive_appointments pro_ap
      join authorization_private.executive_position_permission_ceiling pro_ceiling
        on pro_ceiling.position_code = pro_ap.position_code
       and pro_ceiling.permission_code = 'membership_application.queue.read'
      join authorization_private.executive_permission_grants pro_grant
        on pro_grant.appointment_id = pro_ap.id
       and pro_grant.permission_code = 'membership_application.queue.read'
       and pro_grant.revoked_at is null
       and (pro_grant.expires_at is null or pro_grant.expires_at > clock_timestamp())
      join public.user_accounts pro_account
        on pro_account.id = pro_ap.account_id
       and pro_account.auth_user_id = v_actor
       and pro_account.account_status = 'active'
      join public.members pro_member
        on pro_member.id = pro_account.member_id
       and pro_member.membership_status = 'active'
      where pro_ap.position_code = 'pro'
        and pro_ap.org_unit_id = a.org_unit_id
        and pro_ap.org_unit_type = a.org_unit_type
        and pro_ap.revoked_at is null
        and authorization_private.has_executive_permission(
          'membership_application.queue.read', pro_ap.org_unit_id
        )
    ) then case
      when not a.guidance_consent_required then 'clear'
      when exists (
        select 1
        from membership_private.application_guidance_consent c
        join membership_private.application_guidance_consent_evidence_refs e
          on e.application_id = c.application_id
         and e.decision = 'verified'
         and e.recorded_by_auth_user_id = c.verifier_auth_id
        where c.application_id = a.id and c.status = 'verified'
          and c.verifier_auth_id is not null and c.verified_at is not null
      ) then 'clear'
      else 'blocked'
    end else null end as consent_gate
  from membership_private.applications a
  join membership_private.application_data d on d.application_id = a.id
  where a.status in ('submitted','under_review','on_hold')
    and (p_status is null or a.status = p_status)
    and a.submitted_at is not null
    and a.applicant_auth_id <> v_actor
    and a.org_unit_type = 'parish'
    and authorization_private.has_executive_permission(
      'membership_application.queue.read', a.org_unit_id
    )
    and (p_after_submitted_at is null
      or (a.submitted_at, a.public_reference) < (p_after_submitted_at, p_after_reference))
    and (v_query is null
      or lower(a.public_reference::text) like '%' || lower(v_query) || '%'
      or lower(concat_ws(' ',
        d.applicant_payload #>> '{identity,firstName}',
        d.applicant_payload #>> '{identity,middleName}',
        d.applicant_payload #>> '{identity,surname}'
      )) like '%' || lower(v_query) || '%')
  order by a.submitted_at desc, a.public_reference desc
  limit p_limit;
end;
$$;
alter function public.list_membership_application_review_queue(text,text,timestamptz,uuid,integer) owner to postgres;
revoke all on function public.list_membership_application_review_queue(text,text,timestamptz,uuid,integer)
  from public, anon, service_role;
grant execute on function public.list_membership_application_review_queue(text,text,timestamptz,uuid,integer)
  to authenticated;

create function public.get_membership_application_review_detail(p_application_reference uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_app membership_private.applications%rowtype;
  v_payload jsonb;
  v_is_pro boolean;
  v_consent_gate text;
  v_predecessor_reference uuid;
  v_applicant jsonb;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated'
     or p_application_reference is null then
    return null;
  end if;

  select * into v_app
  from membership_private.applications a
  where a.public_reference = p_application_reference
    and a.status in ('submitted','under_review','on_hold')
    and a.applicant_auth_id <> v_actor
    and a.org_unit_type = 'parish'
    and authorization_private.has_executive_permission(
      'membership_application.details.read', a.org_unit_id
    );
  if not found then return null; end if;

  select d.applicant_payload into v_payload
  from membership_private.application_data d
  where d.application_id = v_app.id;
  if not found then return null; end if;

  -- If a person holds multiple review positions, apply the most restrictive PRO projection.
  select exists (
    select 1
    from authorization_private.executive_appointments ap
    join authorization_private.executive_position_permission_ceiling pro_ceiling
      on pro_ceiling.position_code = ap.position_code
     and pro_ceiling.permission_code = 'membership_application.details.read'
    join authorization_private.executive_permission_grants pro_grant
      on pro_grant.appointment_id = ap.id
     and pro_grant.permission_code = 'membership_application.details.read'
     and pro_grant.revoked_at is null
     and (pro_grant.expires_at is null or pro_grant.expires_at > clock_timestamp())
    join public.user_accounts pro_account
      on pro_account.id = ap.account_id
     and pro_account.auth_user_id = v_actor
     and pro_account.account_status = 'active'
    join public.members pro_member
      on pro_member.id = pro_account.member_id
     and pro_member.membership_status = 'active'
    where ap.position_code = 'pro' and ap.org_unit_id = v_app.org_unit_id
      and ap.org_unit_type = v_app.org_unit_type and ap.revoked_at is null
      and authorization_private.has_executive_permission(
        'membership_application.details.read', ap.org_unit_id
      )
  ) into v_is_pro;

  select prior.public_reference into v_predecessor_reference
  from membership_private.applications prior
  where prior.id = v_app.resubmitted_from_id;

  if not v_app.guidance_consent_required then
    v_consent_gate := 'clear';
  elsif exists (
    select 1
    from membership_private.application_guidance_consent c
    join membership_private.application_guidance_consent_evidence_refs e
      on e.application_id = c.application_id
     and e.decision = 'verified'
     and e.recorded_by_auth_user_id = c.verifier_auth_id
    where c.application_id = v_app.id and c.status = 'verified'
      and c.verifier_auth_id is not null and c.verified_at is not null
  ) then
    v_consent_gate := 'clear';
  else
    v_consent_gate := 'blocked';
  end if;

  -- Build a field allowlist explicitly. Never serialize applicant_payload wholesale.
  v_applicant := pg_catalog.jsonb_build_object(
    'identity', pg_catalog.jsonb_build_object(
      'firstName', v_payload #>> '{identity,firstName}',
      'middleName', v_payload #>> '{identity,middleName}',
      'surname', v_payload #>> '{identity,surname}'
    ),
    'contact', pg_catalog.jsonb_build_object(
      'verifiedEmail', v_payload #>> '{contact,verifiedEmail}',
      'primaryPhone', v_payload #>> '{contact,primaryPhone}'
    ),
    'parishHistory', pg_catalog.jsonb_build_object(
      'currentlyBelongsElsewhere', v_payload #> '{parishHistory,currentlyBelongsElsewhere}',
      'currentParish', case when v_payload #> '{parishHistory,currentParish}' is null
        or v_payload #> '{parishHistory,currentParish}' = 'null'::jsonb then null
        else pg_catalog.jsonb_build_object(
          'name', v_payload #>> '{parishHistory,currentParish,name}',
          'location', v_payload #>> '{parishHistory,currentParish,location}'
        ) end,
      'previouslyBelongedElsewhere', v_payload #> '{parishHistory,previouslyBelongedElsewhere}',
      'previousParish', case when v_payload #> '{parishHistory,previousParish}' is null
        or v_payload #> '{parishHistory,previousParish}' = 'null'::jsonb then null
        else pg_catalog.jsonb_build_object(
          'name', v_payload #>> '{parishHistory,previousParish,name}',
          'location', v_payload #>> '{parishHistory,previousParish,location}'
        ) end,
      'journey', v_payload #>> '{parishHistory,journey}'
    ),
    'occupation', pg_catalog.jsonb_build_object(
      'status', v_payload #>> '{occupation,status}',
      'description', v_payload #>> '{occupation,description}'
    ),
    'societies', case when pg_catalog.jsonb_typeof(v_payload -> 'societies') = 'array'
      then (select coalesce(pg_catalog.jsonb_agg(item.value), '[]'::jsonb)
        from pg_catalog.jsonb_array_elements(v_payload -> 'societies') item(value)
        where pg_catalog.jsonb_typeof(item.value) = 'string')
      else '[]'::jsonb end
  );

  if not v_is_pro then
    v_applicant := v_applicant || pg_catalog.jsonb_build_object(
      'identity', (v_applicant -> 'identity') || pg_catalog.jsonb_build_object(
        'sex', v_payload #>> '{identity,sex}',
        'maritalStatus', v_payload #>> '{identity,maritalStatus}'
      ),
      'addresses', pg_catalog.jsonb_build_object(
        'residential', pg_catalog.jsonb_build_object(
          'street', v_payload #>> '{addresses,residential,street}',
          'area', v_payload #>> '{addresses,residential,area}',
          'city', v_payload #>> '{addresses,residential,city}',
          'state', v_payload #>> '{addresses,residential,state}',
          'country', v_payload #>> '{addresses,residential,country}'
        ),
        'permanentSameAsResidential', v_payload #> '{addresses,permanentSameAsResidential}',
        'permanent', case when v_payload #> '{addresses,permanent}' is null
          or v_payload #> '{addresses,permanent}' = 'null'::jsonb then null
          else pg_catalog.jsonb_build_object(
            'street', v_payload #>> '{addresses,permanent,street}',
            'area', v_payload #>> '{addresses,permanent,area}',
            'city', v_payload #>> '{addresses,permanent,city}',
            'state', v_payload #>> '{addresses,permanent,state}',
            'country', v_payload #>> '{addresses,permanent,country}'
          ) end
      ),
      'sacraments', pg_catalog.jsonb_build_object(
        'baptism', case when v_payload #> '{sacraments,baptism}' is null
          or v_payload #> '{sacraments,baptism}' = 'null'::jsonb then null
          else pg_catalog.jsonb_build_object(
            'status', v_payload #>> '{sacraments,baptism,status}',
            'date', v_payload #>> '{sacraments,baptism,date}',
            'place', v_payload #>> '{sacraments,baptism,place}'
          ) end,
        'firstHolyCommunion', case when v_payload #> '{sacraments,firstHolyCommunion}' is null
          or v_payload #> '{sacraments,firstHolyCommunion}' = 'null'::jsonb then null
          else pg_catalog.jsonb_build_object(
            'status', v_payload #>> '{sacraments,firstHolyCommunion,status}',
            'date', v_payload #>> '{sacraments,firstHolyCommunion,date}',
            'place', v_payload #>> '{sacraments,firstHolyCommunion,place}'
          ) end,
        'confirmation', case when v_payload #> '{sacraments,confirmation}' is null
          or v_payload #> '{sacraments,confirmation}' = 'null'::jsonb then null
          else pg_catalog.jsonb_build_object(
            'status', v_payload #>> '{sacraments,confirmation,status}',
            'date', v_payload #>> '{sacraments,confirmation,date}',
            'place', v_payload #>> '{sacraments,confirmation,place}'
          ) end,
        'matrimony', case when v_payload #> '{sacraments,matrimony}' is null
          or v_payload #> '{sacraments,matrimony}' = 'null'::jsonb then null
          else pg_catalog.jsonb_build_object(
            'status', v_payload #>> '{sacraments,matrimony,status}',
            'date', v_payload #>> '{sacraments,matrimony,date}',
            'place', v_payload #>> '{sacraments,matrimony,place}'
          ) end
      )
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'applicationReference', v_app.public_reference,
    'status', v_app.status,
    'submittedAt', v_app.submitted_at,
    'screeningOutcome', v_app.screening_outcome,
    'isResubmission', v_app.resubmitted_from_id is not null,
    'resubmittedFromReference', v_predecessor_reference,
    'consentGate', case when v_is_pro then v_consent_gate else null end,
    'applicant', v_applicant
  );
end;
$$;
alter function public.get_membership_application_review_detail(uuid) owner to postgres;
revoke all on function public.get_membership_application_review_detail(uuid) from public, anon, service_role;
grant execute on function public.get_membership_application_review_detail(uuid) to authenticated;

comment on function public.can_read_membership_application_review_queue() is
  'Self-only UI hint. Queue and detail RPCs independently enforce current database authorization.';
comment on function public.list_membership_application_review_queue(text,text,timestamptz,uuid,integer) is
  'Permission-scoped keyset-paginated queue. Returns public references and minimum metadata only; consent_gate is PRO-only and status-only.';
comment on function public.get_membership_application_review_detail(uuid) is
  'Returns an allowlisted ordinary detail projection by public reference, enforcing detail permission, persisted parish scope, and self-review denial. No DOB, consent evidence, safeguarding, audit, or internal IDs.';
