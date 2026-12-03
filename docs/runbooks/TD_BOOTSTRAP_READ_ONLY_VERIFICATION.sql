-- READ-ONLY PREFLIGHT for the supplied hosted snapshot, before any TD migrations.
-- Every statement is SELECT-only and intentionally avoids dereferencing TD relations
-- that are absent in the supplied hosted evidence. A missing flag is not permission to deploy.

-- 1. Database identity context. The Dashboard project reference remains authoritative.
select current_database() as database_name,
       current_user as sql_editor_role,
       current_setting('server_version') as postgres_version,
       current_setting('app.settings.project_ref', true) as configured_project_ref;

-- 2. Recorded migration history. Compare to the ordered local inventory in the runbook.
select version from supabase_migrations.schema_migrations order by version;

-- 3. Account shape. Safe against missing account_type because this reads catalog metadata.
select column_name, is_nullable, data_type, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'user_accounts'
order by ordinal_position;

select c.conname, c.contype, pg_get_constraintdef(c.oid) as definition
from pg_constraint c
join pg_class t on t.oid = c.conrelid
join pg_namespace n on n.oid = t.relnamespace
where n.nspname = 'public' and t.relname = 'user_accounts'
order by c.conname;

-- Only read legacy-compatible fields until account_type migration is verified present.
select id, auth_user_id, account_status, member_id
from public.user_accounts
where auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid;

-- 4. Auth identity. Run only with appropriately privileged Dashboard SQL Editor.
-- Expected one row, all booleans true; no row means NOT VERIFIED.
select id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid as expected_uid,
       lower(email) = 'nwankwolinus9@gmail.com' as expected_email_matches,
       email_confirmed_at is not null as email_confirmed,
       (banned_until is null or banned_until <= now()) as not_currently_banned
from auth.users
where id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid;

-- 5. TD object existence only. This safely reports missing relations without querying them.
with expected(schema_name, object_name) as (
  values
    ('authorization_private','executive_permission_definitions'),
    ('authorization_private','executive_position_permission_ceiling'),
    ('authorization_private','executive_appointments'),
    ('authorization_private','executive_permission_grants'),
    ('authorization_private','executive_authority_history'),
    ('authorization_private','authorization_audit'),
    ('authorization_private','technical_director_bootstrap_state'),
    ('authorization_private','technical_director_bootstrap_operations'),
    ('identity_private','technical_director_bootstrap_subject'),
    ('identity_private','application_identity_provisioning_operations')
)
select e.schema_name, e.object_name,
       case when c.oid is null then 'MISSING' else 'PRESENT' end as object_status,
       c.relkind, c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from expected e
left join pg_namespace n on n.nspname = e.schema_name
left join pg_class c on c.relnamespace = n.oid and c.relname = e.object_name
order by e.schema_name, e.object_name;

-- 6. Private schema grants and policies, independent of whether TD objects exist.
select n.nspname as schema_name, r.rolname,
       has_schema_privilege(r.rolname, n.oid, 'USAGE') as has_usage,
       has_schema_privilege(r.rolname, n.oid, 'CREATE') as has_create
from pg_namespace n
cross join pg_roles r
where n.nspname in ('authorization_private','identity_private')
  and r.rolname in ('anon','authenticated','service_role','postgres')
order by n.nspname, r.rolname;

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname in ('authorization_private','identity_private')
order by schemaname, tablename, policyname;

select n.nspname as schema_name, c.relname as table_name, t.tgname,
       t.tgenabled, pg_get_triggerdef(t.oid) as trigger_definition
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
where not t.tgisinternal
  and n.nspname in ('authorization_private','identity_private')
order by n.nspname, c.relname, t.tgname;

-- 7. Relevant functions and ACLs. Missing TD functions simply produce no rows.
select p.oid::regprocedure as function_signature,
       pg_get_userbyid(p.proowner) as function_owner,
       p.prosecdef as security_definer, p.proconfig as function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where p.proname in (
  'provision_non_member_executive_account','activate_non_member_executive_account',
  'bootstrap_initial_technical_director','activate_initial_technical_director_as_owner',
  'verify_initial_technical_director_owner_activation','bootstrap_initial_platform_admin',
  'provision_initial_identity')
order by function_signature::text;

-- 8. Existing platform bootstrap is a separate PLATFORM_ADMIN model, not TD state.
select singleton, closed_at
from authorization_private.platform_bootstrap_state;

-- 9. Parish migration safety preflight. Read current parish rows and inbound FK targets
-- before considering 20261126090000; the migration can rebind/delete a predecessor row.
select id, unit_type, name, parent_id, parent_type
from public.org_units
where unit_type = 'parish'
order by id;

select conrelid::regclass as referencing_table,
       conname as foreign_key_name, pg_get_constraintdef(oid) as definition
from pg_constraint
where contype = 'f' and confrelid = 'public.org_units'::regclass
order by conrelid::regclass::text, conname;

-- 10. Optional Vault presence: only run if the Vault extension catalog exists.
-- This reports presence only and never reads decrypted_secrets or secret material.
select to_regclass('vault.secrets') is not null as vault_catalog_available;
-- If the previous result is true, run separately:
-- select exists (select 1 from vault.secrets
--                where name = 'cyon-technical-director-bootstrap-v1') as td_secret_present;

-- POST-DEPLOYMENT CHECKS are in TD_POST_MIGRATION_READ_ONLY_VERIFICATION.sql.
-- Do not execute them until migration/schema reconciliation is complete and each
-- referenced relation is reported PRESENT above.
