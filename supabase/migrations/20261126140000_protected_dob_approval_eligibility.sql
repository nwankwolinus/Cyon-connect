-- Stage 3.4C.5: protected DOB envelope persistence and commit-time eligibility assertion.
-- Hosted KMS/Vault values are provisioned separately; absent material fails closed.

create function membership_private.guard_application_dob_envelope_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.dob_envelope is not null or old.kms_key_version is not null
     or new.applicant_payload is distinct from old.applicant_payload
     or new.passport_photo_id is distinct from old.passport_photo_id then
    raise exception using errcode = '23514', message = 'application_dob_immutable';
  end if;
  if new.dob_envelope is null or new.kms_key_version is null
     or octet_length(new.dob_envelope) < 32 or length(btrim(new.kms_key_version)) not between 1 and 200 then
    raise exception using errcode = '23514', message = 'application_dob_envelope_invalid';
  end if;
  return new;
end;
$$;
create trigger application_data_dob_fill_once
  before update of dob_envelope, kms_key_version on membership_private.application_data
  for each row execute function membership_private.guard_application_dob_envelope_update();
revoke all on function membership_private.guard_application_dob_envelope_update() from public, anon, authenticated, service_role;

-- Replace the seven-argument approval entry point. Keeping both overloads would make
-- PostgREST and positional SQL calls ambiguous and could leave an unguarded path.
alter function public.decide_membership_application(uuid,text,text,uuid,text,text,uuid)
  rename to decide_membership_application_internal;
revoke all on function public.decide_membership_application_internal(uuid,text,text,uuid,text,text,uuid)
  from public, anon, authenticated, service_role;

create function public.submit_membership_application_with_protected_dob(
  p_applicant_auth_id uuid, p_org_unit_id uuid, p_applicant_payload jsonb,
  p_idempotency_key_digest bytea, p_payload_digest bytea, p_correlation_id uuid,
  p_passport_photo_id uuid, p_passport_photo_verified boolean,
  p_guidance_consent_required boolean, p_dob_envelope bytea, p_dob_key_version text
)
returns table (application_id uuid, application_reference uuid, application_status text, was_replay boolean)
language plpgsql security definer set search_path = '' as $$
declare v_result record; v_envelope jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_dob_envelope is null
     or octet_length(p_dob_envelope) < 32 or p_dob_key_version is null
     or length(btrim(p_dob_key_version)) not between 1 and 200 then
    raise exception using errcode = '42501', message = 'submission_not_authorized';
  end if;
  begin
    v_envelope := convert_from(p_dob_envelope, 'UTF8')::jsonb;
  exception when others then
    raise exception using errcode = '22023', message = 'submission_protected_data_invalid';
  end;
  if v_envelope ->> 'v' <> '1' or v_envelope ->> 'alg' <> 'A256GCM'
     or v_envelope ->> 'keyId' is distinct from p_dob_key_version
     or jsonb_typeof(v_envelope -> 'wrappedDek') <> 'object'
     or length(coalesce(v_envelope ->> 'nonce','')) < 8
     or length(coalesce(v_envelope ->> 'ciphertext','')) < 1
     or length(coalesce(v_envelope ->> 'tag','')) < 8 then
    raise exception using errcode = '22023', message = 'submission_protected_data_invalid';
  end if;
  select * into v_result from public.submit_membership_application_with_consent(
    p_applicant_auth_id, p_org_unit_id, p_applicant_payload, p_idempotency_key_digest,
    p_payload_digest, p_correlation_id, p_passport_photo_id, p_passport_photo_verified,
    p_guidance_consent_required
  );
  if not v_result.was_replay then
    update membership_private.application_data
      set dob_envelope = p_dob_envelope, kms_key_version = btrim(p_dob_key_version)
      where application_data.application_id = v_result.application_id;
    if not found then raise exception 'submission_protected_data_persistence_failed'; end if;
  end if;
  return query select v_result.application_id, v_result.application_reference,
    v_result.application_status, v_result.was_replay;
end;
$$;
alter function public.submit_membership_application_with_protected_dob(uuid,uuid,jsonb,bytea,bytea,uuid,uuid,boolean,boolean,bytea,text) owner to postgres;
revoke all on function public.submit_membership_application_with_consent(uuid,uuid,jsonb,bytea,bytea,uuid,uuid,boolean,boolean)
  from public, anon, authenticated, service_role;
revoke all on function public.submit_membership_application_with_protected_dob(uuid,uuid,jsonb,bytea,bytea,uuid,uuid,boolean,boolean,bytea,text)
  from public, anon, authenticated, service_role;
grant execute on function public.submit_membership_application_with_protected_dob(uuid,uuid,jsonb,bytea,bytea,uuid,uuid,boolean,boolean,bytea,text)
  to service_role;

create function membership_private.application_consent_snapshot_sha256(p_application_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select encode(extensions.digest(convert_to(pg_catalog.jsonb_build_array(
    a.guidance_consent_required,
    c.status,
    c.verifier_auth_id,
    extract(epoch from c.verified_at),
    e.decision,
    e.evidence_reference,
    e.recorded_by_auth_user_id,
    extract(epoch from e.recorded_at)
  )::text, 'UTF8'), 'sha256'), 'hex')
  from membership_private.applications a
  left join membership_private.application_guidance_consent c on c.application_id = a.id
  left join lateral (
    select evidence.decision, evidence.evidence_reference,
      evidence.recorded_by_auth_user_id, evidence.recorded_at
    from membership_private.application_guidance_consent_evidence_refs evidence
    where evidence.application_id = a.id
    order by evidence.recorded_at desc, evidence.id desc limit 1
  ) e on true
  where a.id = p_application_id
$$;
alter function membership_private.application_consent_snapshot_sha256(uuid) owner to postgres;
revoke all on function membership_private.application_consent_snapshot_sha256(uuid) from public, anon, authenticated, service_role;

create table membership_private.application_eligibility_assertions (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references membership_private.applications(id) on delete restrict,
  reviewer_auth_id uuid not null references auth.users(id) on delete restrict,
  operation_id uuid not null unique,
  nonce text not null unique check (nonce ~ '^[0-9a-f]{32}$'),
  token_sha256 text not null check (token_sha256 ~ '^[0-9a-f]{64}$'),
  dob_sha256 text not null check (dob_sha256 ~ '^[0-9a-f]{64}$'),
  key_version text not null,
  consent_sha256 text not null check (consent_sha256 ~ '^[0-9a-f]{64}$'),
  age_band text not null check (age_band in ('under16','minor','adult')),
  evaluated_on date not null,
  expires_at timestamptz not null,
  transaction_id bigint not null,
  recorded_at timestamptz not null default clock_timestamp()
);
create index application_eligibility_assertions_app_idx
  on membership_private.application_eligibility_assertions(application_id, transaction_id);
alter table membership_private.application_eligibility_assertions enable row level security;
revoke all on membership_private.application_eligibility_assertions from public, anon, authenticated, service_role;

create trigger application_eligibility_assertions_append_only
  before update or delete on membership_private.application_eligibility_assertions
  for each row execute function membership_private.reject_history_mutation();

create function public.preflight_membership_application_approval(p_application_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_app membership_private.applications%rowtype;
begin
  if v_actor is null or p_application_id is null then return false; end if;
  select * into v_app from membership_private.applications where id = p_application_id;
  if not found or v_app.applicant_auth_id = v_actor
     or v_app.status not in ('submitted','under_review','on_hold')
     or exists (select 1 from membership_private.application_review_recusals r
       where r.application_id = v_app.id and r.reviewer_auth_id = v_actor)
     or not authorization_private.has_executive_permission('membership_application.details.read', v_app.org_unit_id)
     or not authorization_private.has_executive_permission('membership_application.approve', v_app.org_unit_id) then
    return false;
  end if;
  return true;
end;
$$;
alter function public.preflight_membership_application_approval(uuid) owner to postgres;
revoke all on function public.preflight_membership_application_approval(uuid) from public, anon, service_role;
grant execute on function public.preflight_membership_application_approval(uuid) to authenticated;

create function public.read_application_eligibility_material(p_application_id uuid, p_reviewer_auth_id uuid)
returns table (
  applicant_auth_id uuid, org_unit_id uuid, application_status text,
  dob_envelope bytea, kms_key_version text, consent_sha256 text
)
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_application_id is null or p_reviewer_auth_id is null then
    raise exception using errcode = '42501', message = 'eligibility_material_unavailable';
  end if;
  return query
  select a.applicant_auth_id, a.org_unit_id, a.status, d.dob_envelope, d.kms_key_version,
    membership_private.application_consent_snapshot_sha256(a.id)
  from membership_private.applications a
  join membership_private.application_data d on d.application_id = a.id
  where a.id = p_application_id;
end;
$$;
alter function public.read_application_eligibility_material(uuid,uuid) owner to postgres;
revoke all on function public.read_application_eligibility_material(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_application_eligibility_material(uuid,uuid) to service_role;

create function membership_private.decode_base64url(p_value text)
returns bytea language sql immutable set search_path = '' as $$
  select decode(
    translate(p_value, '-_', '+/') || repeat('=', (4 - length(p_value) % 4) % 4),
    'base64'
  )
$$;

-- Require every approved status transition to have a signed assertion consumed in this tx.
create or replace function membership_private.enforce_guidance_consent_before_approval()
returns trigger language plpgsql set search_path = '' as $$
declare v_assert membership_private.application_eligibility_assertions%rowtype;
begin
  if new.status = 'approved' then
    select * into v_assert from membership_private.application_eligibility_assertions x
      where x.application_id = new.id and x.reviewer_auth_id = auth.uid()
        and x.transaction_id = txid_current()
      order by x.recorded_at desc limit 1;
    if not found or v_assert.expires_at < clock_timestamp()
       or v_assert.dob_sha256 <> encode(extensions.digest(
         (select d.dob_envelope from membership_private.application_data d where d.application_id = new.id), 'sha256'), 'hex')
       or v_assert.key_version is distinct from (select d.kms_key_version from membership_private.application_data d where d.application_id = new.id)
       or v_assert.consent_sha256 is distinct from membership_private.application_consent_snapshot_sha256(new.id)
       or v_assert.evaluated_on <> (clock_timestamp() at time zone 'Africa/Lagos')::date then
      raise exception using errcode = '23514', message = 'eligibility_assertion_unavailable';
    end if;
    if v_assert.age_band = 'under16' then
      raise exception using errcode = '23514', message = 'applicant_age_ineligible';
    end if;
    if v_assert.age_band = 'minor' then
      if not new.guidance_consent_required then
        raise exception using errcode = '23514', message = 'guidance_consent_requirement_missing';
      end if;
      if not exists (
        select 1 from membership_private.application_guidance_consent c
        join membership_private.application_guidance_consent_evidence_refs e
          on e.application_id = c.application_id and e.decision = 'verified'
          and e.recorded_by_auth_user_id = c.verifier_auth_id
        where c.application_id = new.id and c.status = 'verified'
          and c.verifier_auth_id is not null and c.verified_at is not null
      ) then
        raise exception using errcode = '23514', message = 'guidance_consent_not_verified';
      end if;
    elsif v_assert.age_band <> 'adult' then
      raise exception using errcode = '23514', message = 'eligibility_assertion_invalid';
    end if;
  end if;
  return new;
end;
$$;
alter function membership_private.enforce_guidance_consent_before_approval() owner to postgres;
revoke all on function membership_private.enforce_guidance_consent_before_approval() from public, anon, authenticated, service_role;

create function public.decide_membership_application(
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
alter function public.decide_membership_application(uuid,text,text,uuid,text,text,uuid,text) owner to postgres;
revoke all on function public.decide_membership_application(uuid,text,text,uuid,text,text,uuid,text) from public, anon, service_role;
grant execute on function public.decide_membership_application(uuid,text,text,uuid,text,text,uuid,text) to authenticated;

comment on column membership_private.application_data.dob_envelope is
  'Versioned AES-256-GCM envelope-encrypted DOB. Data key is wrapped by the configured KMS/provider; no plaintext fallback.';
comment on table membership_private.application_eligibility_assertions is
  'Private one-time signed eligibility assertions bound to the exact DOB envelope, consent snapshot, reviewer, operation, and transaction.';
