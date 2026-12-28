-- Version submission idempotency digests without rewriting existing records.
-- Existing rows remain version 1; new protected submissions use the dedicated-key v2 digest.
alter table membership_private.submission_idempotency
  add column payload_digest_version smallint not null default 1;

alter table membership_private.submission_idempotency
  add constraint submission_idempotency_digest_version_ck
  check (payload_digest_version in (1, 2));

create function public.submit_membership_application_with_protected_dob_v2(
  p_applicant_auth_id uuid, p_org_unit_id uuid, p_applicant_payload jsonb,
  p_idempotency_key_digest bytea, p_payload_digest bytea, p_correlation_id uuid,
  p_passport_photo_id uuid, p_passport_photo_verified boolean,
  p_guidance_consent_required boolean, p_dob_envelope bytea, p_dob_key_version text,
  p_payload_digest_version smallint
)
returns table (application_id uuid, application_reference uuid, application_status text, was_replay boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_result record;
  v_envelope jsonb;
  v_existing_digest_version smallint;
  v_updated integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_dob_envelope is null
     or octet_length(p_dob_envelope) < 32 or p_dob_key_version is null
     or length(btrim(p_dob_key_version)) not between 1 and 200
     or p_payload_digest_version is distinct from 2 then
    raise exception using errcode = '42501', message = 'submission_not_authorized';
  end if;
  if p_applicant_auth_id is null or p_idempotency_key_digest is null
     or octet_length(p_idempotency_key_digest) <> 32 then
    raise exception using errcode = '22023', message = 'submission_payload_invalid';
  end if;

  -- Never compare a newly keyed digest with an unversioned legacy digest. The old
  -- approval key is unavailable, so this path deliberately fails closed and preserves
  -- the existing application and idempotency record for operator-assisted recovery.
  select i.payload_digest_version into v_existing_digest_version
    from membership_private.submission_idempotency i
   where i.applicant_auth_id = p_applicant_auth_id
     and i.operation = 'membership_application.submit'
     and i.key_digest = p_idempotency_key_digest;
  if found and v_existing_digest_version = 1 then
    raise exception using errcode = '55000', message = 'legacy_submission_retry_unavailable';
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
    update membership_private.submission_idempotency as si
       set payload_digest_version = 2
     where si.applicant_auth_id = p_applicant_auth_id
       and si.operation = 'membership_application.submit'
       and si.key_digest = p_idempotency_key_digest
       and si.application_id = v_result.application_id
       and si.payload_digest_version = 1;
    get diagnostics v_updated = row_count;
    if v_updated <> 1 then
      raise exception using errcode = '55000', message = 'submission_digest_version_persistence_failed';
    end if;
    update membership_private.application_data
       set dob_envelope = p_dob_envelope, kms_key_version = btrim(p_dob_key_version)
     where membership_private.application_data.application_id = v_result.application_id;
    if not found then raise exception 'submission_protected_data_persistence_failed'; end if;
  end if;
  return query select v_result.application_id, v_result.application_reference,
    v_result.application_status, v_result.was_replay;
end;
$$;

alter function public.submit_membership_application_with_protected_dob_v2(
  uuid,uuid,jsonb,bytea,bytea,uuid,uuid,boolean,boolean,bytea,text,smallint
) owner to postgres;
revoke all on function public.submit_membership_application_with_protected_dob_v2(
  uuid,uuid,jsonb,bytea,bytea,uuid,uuid,boolean,boolean,bytea,text,smallint
) from public, anon, authenticated, service_role;
revoke all on function public.submit_membership_application_with_protected_dob(
  uuid,uuid,jsonb,bytea,bytea,uuid,uuid,boolean,boolean,bytea,text
) from public, anon, authenticated, service_role;
grant execute on function public.submit_membership_application_with_protected_dob_v2(
  uuid,uuid,jsonb,bytea,bytea,uuid,uuid,boolean,boolean,bytea,text,smallint
) to service_role;

comment on column membership_private.submission_idempotency.payload_digest_version is
  'Version 1 preserves legacy approval-HMAC commitment digests; version 2 uses the independent submission-integrity HMAC.';
