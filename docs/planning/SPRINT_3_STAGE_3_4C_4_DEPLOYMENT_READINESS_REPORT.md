# Sprint 3.4C.4 — Non-member Technical Director Deployment Readiness

**Status: PARTIAL — local design reconciled; hosted deployment and activation are not ready.**

## Scope and baseline

This report reconciles the local non-member Technical Director account/bootstrap implementation against the owner-confirmed development target and documents a controlled verification/deployment path. No migration, provisioning, activation, bootstrap, hosted write, or production operation was performed.

- Branch: `development`
- HEAD: `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`
- Worktree was already dirty with Sprint 3 changes before this task; those changes were preserved. The RBAC implementation plan remains untracked and untouched. No files were staged.
- The Supabase CLI is linked to project reference `crfcglxcsnmeovnipnko` (local link-reference comparison only). This identifies the intended hosted development target, not proof of actual project ownership/environment.
- `.env.local` was inspected without displaying values: configured Supabase host resolves to the same project reference; `APP_ENV` is development; the explicit `CYON_DEVELOPMENT_IDENTITY_PROVISIONING_ENABLED` opt-in is **false**; a service-role configuration entry is present. No credential value was printed. The endpoint/configuration cannot establish that the remote project is actually the intended development project; dashboard confirmation is still required. With opt-in false, the local identity provisioner intentionally refuses execution.
- `supabase migration list --linked` was attempted read-only and failed before querying because no CLI access token was available. No credential was requested or inspected.
- `supabase status` could not inspect local services because Docker Desktop's Linux engine was unavailable.

## Owner-confirmed target and identity discrepancy

The Project Owner reconfirmed the approved target values: Auth UID `5cb21e18-b2db-4729-a981-d080b52f936c`, expected email `nwankwolinus9@gmail.com`, project reference `crfcglxcsnmeovnipnko`, parish UUID `3f1937e0-5f82-44d9-b919-7189649763b2`, and position `technical_director`. A later draft's alternate spelling `nwankwolin9@gmail.com` was erroneous; this historical readiness report is corrected by the owner's Stage 3.4C.9 clarification.

The approved email matches the fixed target in `20261126110000_existing_auth_identity_linking_and_td_target_guard.sql`. This closes the prior _documentation spelling discrepancy_. It does not establish that the hosted Auth row exists, its email is confirmed, or any application account is linked. A prior owner-provided read-only observation reported the Auth user existed and no `user_accounts` row was linked, but it was not independently re-verified in this stage.

The owner-approved non-member route remains correct: the account is `non_member_executive` with `member_id IS NULL`; account provisioning, activation, appointment, and permission grants are separate. No membership record or application transition is required or permitted for TD setup.

## Local migration chain and hosted reconciliation

The complete local migration ordering is:

```text
20261007090000_platform_baseline
20261008090000_identity_foundation
20261008090001_org_units_own_account_rls
20261014080000_initial_identity_provisioning
20261014080001_dev_disable_initial_identity_provisioning
20261014090000_platform_admin_bootstrap
20261109100000_membership_application_foundation
20261112100000_membership_application_submission
20261113100000_membership_application_drafts_and_status
20261114100000_membership_application_passport_photos
20261115100000_membership_application_photo_cleanup
20261116100000_membership_photo_cleanup_replay_protection
20261117100000_membership_photo_registration_draft_version
20261125100000_membership_guidance_consent_foundation
20261126090000_canonical_ijegun_parish_identity
20261126100000_executive_authorization_and_consent_verification
20261126110000_existing_auth_identity_linking_and_td_target_guard
20261126120000_membership_approval_member_lifecycle
20261126130000_membership_review_recusal
20261126140000_protected_dob_approval_eligibility
20261127100000_membership_review_queue_and_detail
20261127110000_membership_review_decision_authorization
20261201090000_non_member_executive_identity
```

The previously supplied hosted cutoff `20261117100000` is historical only. If that cutoff is still accurate, the candidate outstanding sequence is the ten later versions, in the exact order above. Current hosted history, equivalent schema under another version, partial application, and actual dependencies cannot be established because authenticated read-only CLI access was unavailable. No claim is made that any hosted migration is missing or applied.

The local dependency order follows the timestamp sequence: baseline/identity and Auth linkage; membership foundation; guidance consent; parish identity; executive authorization; identity-link and TD target guard; membership lifecycle/recusal/eligibility; review queue and decision authorization; non-member executive identity. Apply nothing until the remote history and schema are reconciled. The first-identity migration is explicitly superseded locally by its development-disable migration and must not be used for TD provisioning. The platform-admin bootstrap is separate and must not be invoked.

## Local schema and authorization findings

Inspection of `supabase/migrations/20261201090000_non_member_executive_identity.sql` confirms:

- Existing accounts receive `account_type = 'member'` by the migration default; account classification is constrained to `member` or `non_member_executive`.
- A member account requires non-null `member_id`; a non-member executive account requires null `member_id`.
- Unique Auth linkage and existing member linkage are preserved by the prior schema constraints; the migration makes `member_id` nullable without fabricating a member.
- The non-member provisioning RPC creates a pending account plus provenance only. Activation is a separate service-role RPC. Neither operation creates an Auth user/member, changes membership, appoints TD, or grants executive permissions.
- Authorization still requires active account, valid account classification, active scoped appointment, explicit non-revoked in-ceiling grant, and permission evaluation; non-member classification alone confers no authority.
- TD bootstrap v2 checks project, fixed target, parish, non-member account type, active account and activation provenance, exact ceiling, HMAC, issue/expiry window, one-time locked state and operation replay. It records appointment, grants, operation/history and audit transactionally. It creates no member.
- The TD ceiling is fixed to the eight permissions documented in the migration and excludes member-data, finance, approval, and PLATFORM_ADMIN permissions.
- Sensitive authorization relations have RLS enabled; function source revokes execute from `PUBLIC`, `anon`, and `authenticated` for provisioning/activation/bootstrap and grants intended execution to `service_role`. Managed Postgres ACLs/RLS behavior remains unverified.

## Bootstrap contract and operational gap

The database bootstrap accepts a 13-field JSON manifest: `version`, `operation_id`, `project_ref`, `target_auth_user_id`, `target_account_id`, `target_org_unit_id`, `target_account_type`, `appointment_reference`, `owner_confirmation_reference`, `identity_verification_reference`, `issued_at`, `expires_at`, and `permission_ceiling`, plus the separate 64-character hexadecimal HMAC argument. The signature is over the migration-defined canonical payload, not arbitrary JSON serialization. Expiry is at most 15 minutes; bootstrap state is locked and one-time; target checks read the fixed guard and confirmed Auth email; the secret is read from Vault under `cyon-technical-director-bootstrap-v1` and must contain the bound project reference and a base64 HMAC key of at least 32 bytes.

Local repository inspection found **no TD-specific signing/execution operator**. `scripts/security/provision-existing-auth-identity.ts` supports the two account provisioning and activation operations, but not bootstrap; the platform-admin signer is a different mechanism. Therefore do not hand-build a canonical signature or invoke the bootstrap RPC manually. Before activation, a reviewed server-side operator must be implemented or an existing approved secure signing process identified, tested against synthetic vectors, and separately authorized. No real manifest or signature was generated here.

## Read-only hosted SQL verification package

Run only in the SQL Editor for the independently verified development project, using a read-only role/session. These queries expose migration/schema/authorization metadata and only the specified TD identity/account linkage; do not broaden them to applicant tables or personal data. Stop if the project identity is uncertain. They must be executed before any deployment decision.

### 1. Migration versions

```sql
select version
from supabase_migrations.schema_migrations
order by version;
```

### 2. Target Auth identity (minimal fields)

```sql
select id,
       lower(email) = 'nwankwolinus9@gmail.com' as expected_email_matches,
       email_confirmed_at is not null as email_confirmed
from auth.users
where id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid;
```

Exactly one row with both booleans true is required. Do not select applicant/person metadata.

### 3. Account linkage (target UID only)

```sql
select id, auth_user_id, account_type, member_id, account_status
from public.user_accounts
where auth_user_id = '5cb21e18-b2db-4729-a981-d080b52f936c'::uuid;
```

Zero rows means not provisioned; exactly one correct `non_member_executive`, null-member row is the only acceptable post-provisioning shape. Any other row or duplicate is a stop condition; do not repair by update/insert in this verification step.

### 4. Account schema, constraints and indexes

```sql
select column_name, is_nullable, data_type, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'user_accounts'
order by ordinal_position;

select c.conname, c.contype, pg_get_constraintdef(c.oid) as definition
from pg_constraint c
where c.conrelid = 'public.user_accounts'::regclass
order by c.conname;

select indexname, indexdef
from pg_indexes
where schemaname = 'public' and tablename = 'user_accounts'
order by indexname;
```

### 5. Private authorization objects, RLS and function privileges

```sql
select n.nspname as schema_name, c.relname as object_name, c.relkind,
       c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'authorization_private'
order by c.relname;

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname in ('authorization_private', 'identity_private')
order by schemaname, tablename, policyname;

select p.oid::regprocedure as function_signature, p.prosecdef as security_definer,
       p.proconfig as function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_exec
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where (n.nspname = 'public' and p.proname in (
         'provision_non_member_executive_account',
         'activate_non_member_executive_account',
         'bootstrap_initial_technical_director',
         'has_executive_permission', 'authorized_actor_account',
         'transfer_technical_director', 'revoke_cyon_executive_role'))
   or (n.nspname = 'authorization_private' and p.proname = 'bootstrap_manifest_bytes')
order by function_signature::text;
```

Confirm no anon/authenticated execution on provisioning/activation/bootstrap, fixed `search_path` on SECURITY DEFINER functions, and only expected service-role execution. Review full function definitions against local migrations in a controlled read-only session; do not select Vault decrypted secret values. Check the secret's presence without reading its value:

```sql
select exists (
  select 1 from vault.secrets
  where name = 'cyon-technical-director-bootstrap-v1'
) as td_bootstrap_secret_present;
```

### 6. Permission definitions and ceiling

```sql
select d.permission_code,
       exists (select 1 from authorization_private.executive_position_permission_ceiling c
               where c.position_code = 'technical_director'
                 and c.permission_code = d.permission_code) as in_td_ceiling
from authorization_private.executive_permission_definitions d
where d.permission_code in (
  'executive.role.assign','executive.role.revoke',
  'executive.permission.grant','executive.permission.revoke',
  'executive.contingency.activate',
  'membership_application.guidance_consent.evidence.read',
  'membership_application.safeguarding.read',
  'membership_review_security_audit.read'
)
order by d.permission_code;
```

Compare the result with the exact local ceiling. Any missing definition, extra TD ceiling permission, privilege grant mismatch, or schema/version inconsistency is a stop and reconcile condition.

## Controlled deployment and activation sequence

This is a future procedure, not authorization to execute it.

1. **Project verification:** an authorized operator independently verifies the dashboard project reference and development classification. CLI link metadata alone is insufficient.
2. **Read-only reconciliation:** run the queries above; inspect every migration version after the actual remote cutoff, actual schema/constraints/RLS/functions/ACLs and required Vault secret presence. Save sanitized evidence. Resolve differences before deployment.
3. **Migration review/deployment authorization:** review the ordered migration chain from the actual remote cutoff through `20261201090000`; confirm backups/recovery plan and extension/Vault prerequisites. Obtain explicit owner authorization for hosted migrations. Apply only through the approved Supabase migration tool; never fake migration history. Verify each result read-only.
4. **Vault setup:** only after separate authorization and confirmed migration compatibility, generate a fresh random HMAC key of at least 32 bytes using an approved secure generator. Store the JSON expected by the function under the exact Vault name above using the approved Vault secret interface. Do not put key material in SQL editor history, shell arguments, manifests, repository files, logs, or chat. Confirm presence only; rotate/recover through an independently approved secret procedure.
5. **Identity verification:** Project Owner authenticates through a trusted Supabase Auth path; operator verifies the exact target UID/email/confirmed status. Do not rely on email alone, client metadata, or the owner confirmation as proof of the live Auth row.
6. **Account provision:** after explicit operation approval, use a strict `provision_non_member_executive` manifest through `npm run identity:provision -- --execute <manifest.json>` in a verified development environment with the opt-in enabled. The provisioner validates project/parish target and uses server-side service-role credentials. It must create only a pending non-member account and provenance. Never use `provision_initial_identity`.
7. **Independent read-back:** verify exactly one account for that Auth UID, `non_member_executive`, null `member_id`, pending status, correct provenance, and no member/membership mutation.
8. **Separate activation:** after identity/account review and explicit approval, execute the corresponding `activate_non_member_executive` operation. Independently read back active status and confirm there are still no appointment/grants.
9. **TD bootstrap:** only after a TD-specific signing/execution operator has been implemented/reviewed and explicitly authorized, prepare a short-lived v2 manifest with exact target account, scope, position references and fixed ceiling; sign canonical bytes using a secure server-side signer and Vault key; invoke only the TD bootstrap through its service-only boundary. Never call platform-admin bootstrap. This remains blocked until the operator gap and hosted prerequisites are resolved.
10. **Post-activation verification:** query appointment, exact grants, history, bootstrap operation and audit metadata through an authorized restricted read-only path; verify one-time state consumed and repeat call denied using an approved isolated synthetic test, and verify TD still lacks ordinary member/review permissions and PLATFORM_ADMIN.

## Recovery and approvals

- No destructive rollback or reset is authorized. Do not reverse a partially deployed migration chain by deleting objects or fabricating migration rows. Stop, preserve evidence and prepare a reviewed forward corrective migration if the actual schema requires it.
- Provisioning is not undone by silently deleting an account. Any erroneous account/appointment/grant requires the authorized revocation/correction path, append-only history, and a separately approved recovery plan. The one-time bootstrap state must not be reset or replayed as a retry.
- Explicit owner approval is required for hosted migration application, Vault key provisioning, account provisioning, account activation, TD bootstrap, and any corrective/recovery operation. This report authorizes none of them.

## Verification run in this stage

- `supabase migration list --linked`: **not completed**; CLI failed before remote query because no access token was configured.
- `supabase status`: **not completed**; Docker Desktop Linux engine was unavailable.
- `npm test -- --maxWorkers=1 tests/database/application-identity-provisioning.test.ts tests/database/executive-authorization-consent.test.ts tests/database/migrations.test.ts`: **PASS — 3 files, 18 tests**.
- `npm test -- --maxWorkers=1 --minWorkers=1`: **PASS — full suite, 63 files and 477 tests**; serial run duration 364.79 seconds.
- `npm run typecheck`: **PASS**.
- `npm run lint`: **PASS — 0 errors, 11 pre-existing warnings** in `tests/membership-application/photo-cleanup.test.ts`.
- `npm run arch:check`: **PASS — 137 modules / 354 dependencies**.
- `npm run build`: **PASS — production build and static generation completed**.
- `npm run security:bundle-scan`: **PASS — 80 client files checked**.
- `npm run secrets:scan`: **PASS — 243 files checked**.
- `npx prettier --check` on the new readiness report and bootstrap architecture document: **PASS**. Whole-file check of `OPEN_DECISIONS.md` reports formatting differences in the pre-existing large document; no whole-file reformat was applied to avoid unrelated churn.
- `git diff --check`: **PASS** (Git emitted existing LF/CRLF working-copy warnings).
- No hosted Auth/schema/RLS/Vault query was run. No migration, provisioner, activation, signer, or bootstrap was run.
- The full test suite is local PGlite/synthetic verification only; it is not evidence of hosted Supabase behavior or independent PostgreSQL-session concurrency.

## Open blockers and risk disposition

| Item                                       | Disposition                                                                                                                                  | Deployment/activation impact                                                           |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Hosted migration history and schema        | **BLOCKER — unverified**; CLI auth missing. Obtain authorized read-only evidence and reconcile versions/schema.                              | Blocks any deployment and activation.                                                  |
| Hosted Auth target row and account linkage | **BLOCKER — not re-verified**; prior user-supplied read-only result is historical.                                                           | Blocks real provisioning/activation.                                                   |
| Development provisioning opt-in            | **OFF** in local configuration. This preserves the default safety guard.                                                                     | Blocks operator provisioning until separately approved and explicitly enabled.         |
| TD manifest signing/execution operator     | **BLOCKER — absent locally**; provisioning operator does not implement bootstrap signing/call.                                               | Blocks safe bootstrap activation until implemented/reviewed and separately authorized. |
| Local Supabase runtime                     | **UNAVAILABLE**; Docker engine not running. PGlite migration tests pass but do not validate managed Supabase extensions/ACL/Vault semantics. | Limits local integration validation; does not replace hosted read-only review.         |
| Vault secret existence/configuration       | **UNVERIFIED**; only its required name/shape is known from local SQL.                                                                        | Blocks bootstrap; never retrieve/display its value.                                    |
| Prior email spelling discrepancy           | **RESOLVED as owner-confirmed documentation/target consistency**; no live Auth verification implied.                                         | Does not block local design; hosted identity check still required.                     |

## KILL-CRITIC

No local contradiction was found between the owner-confirmed target and fixed guard. Local synthetic tests pass and local source keeps non-member identity separate from membership, account activation and executive authority. However, the current evidence does not establish hosted migrations/schema/Auth/RLS/Vault state, and the repository lacks a TD signer/operator. Treating this as ready for controlled deployment would risk operating against unknown schema and an incomplete activation path.

**KILL-CRITIC: CONDITIONAL PASS — hosted read-only reconciliation and a reviewed TD manifest signing/execution operator are required before controlled deployment or activation.**
