-- Applicant-owned withdrawal and withdrawn predecessor support.
create table membership_private.application_withdrawal_operations (
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null unique,
  application_id uuid not null references membership_private.applications(id) on delete restrict,
  applicant_auth_id uuid not null references auth.users(id) on delete restrict,
  request_digest bytea not null check (octet_length(request_digest) = 32),
  resulting_status text not null check (resulting_status = 'withdrawn'),
  created_at timestamptz not null default clock_timestamp(),
  unique (applicant_auth_id, application_id, operation_id)
);
alter table membership_private.application_withdrawal_operations enable row level security;
alter table membership_private.application_withdrawal_operations force row level security;
revoke all on membership_private.application_withdrawal_operations from public, anon, authenticated, service_role;

create function public.withdraw_my_membership_application(p_application_reference uuid, p_operation_id uuid)
returns table(application_id uuid, application_status text, was_replay boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_app membership_private.applications%rowtype;
  v_prior membership_private.application_withdrawal_operations%rowtype;
  v_digest bytea;
  v_correlation uuid := p_operation_id;
begin
  if coalesce(auth.role(), '') <> 'authenticated' or v_actor is null then
    raise exception using errcode='42501', message='withdrawal_not_authorized';
  end if;
  if p_application_reference is null or p_operation_id is null then
    raise exception using errcode='22023', message='withdrawal_request_invalid';
  end if;
  v_digest := extensions.digest(convert_to(pg_catalog.jsonb_build_array(v_actor, p_application_reference, 'withdrawn')::text, 'UTF8'), 'sha256');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into v_prior from membership_private.application_withdrawal_operations o where o.operation_id=p_operation_id;
  if found then
    if v_prior.applicant_auth_id <> v_actor or v_prior.request_digest <> v_digest then
      raise exception using errcode='23505', message='withdrawal_operation_conflict';
    end if;
    return query select v_prior.application_id, v_prior.resulting_status, true;
    return;
  end if;
  select a.* into v_app from membership_private.applications a
    where a.public_reference=p_application_reference and a.applicant_auth_id=v_actor
      and a.org_unit_type='parish'
      and exists (select 1 from public.org_units o where o.id=a.org_unit_id and o.unit_type='parish' and o.name='SS Joachim and Anne Catholic Church, Ijegun')
    for update;
  if not found then raise exception using errcode='P0002', message='withdrawal_application_unavailable'; end if;
  if v_app.status not in ('submitted','under_review') then
    raise exception using errcode='23514', message='withdrawal_state_conflict';
  end if;
  update membership_private.applications set status='withdrawn', updated_at=clock_timestamp() where id=v_app.id;
  insert into membership_private.application_history(application_id,actor_kind,actor_auth_id,action,previous_status,resulting_status,correlation_id)
    values(v_app.id,'authenticated_user',v_actor,'applicant_withdrew',v_app.status,'withdrawn',v_correlation);
  insert into membership_private.security_audit_events(actor_kind,actor_auth_id,target_application_id,action,outcome,correlation_id)
    values('authenticated_user',v_actor,v_app.id,'membership_application.withdraw','succeeded',v_correlation);
  insert into membership_private.application_withdrawal_operations(operation_id,application_id,applicant_auth_id,request_digest,resulting_status)
    values(p_operation_id,v_app.id,v_actor,v_digest,'withdrawn');
  return query select v_app.id,'withdrawn'::text,false;
end;
$$;
alter function public.withdraw_my_membership_application(uuid,uuid) owner to postgres;
revoke all on function public.withdraw_my_membership_application(uuid,uuid) from public, anon, service_role;
grant execute on function public.withdraw_my_membership_application(uuid,uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.submit_membership_application(
  p_applicant_auth_id uuid,
  p_org_unit_id uuid,
  p_applicant_payload jsonb,
  p_idempotency_key_digest bytea,
  p_payload_digest bytea,
  p_correlation_id uuid,
  p_passport_photo_id uuid,
  p_passport_photo_verified boolean
)
RETURNS TABLE(
  application_id uuid,
  application_reference uuid,
  application_status text,
  was_replay boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_application_id uuid;
  v_reference uuid;
  v_submitted_at timestamptz := clock_timestamp();
  v_existing_payload_digest bytea;
  v_existing_application_id uuid;
  v_existing_reference uuid;
  v_predecessor_id uuid;
  v_draft_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'submission_not_authorized';
  end if;

  if p_applicant_auth_id is null or p_org_unit_id is null or p_correlation_id is null
     or p_idempotency_key_digest is null or octet_length(p_idempotency_key_digest) <> 32
     or p_payload_digest is null or octet_length(p_payload_digest) <> 32
     or p_passport_photo_id is null or p_passport_photo_verified is null
     or jsonb_typeof(p_applicant_payload) <> 'object'
     or membership_private.payload_contains_dob_key(p_applicant_payload) then
    raise exception using errcode = '22023', message = 'submission_payload_invalid';
  end if;

  if not exists (
    select 1 from auth.users u
    where u.id=p_applicant_auth_id
      and u.email_confirmed_at is not null
  ) then
    raise exception using errcode = '42501', message = 'verified_applicant_required';
  end if;

  if not exists (
    select 1 from public.org_units o
    where o.id=p_org_unit_id
      and o.unit_type='parish'
      and o.name='SS Joachim and Anne Catholic Church, Ijegun'
  ) then
    raise exception using errcode = '23503', message = 'operational_parish_unavailable';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    p_applicant_auth_id::text || ':membership_application.submit:' ||
    encode(p_idempotency_key_digest, 'hex'), 0));

  select i.payload_digest, i.application_id, a.public_reference
  into v_existing_payload_digest, v_existing_application_id, v_existing_reference
  from membership_private.submission_idempotency i
  join membership_private.applications a on a.id=i.application_id
  where i.applicant_auth_id=p_applicant_auth_id
    and i.operation='membership_application.submit'
    and i.key_digest=p_idempotency_key_digest;

  if found then
    if v_existing_payload_digest <> p_payload_digest then
      raise exception using errcode='22023', message='idempotency_payload_conflict';
    end if;

    return query select
      v_existing_application_id,
      v_existing_reference,
      'submitted'::text,
      true;
    return;
  end if;

  if not p_passport_photo_verified then
    raise exception using errcode='23514', message='valid_applicant_photo_required';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      p_applicant_auth_id::text || ':membership_application.draft', 0
    )
  );

  select d.id into v_draft_id
  from membership_private.application_drafts d
  join membership_private.application_photos p
    on p.id=d.passport_photo_id
  where d.applicant_auth_id=p_applicant_auth_id
    and d.org_unit_id=p_org_unit_id
    and d.expires_at > clock_timestamp()
    and d.passport_photo_id=p_passport_photo_id
    and p.applicant_auth_id=p_applicant_auth_id
    and p.draft_id=d.id
    and p.state='draft'
    and p.verified_at is not null
  for update of d,p;

  if not found then
    raise exception using errcode='23514', message='valid_applicant_photo_required';
  end if;

  select a.id into v_predecessor_id
  from membership_private.applications a
  where a.applicant_auth_id=p_applicant_auth_id
    and a.status in ('rejected', 'withdrawn')
  order by a.submitted_at desc, a.created_at desc
  limit 1;

  insert into membership_private.applications
    (applicant_auth_id,org_unit_id,org_unit_type,status,screening_outcome,resubmitted_from_id,submitted_at)
  values
    (p_applicant_auth_id,p_org_unit_id,'parish','submitted','inconclusive',v_predecessor_id,v_submitted_at)
  returning id,public_reference into v_application_id,v_reference;

  insert into membership_private.application_data
    (application_id,applicant_payload,dob_envelope,kms_key_version,passport_photo_id)
  values
    (v_application_id,p_applicant_payload,null,null,p_passport_photo_id);

  if not exists (
    select 1 from membership_private.application_photos p
    where p.id=p_passport_photo_id
      and p.applicant_auth_id=p_applicant_auth_id
      and p.application_id=v_application_id
      and p.state='attached'
  ) then
    raise exception using errcode='23514', message='valid_applicant_photo_required';
  end if;

  insert into membership_private.application_history
    (application_id,actor_kind,actor_auth_id,action,previous_status,resulting_status,correlation_id)
  values
    (v_application_id,'authenticated_user',p_applicant_auth_id,'submitted',null,'submitted',p_correlation_id);

  insert into membership_private.security_audit_events
    (actor_kind,actor_auth_id,target_application_id,action,outcome,correlation_id)
  values
    ('authenticated_user',p_applicant_auth_id,v_application_id,'membership_application.submit','succeeded',p_correlation_id);

  insert into membership_private.submission_idempotency
    (applicant_auth_id,operation,key_digest,payload_digest,application_id)
  values
    (p_applicant_auth_id,'membership_application.submit',p_idempotency_key_digest,p_payload_digest,v_application_id);

  return query select v_application_id,v_reference,'submitted'::text,false;
end;
$function$;
