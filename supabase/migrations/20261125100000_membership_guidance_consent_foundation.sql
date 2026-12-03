-- Stage 3.4C: private consent verification foundation.
-- No evidence format or external provider is assumed. This migration does not
-- activate intake or grant an application role access to consent records.

alter table membership_private.applications
  add column guidance_consent_required boolean not null default false;

create table membership_private.application_guidance_consent (
  application_id uuid primary key
    references membership_private.applications(id) on delete restrict,
  status text not null
    check (status in ('pending', 'verified', 'rejected')),
  verifier_auth_id uuid references auth.users(id) on delete restrict,
  verified_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint application_guidance_consent_verification_fields_ck check (
    (status = 'pending' and verifier_auth_id is null and verified_at is null)
    or (status in ('verified', 'rejected') and verifier_auth_id is not null and verified_at is not null)
  )
);

create table membership_private.application_guidance_consent_history (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null
    references membership_private.applications(id) on delete restrict,
  previous_status text check (previous_status is null or previous_status in ('pending', 'verified', 'rejected')),
  resulting_status text not null check (resulting_status in ('pending', 'verified', 'rejected')),
  verifier_auth_id uuid references auth.users(id) on delete restrict,
  occurred_at timestamptz not null default now(),
  correlation_id uuid not null
);

create index application_guidance_consent_history_application_time_idx
  on membership_private.application_guidance_consent_history(application_id, occurred_at, id);

create function membership_private.record_guidance_consent_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      raise exception 'consent verification must begin pending';
    end if;
    insert into membership_private.application_guidance_consent_history(
      application_id, previous_status, resulting_status, verifier_auth_id, correlation_id
    ) values (
      new.application_id, null, new.status, new.verifier_auth_id, gen_random_uuid()
    );
  else
    if old.application_id is distinct from new.application_id then
      raise exception 'consent application linkage is immutable';
    end if;
    if old.status is distinct from new.status
       or old.verifier_auth_id is distinct from new.verifier_auth_id
       or old.verified_at is distinct from new.verified_at then
      if old.status <> 'pending' or new.status not in ('verified', 'rejected') then
        raise exception 'consent verification is final once reviewed';
      end if;
      if new.verifier_auth_id is null then
        raise exception 'consent decision requires an attributable verifier';
      end if;
      -- The caller cannot choose or backdate the verification event time.
      new.verified_at := clock_timestamp();
      insert into membership_private.application_guidance_consent_history(
        application_id, previous_status, resulting_status, verifier_auth_id, correlation_id
      ) values (
        new.application_id, old.status, new.status, new.verifier_auth_id, gen_random_uuid()
      );
    end if;
    new.updated_at := clock_timestamp();
  end if;
  return new;
end;
$$;

create trigger application_guidance_consent_history_write
  before insert or update on membership_private.application_guidance_consent
  for each row execute function membership_private.record_guidance_consent_history();

create trigger application_guidance_consent_history_append_only
  before update or delete on membership_private.application_guidance_consent_history
  for each row execute function membership_private.reject_history_mutation();

create function membership_private.enforce_guidance_consent_before_approval()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'approved' and new.guidance_consent_required then
    if not exists (
      select 1
      from membership_private.application_guidance_consent c
      where c.application_id = new.id and c.status = 'verified'
    ) then
      raise exception using errcode = '23514', message = 'guidance_consent_not_verified';
    end if;
  end if;
  return new;
end;
$$;

create trigger membership_application_guidance_consent_approval_guard_insert
  before insert on membership_private.applications
  for each row execute function membership_private.enforce_guidance_consent_before_approval();

create trigger membership_application_guidance_consent_approval_guard_update
  before update of status, guidance_consent_required on membership_private.applications
  for each row execute function membership_private.enforce_guidance_consent_before_approval();

create trigger application_guidance_consent_immutable_delete
  before delete on membership_private.application_guidance_consent
  for each row execute function membership_private.reject_history_mutation();

alter table membership_private.application_guidance_consent enable row level security;
alter table membership_private.application_guidance_consent_history enable row level security;

revoke all on membership_private.application_guidance_consent,
              membership_private.application_guidance_consent_history
  from public, anon, authenticated, service_role;
revoke all on function membership_private.record_guidance_consent_history()
  from public, anon, authenticated, service_role;
revoke all on function membership_private.enforce_guidance_consent_before_approval()
  from public, anon, authenticated, service_role;

comment on table membership_private.application_guidance_consent is
  'Private application-linked guidance-consent verification state. No application role has direct access; evidence format and authorized write path remain pending the approved safeguarding procedure and reviewer authorization implementation.';
comment on column membership_private.applications.guidance_consent_required is
  'Server-derived eligibility gate indicator; not DOB or age. When true, approval requires a verified application_guidance_consent row.';
