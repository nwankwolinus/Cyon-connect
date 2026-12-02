-- READ-ONLY POST-ACTIVATION read-back for the intended TD schema.
-- Do not run after migrations alone: account/appointment/grant assertions are expected
-- to fail until the owner completes the deployed application workflow. Run only after
-- that workflow reports success and catalog checks confirm every referenced relation.
-- For pre-activation diagnosis, run TD_POST_MIGRATION_DIAGNOSTICS.sql instead.
-- Every statement is SELECT-only. An empty grant set makes a simple "no extras" check
-- vacuously true; use the complete assertion set and inspect diagnostic rows.

-- 1. Fixed owner subject and account model.
select singleton, project_ref,
       owner_auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid as owner_uid_matches,
       auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid as target_uid_matches,
       expected_email = 'nwankwolinus9@gmail.com' as expected_email_matches,
       scope_id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid as parish_matches
from identity_private.technical_director_bootstrap_subject;

select id as account_id, auth_user_id, account_type, account_status, member_id
from public.user_accounts
where auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid;

-- 2. Exact immutable TD ceiling: count must be eight and the expected array must match exactly.
select position_code,
       array_agg(permission_code order by permission_code) as permission_codes,
       count(*)::integer as permission_count
from authorization_private.executive_position_permission_ceiling
where position_code = 'technical_director'
group by position_code;

-- 3. Bootstrap state and operation provenance.
select singleton, project_ref, consumed_at, operation_id
from authorization_private.technical_director_bootstrap_state;

select operation_id, target_auth_user_id, target_account_id, scope_id,
       project_ref, appointment_id, consumed_at
from authorization_private.technical_director_bootstrap_operations
where target_auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid;

-- 4. Appointment and effective grants. Inspect raw rows for extras, duplicates and revocations.
select a.id as appointment_id, a.account_id, a.position_code, a.org_unit_id,
       a.org_unit_type, a.appointment_reference, a.revoked_at
from authorization_private.executive_appointments a
join public.user_accounts u on u.id = a.account_id
where u.auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid;

select g.appointment_id, g.permission_code, g.grant_reference,
       g.granted_at, g.expires_at, g.revoked_at
from authorization_private.executive_permission_grants g
join authorization_private.executive_appointments a on a.id = g.appointment_id
join public.user_accounts u on u.id = a.account_id
where u.auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid
order by g.permission_code, g.granted_at;

-- 5. Provisioning/activation history and executive authority/audit history.
select operation_id, operation_type, auth_user_id, account_id, account_type,
       account_status, member_id, org_unit_id, project_ref, occurred_at
from identity_private.application_identity_provisioning_operations
where auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid
order by occurred_at, operation_id;

select h.id, h.subject_account_id, h.appointment_id, h.position_code,
       h.permission_grant_id, h.permission_code, h.scope_id, h.event_type,
       h.actor_auth_user_id, h.actor_reference, h.evidence_reference, h.occurred_at
from authorization_private.executive_authority_history h
join public.user_accounts u on u.id = h.subject_account_id
where u.auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid
order by h.occurred_at, h.id;

select audit.id, audit.actor_auth_user_id, audit.actor_reference,
       audit.action_code, audit.resource_id, audit.scope_id,
       audit.outcome, audit.occurred_at
from authorization_private.authorization_audit audit
where audit.action_code = 'executive.technical_director.bootstrap'
  and (audit.actor_auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid
       or audit.resource_id in (
         select a.id from authorization_private.executive_appointments a
         join public.user_accounts u on u.id = a.account_id
         where u.auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid
       ))
order by audit.occurred_at, audit.id;

-- 6. No PLATFORM_ADMIN assignment for the target. These relations are the separate platform model.
select count(*)::integer as platform_role_assignment_count
from authorization_private.platform_role_assignments pra
join public.user_accounts u on u.id = pra.account_id
where u.auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid;

-- 7. Focused final assertions; expected true/zero values are described in the runbook.
with expected(permission_code) as (
  values ('executive.role.assign'), ('executive.role.revoke'),
         ('executive.permission.grant'), ('executive.permission.revoke'),
         ('executive.contingency.activate'),
         ('membership_application.guidance_consent.evidence.read'),
         ('membership_application.safeguarding.read'),
         ('membership_review_security_audit.read')
), target as (
  select u.id as account_id
  from public.user_accounts u
  where u.auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid
), active_appointment as (
  select a.id
  from authorization_private.executive_appointments a
  join target t on t.account_id = a.account_id
  where a.position_code = 'technical_director'
    and a.org_unit_id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid
    and a.org_unit_type = 'parish' and a.revoked_at is null
), live_grants as (
  select g.permission_code
  from authorization_private.executive_permission_grants g
  join active_appointment a on a.id = g.appointment_id
  where g.revoked_at is null
    and (g.expires_at is null or g.expires_at > statement_timestamp())
)
select (select count(*) = 1 from target) as exactly_one_account,
       (select count(*) = 1 from active_appointment) as exactly_one_active_td_appointment,
       (select count(*) = 8 from live_grants) as exactly_eight_live_grants,
       (select count(*) = 1 from active_appointment)
         and (select count(*) = 8 from live_grants)
         and (select count(*) = 0 from (select permission_code from live_grants
                                        except select permission_code from expected) x)
         as no_unapproved_live_grants_with_complete_set,
       (select count(*) = 0 from (select permission_code from expected
                                  except select permission_code from live_grants) x) as all_approved_grants_present;
