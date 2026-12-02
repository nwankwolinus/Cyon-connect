-- READ-ONLY diagnostics for the post-migration, pre-activation TD state.
-- Run each result set independently in SQL Editor after confirming project ref
-- crfcglxcsnmeovnipnko. Never use SET ROLE. This file contains SELECT only.

-- 1. Auth identity: expected one row and all four checks true.
select id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid as expected_uid,
       lower(email) = 'nwankwolinus9@gmail.com' as approved_email_matches,
       email_confirmed_at is not null as email_confirmed,
       (banned_until is null or banned_until <= statement_timestamp()) as not_currently_banned
from auth.users
where id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid;

-- 2. Target account rows. Zero is the pre-activation state if no account was provisioned.
select id as account_id, auth_user_id, account_type, account_status, member_id,
       created_at, updated_at
from public.user_accounts
where auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid;

-- 3. Verify the schema still enforces unique Auth linkage and non-member shape.
select c.conname, c.contype, pg_get_constraintdef(c.oid) as definition
from pg_constraint c
join pg_class t on t.oid = c.conrelid
join pg_namespace n on n.oid = t.relnamespace
where n.nspname = 'public' and t.relname = 'user_accounts'
order by c.conname;

select indexname, indexdef
from pg_indexes
where schemaname = 'public' and tablename = 'user_accounts'
order by indexname;

-- 4. Fixed bootstrap subject and canonical parish. Return identity comparisons only.
select singleton,
       project_ref = 'crfcglxcsnmeovnipnko' as project_matches,
       auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid as uid_matches,
       expected_email = 'nwankwolinus9@gmail.com' as email_matches,
       scope_id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid as parish_id_matches
from identity_private.technical_director_bootstrap_subject;

select id, unit_type, name
from public.org_units
where id = '3f1937e0-5f82-44d9-b919-7189649763b2'::uuid;

-- 5. All active TD appointments, including a conflicting appointment on another account/scope.
-- This is not limited to a user_accounts join for the target, so it exposes a conflict.
select a.id as appointment_id, a.account_id, u.auth_user_id,
       a.position_code, a.org_unit_id, a.org_unit_type,
       a.appointment_reference, a.assigned_at, a.revoked_at
from authorization_private.executive_appointments a
left join public.user_accounts u on u.id = a.account_id
where a.position_code = 'technical_director'
order by a.assigned_at, a.id;

-- 6. Every grant attached to each active TD appointment, including expired/revoked rows.
select a.id as appointment_id, u.auth_user_id, a.org_unit_id,
       g.id as grant_id, g.permission_code, g.grant_reference,
       g.granted_at, g.expires_at, g.revoked_at,
       (g.revoked_at is null and (g.expires_at is null or g.expires_at > statement_timestamp())) as is_live
from authorization_private.executive_appointments a
left join public.user_accounts u on u.id = a.account_id
left join authorization_private.executive_permission_grants g on g.appointment_id = a.id
where a.position_code = 'technical_director'
order by a.assigned_at, g.granted_at, g.permission_code;

-- 7. Ceiling independently of actual grants. Expected exactly the approved eight rows.
select code, description
from authorization_private.executive_permission_definitions
where code in (
  'executive.role.assign','executive.role.revoke',
  'executive.permission.grant','executive.permission.revoke',
  'executive.contingency.activate',
  'membership_application.guidance_consent.evidence.read',
  'membership_application.safeguarding.read',
  'membership_review_security_audit.read'
)
order by code;

select position_code, permission_code
from authorization_private.executive_position_permission_ceiling
where position_code = 'technical_director'
order by permission_code;

-- 8. Provisioning/activation provenance for the target UID (no member profile data).
select operation_id, operation_type, auth_user_id, account_id, account_type,
       member_id, org_unit_id, account_status, project_ref, occurred_at
from identity_private.application_identity_provisioning_operations
where auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid
order by occurred_at, operation_id;

-- 9. Bootstrap state and all operations. A consumed singleton without a matching operation
-- or a TD operation targeting another account is a discrepancy; do not retry activation.
select singleton, project_ref, consumed_at, operation_id
from authorization_private.technical_director_bootstrap_state;

select operation_id, target_auth_user_id, target_account_id, scope_id,
       project_ref, appointment_id, consumed_at
from authorization_private.technical_director_bootstrap_operations
order by consumed_at, operation_id;

-- 10. Authority and owner audit evidence for TD appointments only.
select h.id, h.subject_account_id, h.appointment_id, h.position_code,
       h.permission_grant_id, h.permission_code, h.scope_id, h.event_type,
       h.actor_auth_user_id, h.actor_reference, h.evidence_reference, h.occurred_at
from authorization_private.executive_authority_history h
where h.position_code = 'technical_director'
   or h.appointment_id in (
     select a.id from authorization_private.executive_appointments a
     where a.position_code = 'technical_director'
   )
order by h.occurred_at, h.id;

select audit.id, audit.actor_auth_user_id, audit.actor_reference,
       audit.action_code, audit.resource_id, audit.scope_id, audit.outcome, audit.occurred_at
from authorization_private.authorization_audit audit
where audit.action_code = 'executive.technical_director.bootstrap'
order by audit.occurred_at, audit.id;

-- 11. PLATFORM_ADMIN is a separate model. Expected zero active target assignments.
select pra.account_id, u.auth_user_id, pra.role_code, pra.scope_type,
       pra.scope_id, pra.assigned_at, pra.revoked_at
from authorization_private.platform_role_assignments pra
join public.user_accounts u on u.id = pra.account_id
where u.auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid
  and pra.role_code = 'PLATFORM_ADMIN'
  and pra.revoked_at is null;

-- 12. Relevant function signatures, owner, SECURITY DEFINER, search_path and execution ACLs.
select p.oid::regprocedure as function_signature,
       pg_get_userbyid(p.proowner) as function_owner,
       p.prosecdef as security_definer, p.proconfig as function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'provision_non_member_executive_account',
    'activate_non_member_executive_account',
    'bootstrap_initial_technical_director',
    'activate_initial_technical_director_as_owner',
    'verify_initial_technical_director_owner_activation'
  )
order by function_signature::text;

-- 13. Private schema/table grants, RLS and policies. Missing direct grants are expected;
-- do not broaden access if SQL Editor cannot read private table rows.
select n.nspname as schema_name, r.rolname,
       has_schema_privilege(r.rolname, n.oid, 'USAGE') as has_usage,
       has_schema_privilege(r.rolname, n.oid, 'CREATE') as has_create
from pg_namespace n
cross join pg_roles r
where n.nspname in ('identity_private','authorization_private')
  and r.rolname in ('anon','authenticated','service_role','postgres')
order by n.nspname, r.rolname;

select n.nspname as schema_name, c.relname as table_name,
       c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced,
       r.rolname,
       has_table_privilege(r.rolname, c.oid, 'SELECT') as can_select,
       has_table_privilege(r.rolname, c.oid, 'INSERT') as can_insert,
       has_table_privilege(r.rolname, c.oid, 'UPDATE') as can_update,
       has_table_privilege(r.rolname, c.oid, 'DELETE') as can_delete
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
cross join pg_roles r
where n.nspname in ('identity_private','authorization_private')
  and r.rolname in ('anon','authenticated','service_role','postgres')
  and c.relkind in ('r','p')
order by n.nspname, c.relname, r.rolname;

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname in ('identity_private','authorization_private')
order by schemaname, tablename, policyname;

-- 14. Vault existence only. Do not select decrypted secret material.
select exists (
  select 1 from vault.secrets
  where name = 'cyon-technical-director-bootstrap-v1'
) as secret_exists;

-- Optional contract booleans. This reads secret contents only inside the trusted SQL expression;
-- returned columns contain booleans only. Requires pg_input_is_valid (PostgreSQL 16+).
-- If the function is unavailable, skip this query and treat the contract as NOT VERIFIED.
select to_regprocedure('pg_catalog.pg_input_is_valid(text,text)') is not null
  as safe_json_validation_available;

-- Run only when safe_json_validation_available is true.
select coalesce(bool_or(contract_valid), false) as secret_contract_valid,
       coalesce(bool_or(project_ref_matches), false) as project_ref_matches,
       coalesce(bool_or(key_length_valid), false) as key_length_valid
from (
  select
    case when pg_catalog.pg_input_is_valid(s.decrypted_secret, 'jsonb')
      then (s.decrypted_secret::jsonb ? 'project_ref'
        and s.decrypted_secret::jsonb ? 'hmac_key_base64'
        and jsonb_typeof(s.decrypted_secret::jsonb) = 'object')
      else false end as contract_valid,
    case when pg_catalog.pg_input_is_valid(s.decrypted_secret, 'jsonb')
      then s.decrypted_secret::jsonb ->> 'project_ref' = 'crfcglxcsnmeovnipnko'
      else false end as project_ref_matches,
    case when pg_catalog.pg_input_is_valid(s.decrypted_secret, 'jsonb')
      then case
        when coalesce(s.decrypted_secret::jsonb ->> 'hmac_key_base64', '') ~ '^[A-Za-z0-9+/]+={0,2}$'
          and length(s.decrypted_secret::jsonb ->> 'hmac_key_base64') % 4 = 0
          then octet_length(decode(s.decrypted_secret::jsonb ->> 'hmac_key_base64', 'base64')) >= 32
        else false
      end
      else false end as key_length_valid
  from vault.decrypted_secrets s
  where s.name = 'cyon-technical-director-bootstrap-v1'
) checks;
