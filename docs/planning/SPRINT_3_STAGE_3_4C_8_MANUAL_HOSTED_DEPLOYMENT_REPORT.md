# Stage 3.4C.8 — Manual hosted deployment package

**Status: PACKAGE GENERATED — hosted deployment and Technical Director activation NOT PERFORMED.**

## Deliverables

- [Manual hosted deployment runbook](../runbooks/TD_MANUAL_HOSTED_DEPLOYMENT.md)
- Existing canonical migration sources remain under `supabase/migrations/`; the two direct feature migrations are `20261201090000_non_member_executive_identity.sql` and `20261201100000_owner_authorized_td_activation.sql`.
- Existing SELECT-only bootstrap verification package: `docs/runbooks/TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql`.

The runbook contains labeled read-only preflight and final-verification SQL, the full 24-migration local matrix, dependency notes, exact migration source-file locations, migration-history guidance, the Vault/HMAC contract, and the owner server workflow. It contains no SQL that provisions/activates an account, writes an appointment/grant, changes Auth, or edits migration history.

## Files inspected

- `docs/planning/SPRINT_3_STAGE_3_4C_6_OWNER_ACTIVATION_IMPLEMENTATION_REPORT.md`
- `docs/architecture/ADR-TECHNICAL-DIRECTOR-OWNER-ACTIVATION.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_7_HOSTED_DEPLOYMENT_ACTIVATION_REPORT.md`
- `docs/runbooks/TD_BOOTSTRAP_OPERATOR.md`
- `docs/runbooks/TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql`
- `modules/td-activation/infrastructure/supabase-owner-activation.ts`
- `app/technical-director/activate/page.tsx`
- `app/api/technical-director/activation/route.ts`
- `supabase/migrations/20261126100000_executive_authorization_and_consent_verification.sql`
- `supabase/migrations/20261126110000_existing_auth_identity_linking_and_td_target_guard.sql`
- `supabase/migrations/20261201090000_non_member_executive_identity.sql`
- `supabase/migrations/20261201100000_owner_authorized_td_activation.sql`
- Complete ordered inventory of all 24 files in `supabase/migrations/`.
- `package.json` for actual migration/test/build scripts.

## Migration and hosted evidence

The local chain contains 24 ordered migrations through `20261201100000_owner_authorized_td_activation.sql`. The runbook lists all filenames, purpose inferred from the actual migration headers, direct dependency ordering, and migration-specific special handling. In particular, the final owner workflow depends on executive authorization and fixed-subject migrations plus the non-member executive lifecycle/bootstrap migration.

Hosted project identity, hosted migration history/schema equivalence, Auth confirmation/block status, Vault presence and structure, hosted function/RLS configuration, and recovery point remain **NOT VERIFIED**. The prior Stage 3.4C.7 report records that CLI authentication was unavailable in that environment. No hosted queries, migration application, migration-history edit, Vault change, server deployment, or owner activation occurred in Stage 3.4C.8.

### Stage 3.4C.8 email-reference erratum

The Stage 3.4C.8 draft incorrectly identified `nwankwolin9@gmail.com` as the approved address and consequently reported a mismatch with the implementation. The owner has clarified that the only approved address is `nwankwolinus9@gmail.com`; the other value is erroneous. The implementation constant and fixed-subject migration seed already agree with the approved address. The prior mismatch finding is withdrawn. No migration change is needed for this clarification. The updated runbook no longer blocks deployment on email reconciliation; hosted identity and migration checks remain NOT VERIFIED.

## Exact scripts and operator actions

- Dashboard SQL Editor: run the runbook's labeled read-only preflight and final-verification queries only after confirming the project ref in the Dashboard.
- Migration writes: apply only a confirmed missing, schema-reconciled original migration, verbatim and one at a time. The exact SQL is the canonical source file, not a reconstructed function excerpt. Prefer the repository's authenticated migration runner (`npm run database:migrate`) when the project operator can use it; do not double-apply SQL manually and via the runner.
- Migration history: do not directly insert rows or use repair to conceal differences. Reconcile history only after verifying schema effects via the project's controlled migration process.
- Vault: secret custody/configuration must use the approved secure server-side mechanism; no value is displayed or requested.
- Provisioning, activation, bootstrap, appointment and grants: only the deployed trusted server-side owner workflow at `/technical-director/activate`, after the owner signs in and explicitly confirms. Do not call workflow RPCs from Dashboard SQL Editor.
- Application deployment: required. The repository has build/start commands but no verified hosting platform configuration/deploy command. Project operator must deploy the reviewed application with explicit `APP_ENV=development`, the exact project URL, public anon key, and service-role credential stored server-side only.

## Required permission ceiling

The runbook records and checks exactly the approved eight permissions. It does not grant permissions. It preserves the fixed parish, existing Auth identity, non-member account model, HMAC/Vault bootstrap, one-time state, RLS and service-role-only RPC boundary. PLATFORM_ADMIN bootstrap is explicitly excluded.

## Validation and limitations

The runbook was authored from actual local source/docs and SQL query definitions were reviewed for read-only behavior. No tests or hosted commands were run because this deliverable is command generation and the user asked not to execute hosted changes. Previous Stage 3.4C.6 local tests and quality-gate results are documented in that stage's report; they are not new Stage 3.4C.8 execution evidence.

The owner activation migration files have no explicit `BEGIN`/`COMMIT` boundaries. The runbook calls out that Dashboard multi-statement atomicity must not be assumed and requires stopping to inspect after an error. There is no generic rollback script. Hosted migration history is currently unknown, so it would be unsafe to generate an unconditional “apply all” script or migration-history mutation.

## KILL-CRITIC

**CONDITIONAL PASS — reconcile the local owner email binding with the approved target, then verify hosted project, migration/schema state, Auth identity, Vault, and application deployment before any write or activation.** The package does not claim a hosted deployment or activation.
