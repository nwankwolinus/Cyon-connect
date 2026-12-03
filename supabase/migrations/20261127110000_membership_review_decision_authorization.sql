-- Sprint 3.5: protect decision replays with current authorization and provide
-- a server-side reference resolver for the existing public-reference review UI.

create or replace function public.record_membership_application_screening(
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
  select * into v_app from membership_private.applications where id = p_application_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'application_not_found'; end if;
  if v_app.applicant_auth_id = v_actor then
    raise exception using errcode = '42501', message = 'self_review_denied';
  end if;
  if exists (select 1 from membership_private.application_review_recusals r
      where r.application_id = v_app.id and r.reviewer_auth_id = v_actor) then
    raise exception using errcode = '42501', message = 'reviewer_recused_from_application';
  end if;
  if not authorization_private.lock_executive_permission('membership_application.details.read', v_app.org_unit_id)
     or not (authorization_private.lock_executive_permission('membership_application.approve', v_app.org_unit_id)
          or authorization_private.lock_executive_permission('membership_application.reject', v_app.org_unit_id)) then
    raise exception using errcode = '42501', message = 'application_screening_denied';
  end if;
  select * into v_old from membership_private.application_screening_history where operation_id = p_operation_id;
  if found then
    if v_old.reviewer_auth_id <> v_actor or v_old.payload_digest <> v_digest then
      raise exception using errcode = '23505', message = 'screening_operation_conflict';
    end if;
    return v_old.id;
  end if;
  if v_app.status not in ('submitted', 'under_review', 'on_hold') then
    raise exception using errcode = '40001', message = 'application_not_reviewable';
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
alter function public.record_membership_application_screening(uuid,text,text,text,uuid) owner to postgres;
revoke all on function public.record_membership_application_screening(uuid,text,text,text,uuid) from public, anon, service_role;
grant execute on function public.record_membership_application_screening(uuid,text,text,text,uuid) to authenticated;

-- Replace the protected eligibility wrapper with the same signature/logic, adding
-- current actor, parish, recusal and action checks before any idempotent replay.
-- The decision implementation and signed age/consent assertion remain unchanged.

create or replace function public.decide_membership_application(
  p_application_id uuid, p_decision text, p_member_resolution text,
  p_existing_member_id uuid, p_rationale text, p_evidence_reference text,
  p_operation_id uuid, p_eligibility_assertion text default null
)
returns table(decision_id uuid, member_id uuid, was_replay boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid(); v_payload text; v_signature text; v_key text;
  v_claims jsonb; v_expected bytea; v_supplied_signature bytea;
  v_token_hash text; v_app membership_private.applications%rowtype;
  v_dob_hash text; v_consent_hash text; v_existing membership_private.application_eligibility_assertions%rowtype;
  v_result record;
begin
  if v_actor is null or p_application_id is null or p_decision not in ('approved','rejected') then
    raise exception using errcode = '42501', message = 'application_decision_denied';
  end if;
  select * into v_app from membership_private.applications where id = p_application_id for update;
  if not found or v_app.applicant_auth_id = v_actor then
    raise exception using errcode = '42501', message = 'application_decision_denied';
  end if;
  if exists (select 1 from membership_private.application_review_recusals r
      where r.application_id = v_app.id and r.reviewer_auth_id = v_actor) then
    raise exception using errcode = '42501', message = 'reviewer_recused_from_application';
  end if;
  if not authorization_private.lock_executive_permission('membership_application.details.read', v_app.org_unit_id)
     or not authorization_private.lock_executive_permission(
       case when p_decision = 'approved' then 'membership_application.approve' else 'membership_application.reject' end,
       v_app.org_unit_id
     ) then
    raise exception using errcode = '42501', message = 'application_decision_denied';
  end if;
  if p_decision = 'approved' then
    -- Exact idempotent retries after a committed approval do not need a fresh
    -- eligibility token. The internal operation ledger verifies actor and payload;
    -- any new approval without an assertion still fails in the status trigger.
    if p_eligibility_assertion is null then
      return query select * from public.decide_membership_application_internal(
        p_application_id,p_decision,p_member_resolution,p_existing_member_id,
        p_rationale,p_evidence_reference,p_operation_id
      );
      return;
    end if;
    if length(p_eligibility_assertion) > 4096
       or length(p_eligibility_assertion) < 64 then
      raise exception using errcode = '23514', message = 'eligibility_assertion_unavailable';
    end if;
    v_payload := split_part(p_eligibility_assertion, '.', 1);
    v_signature := split_part(p_eligibility_assertion, '.', 2);
    if v_payload = '' or v_signature = '' or split_part(p_eligibility_assertion, '.', 3) <> '' then
      raise exception using errcode = '23514', message = 'eligibility_assertion_invalid';
    end if;
    select decrypted_secret into v_key from vault.decrypted_secrets
      where name = 'cyon-approval-eligibility-hmac-key';
    if v_key is null or length(v_key) < 44 then
      raise exception using errcode = '55000', message = 'eligibility_signing_key_unavailable';
    end if;
    begin
      v_expected := extensions.hmac(convert_to(v_payload, 'UTF8'), decode(v_key, 'base64'), 'sha256');
      v_supplied_signature := membership_private.decode_base64url(v_signature);
      if octet_length(v_supplied_signature) <> 32
         or (select sum(get_byte(v_supplied_signature, i) # get_byte(v_expected, i))
             from generate_series(0, 31) i) <> 0 then
        raise exception 'bad_signature';
      end if;
      v_claims := convert_from(membership_private.decode_base64url(v_payload), 'UTF8')::jsonb;
    exception when others then
      raise exception using errcode = '23514', message = 'eligibility_assertion_invalid';
    end;
    select * into v_app from membership_private.applications where id = p_application_id for update;
    if not found or v_actor is null or v_app.applicant_auth_id = v_actor then
      raise exception using errcode = '40001', message = 'application_not_decidable';
    end if;
    perform 1 from membership_private.application_guidance_consent c
      where c.application_id = v_app.id for update;
    if exists (select 1 from membership_private.application_review_recusals r
        where r.application_id = v_app.id and r.reviewer_auth_id = v_actor) then
      raise exception using errcode = '42501', message = 'reviewer_recused_from_application';
    end if;
    if not authorization_private.lock_executive_permission('membership_application.details.read', v_app.org_unit_id)
       or not authorization_private.lock_executive_permission('membership_application.approve', v_app.org_unit_id) then
      raise exception using errcode = '42501', message = 'application_decision_denied';
    end if;
    select encode(extensions.digest(d.dob_envelope, 'sha256'), 'hex'), d.kms_key_version
      into v_dob_hash, v_key from membership_private.application_data d where d.application_id = v_app.id;
    v_consent_hash := membership_private.application_consent_snapshot_sha256(v_app.id);
    if v_dob_hash is null or v_key is null
       or coalesce(v_claims ->> 'v','') <> '1'
       or coalesce(v_claims ->> 'applicationId','') <> v_app.id::text
       or coalesce(v_claims ->> 'reviewerAuthId','') <> v_actor::text
       or coalesce(v_claims ->> 'operationId','') <> p_operation_id::text
       or coalesce(v_claims ->> 'dobSha256','') !~ '^[0-9a-f]{64}$'
       or coalesce(v_claims ->> 'keyVersion','') = ''
       or coalesce(v_claims ->> 'consentSha256','') !~ '^[0-9a-f]{64}$'
       or coalesce(v_claims ->> 'evaluatedOn','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or coalesce(v_claims ->> 'issuedAt','') !~ '^[0-9]{10,12}$'
       or coalesce(v_claims ->> 'expiresAt','') !~ '^[0-9]{10,12}$'
       or coalesce(v_claims ->> 'nonce','') !~ '^[0-9a-f]{32}$'
       or coalesce(v_claims ->> 'ageBand','') not in ('under16','minor','adult')
       or v_claims ->> 'applicationId' is distinct from v_app.id::text
       or v_claims ->> 'reviewerAuthId' is distinct from v_actor::text
       or v_claims ->> 'operationId' is distinct from p_operation_id::text
       or v_claims ->> 'dobSha256' is distinct from v_dob_hash
       or v_claims ->> 'keyVersion' is distinct from v_key
       or v_claims ->> 'consentSha256' is distinct from v_consent_hash
       or v_claims ->> 'evaluatedOn' is distinct from ((clock_timestamp() at time zone 'Africa/Lagos')::date)::text
       or (v_claims ->> 'expiresAt')::bigint <= extract(epoch from clock_timestamp())::bigint
       or (v_claims ->> 'issuedAt')::bigint > extract(epoch from clock_timestamp())::bigint + 10
       or (v_claims ->> 'expiresAt')::bigint - (v_claims ->> 'issuedAt')::bigint not between 1 and 60
       then
      raise exception using errcode = '23514', message = 'eligibility_assertion_mismatch';
    end if;
    v_token_hash := encode(extensions.digest(convert_to(p_eligibility_assertion,'UTF8'),'sha256'),'hex');
    select * into v_existing from membership_private.application_eligibility_assertions x
      where x.operation_id = p_operation_id;
    if found then
      if v_existing.application_id <> v_app.id or v_existing.reviewer_auth_id <> v_actor
         or v_existing.token_sha256 <> v_token_hash then
        raise exception using errcode = '23505', message = 'eligibility_assertion_replay';
      end if;
      -- Exact retry of a completed operation: the original signed assertion is replay-safe.
      return query select * from public.decide_membership_application_internal(
        p_application_id,p_decision,p_member_resolution,p_existing_member_id,
        p_rationale,p_evidence_reference,p_operation_id
      );
      return;
    end if;
    if v_app.status not in ('submitted','under_review','on_hold') then
      raise exception using errcode = '40001', message = 'application_not_decidable';
    end if;
    if exists (select 1 from membership_private.application_eligibility_assertions x
      where x.nonce = v_claims ->> 'nonce') then
      raise exception using errcode = '23505', message = 'eligibility_assertion_replay';
    end if;
    insert into membership_private.application_eligibility_assertions(
      application_id, reviewer_auth_id, operation_id, nonce, token_sha256,
      dob_sha256, key_version, consent_sha256, age_band, evaluated_on,
      expires_at, transaction_id
    ) values (
      v_app.id, v_actor, p_operation_id, v_claims ->> 'nonce', v_token_hash,
      v_dob_hash, v_key, v_consent_hash, v_claims ->> 'ageBand',
      (v_claims ->> 'evaluatedOn')::date,
      to_timestamp((v_claims ->> 'expiresAt')::bigint), txid_current()
    );
  elsif p_decision = 'rejected' and p_eligibility_assertion is not null then
    raise exception using errcode = '22023', message = 'eligibility_assertion_not_applicable';
  end if;
  return query select * from public.decide_membership_application_internal(
    p_application_id,p_decision,p_member_resolution,p_existing_member_id,
    p_rationale,p_evidence_reference,p_operation_id
  );
end;
$$;
create function authorization_private.has_executive_permission_for_actor(
  p_actor_auth_id uuid, p_permission text, p_scope uuid
)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_actor_auth_id is not null and exists (
    select 1 from public.user_accounts ua
    join public.members m on m.id = ua.member_id and m.membership_status = 'active'
    join authorization_private.executive_appointments ap
      on ap.account_id = ua.id and ap.org_unit_id = p_scope and ap.revoked_at is null
    join authorization_private.executive_position_permission_ceiling ceiling
      on ceiling.position_code = ap.position_code and ceiling.permission_code = p_permission
    join authorization_private.executive_permission_grants g
      on g.appointment_id = ap.id and g.permission_code = p_permission and g.revoked_at is null
      and (g.expires_at is null or g.expires_at > clock_timestamp())
    where ua.auth_user_id = p_actor_auth_id and ua.account_status = 'active'
      and ap.org_unit_type = 'parish' and ap.org_unit_id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
  )
$$;
alter function authorization_private.has_executive_permission_for_actor(uuid,text,uuid) owner to postgres;
revoke all on function authorization_private.has_executive_permission_for_actor(uuid,text,uuid) from public, anon, authenticated, service_role;

create function authorization_private.lock_executive_permission_for_actor(
  p_actor_auth_id uuid, p_permission text, p_scope uuid
)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_actor_auth_id is null then return false; end if;
  perform 1 from public.user_accounts ua
  join public.members m on m.id = ua.member_id and m.membership_status = 'active'
  join authorization_private.executive_appointments ap
    on ap.account_id = ua.id and ap.org_unit_id = p_scope and ap.revoked_at is null
  join authorization_private.executive_position_permission_ceiling ceiling
    on ceiling.position_code = ap.position_code and ceiling.permission_code = p_permission
  join authorization_private.executive_permission_grants g
    on g.appointment_id = ap.id and g.permission_code = p_permission and g.revoked_at is null
    and (g.expires_at is null or g.expires_at > clock_timestamp())
  where ua.auth_user_id = p_actor_auth_id and ua.account_status = 'active'
    and ap.org_unit_type = 'parish' and ap.org_unit_id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
  for share of ap, g;
  return found;
end;
$$;
alter function authorization_private.lock_executive_permission_for_actor(uuid,text,uuid) owner to postgres;
revoke all on function authorization_private.lock_executive_permission_for_actor(uuid,text,uuid) from public, anon, authenticated, service_role;

create function public.resolve_membership_application_decision_target(
  p_application_reference uuid, p_decision text, p_actor_auth_id uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_app membership_private.applications%rowtype;
  v_permission text;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_actor_auth_id is null or p_application_reference is null
     or p_decision not in ('approved', 'rejected', 'screening') then
    raise exception using errcode = '42501', message = 'application_decision_denied';
  end if;
  select * into v_app from membership_private.applications
    where public_reference = p_application_reference;
  if not found or v_app.org_unit_type <> 'parish' or v_app.applicant_auth_id = p_actor_auth_id then
    raise exception using errcode = '42501', message = 'application_decision_denied';
  end if;
  if exists (select 1 from membership_private.application_review_recusals r
      where r.application_id = v_app.id and r.reviewer_auth_id = p_actor_auth_id) then
    raise exception using errcode = '42501', message = 'application_decision_denied';
  end if;
  v_permission := case p_decision
    when 'approved' then 'membership_application.approve'
    when 'rejected' then 'membership_application.reject'
    else null
  end;
  if not authorization_private.has_executive_permission_for_actor(p_actor_auth_id, 'membership_application.details.read', v_app.org_unit_id)
     or (v_permission is not null and not authorization_private.has_executive_permission_for_actor(p_actor_auth_id, v_permission, v_app.org_unit_id))
     or (p_decision = 'screening' and not (
       authorization_private.has_executive_permission_for_actor(p_actor_auth_id, 'membership_application.approve', v_app.org_unit_id)
       or authorization_private.has_executive_permission_for_actor(p_actor_auth_id, 'membership_application.reject', v_app.org_unit_id)
     )) then
    raise exception using errcode = '42501', message = 'application_decision_denied';
  end if;
  return v_app.id;
end;
$$;
alter function public.resolve_membership_application_decision_target(uuid,text,uuid) owner to postgres;
revoke all on function public.resolve_membership_application_decision_target(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.resolve_membership_application_decision_target(uuid,text,uuid) to service_role;
comment on function public.resolve_membership_application_decision_target(uuid,text,uuid) is
  'Service-only server lookup from public reference to internal application ID after actor, action, parish, account, grant, self-review and recusal checks.';

create or replace function public.read_application_eligibility_material(
  p_application_id uuid, p_reviewer_auth_id uuid
)
returns table (
  applicant_auth_id uuid, org_unit_id uuid, application_status text,
  dob_envelope bytea, kms_key_version text, consent_sha256 text
)
language plpgsql security definer set search_path = '' as $$
declare v_app membership_private.applications%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_application_id is null or p_reviewer_auth_id is null then
    raise exception using errcode = '42501', message = 'eligibility_material_unavailable';
  end if;
  select * into v_app from membership_private.applications a where a.id = p_application_id;
  if not found or v_app.applicant_auth_id = p_reviewer_auth_id or v_app.org_unit_type <> 'parish'
     or v_app.status not in ('submitted','under_review','on_hold')
     or exists (select 1 from membership_private.application_review_recusals r
       where r.application_id = v_app.id and r.reviewer_auth_id = p_reviewer_auth_id)
     or not authorization_private.lock_executive_permission_for_actor(
       p_reviewer_auth_id, 'membership_application.details.read', v_app.org_unit_id
     )
     or not authorization_private.lock_executive_permission_for_actor(
       p_reviewer_auth_id, 'membership_application.approve', v_app.org_unit_id
     ) then
    raise exception using errcode = '42501', message = 'eligibility_material_unavailable';
  end if;
  return query
  select a.applicant_auth_id, a.org_unit_id, a.status, d.dob_envelope, d.kms_key_version,
    membership_private.application_consent_snapshot_sha256(a.id)
  from membership_private.applications a
  join membership_private.application_data d on d.application_id = a.id
  where a.id = v_app.id;
end;
$$;
alter function public.read_application_eligibility_material(uuid,uuid) owner to postgres;
revoke all on function public.read_application_eligibility_material(uuid,uuid) from public, anon, authenticated;
grant execute on function public.read_application_eligibility_material(uuid,uuid) to service_role;
comment on function public.read_application_eligibility_material(uuid,uuid) is
  'Service-only minimal encrypted eligibility material, requiring current server-verified reviewer approval authority and exact parish scope; final decision rechecks authority.';

-- Preserve parish scope on existing and future application audit records.
alter table membership_private.security_audit_events
  add column target_org_unit_id uuid references public.org_units(id) on delete restrict;
create function membership_private.set_security_audit_application_scope()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.target_application_id is not null then
    select a.org_unit_id into new.target_org_unit_id
      from membership_private.applications a where a.id = new.target_application_id;
    if new.target_org_unit_id is null then
      raise exception using errcode = '23503', message = 'security_audit_application_missing';
    end if;
  end if;
  return new;
end;
$$;
create trigger security_audit_application_scope
  before insert on membership_private.security_audit_events
  for each row execute function membership_private.set_security_audit_application_scope();
alter function membership_private.set_security_audit_application_scope() owner to postgres;
revoke all on function membership_private.set_security_audit_application_scope() from public, anon, authenticated, service_role;

-- Failed decision transactions roll back their own audit writes. This narrowly
-- scoped service-only recorder is called by the server after an authenticated
-- operation fails, and stores only a constrained failure category.
alter table membership_private.security_audit_events
  add constraint security_audit_failure_category_ck check (
    failure_category is null or failure_category in (
      'authorization_denied', 'eligibility_failed', 'consent_failed', 'invalid_state',
      'concurrency_conflict', 'duplicate_operation', 'transaction_failed', 'request_invalid'
    )
  );
create unique index security_audit_review_failure_operation_idx
  on membership_private.security_audit_events(correlation_id, action)
  where correlation_id is not null and outcome in ('denied', 'failed');
create function public.record_membership_review_failure(
  p_actor_auth_id uuid,
  p_application_reference uuid,
  p_action text,
  p_failure_category text,
  p_operation_id uuid
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_application_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_actor_auth_id is null or p_operation_id is null or p_action is null or p_failure_category is null
     or p_action not in ('membership_application.approved', 'membership_application.rejected', 'membership_application.screening.record')
     or p_failure_category not in (
       'authorization_denied', 'eligibility_failed', 'consent_failed', 'invalid_state',
       'concurrency_conflict', 'duplicate_operation', 'transaction_failed', 'request_invalid'
     ) then
    raise exception using errcode = '42501', message = 'review_failure_audit_denied';
  end if;
  select a.id into v_application_id from membership_private.applications a
    where a.public_reference = p_application_reference;
  insert into membership_private.security_audit_events(
    actor_kind, actor_auth_id, target_application_id, action, outcome, failure_category, correlation_id
  ) values (
    'authenticated_user', p_actor_auth_id, v_application_id, p_action,
    case when p_failure_category = 'authorization_denied' then 'denied' else 'failed' end,
    p_failure_category, p_operation_id
  );
end;
$$;
alter function public.record_membership_review_failure(uuid,uuid,text,text,uuid) owner to postgres;
revoke all on function public.record_membership_review_failure(uuid,uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function public.record_membership_review_failure(uuid,uuid,text,text,uuid) to service_role;
comment on function public.record_membership_review_failure(uuid,uuid,text,text,uuid) is
  'Server-only append path for authenticated membership-review failures; stores bounded reason codes and resolves scope from the persisted application.';

-- Keep a read-only final status available after a successful decision so the
-- existing review page can confirm the committed state. Queue results stay open-only.
create or replace function public.get_membership_application_review_detail(p_application_reference uuid)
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
    and a.status in ('submitted','under_review','on_hold','approved','rejected')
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
comment on function public.get_membership_application_review_detail(uuid) is
  'Returns an allowlisted ordinary detail projection for reviewable applications and terminal approved/rejected results, enforcing current detail permission, exact parish scope, and self-review denial. Never returns DOB, consent evidence, safeguarding, audit, or internal IDs.';

create function public.read_membership_application_review_audit(p_application_reference uuid)
returns table(
  actor_auth_id uuid, action text, outcome text, failure_category text,
  occurred_at timestamptz, correlation_id uuid
)
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_app membership_private.applications%rowtype;
begin
  if v_actor is null or coalesce(auth.role(), '') <> 'authenticated' or p_application_reference is null then
    raise exception using errcode = '42501', message = 'membership_review_audit_denied';
  end if;
  select * into v_app from membership_private.applications a
    where a.public_reference = p_application_reference;
  if not found or v_app.applicant_auth_id = v_actor or v_app.org_unit_type <> 'parish'
     or not authorization_private.lock_executive_permission('membership_review_security_audit.read', v_app.org_unit_id) then
    raise exception using errcode = '42501', message = 'membership_review_audit_denied';
  end if;
  insert into authorization_private.authorization_audit(
    actor_auth_user_id, actor_reference, action_code, resource_id, scope_id, outcome
  ) values (v_actor, 'authenticated-authorized-operation', 'membership_review_security_audit.read', v_app.id, v_app.org_unit_id, 'allowed');
  return query
  select e.actor_auth_id, e.action, e.outcome, e.failure_category, e.occurred_at, e.correlation_id
  from membership_private.security_audit_events e
  where e.target_application_id = v_app.id and e.target_org_unit_id = v_app.org_unit_id
  order by e.occurred_at, e.id;
end;
$$;
alter function public.read_membership_application_review_audit(uuid) owner to postgres;
revoke all on function public.read_membership_application_review_audit(uuid) from public, anon, service_role;
grant execute on function public.read_membership_application_review_audit(uuid) to authenticated;
comment on function public.read_membership_application_review_audit(uuid) is
  'Returns metadata-only review security events for one application to an authorized Technical Director or President in exact parish scope. No audit UI or applicant payload is exposed.';
