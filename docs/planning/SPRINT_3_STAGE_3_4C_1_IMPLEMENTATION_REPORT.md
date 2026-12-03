# Sprint 3 Stage 3.4C.1 — Authorization Prerequisite Closure & Verification

**Status (updated by the autonomous gap-closure follow-up below):** Local mechanisms implemented; real hosted identity and deployment verification remain pending.  
**Repository:** `development` at `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7` at inspection.  
**Scope:** Local repository and test verification; one read-only request to the approved development project's public REST endpoint. No hosted write, privileged credential use, Auth operation, deployment, production access, staging, commit, or push occurred. The configured public anon key was sent only as the REST GET authorization header; no key value was logged or recorded.

## Summary

The existing Stage 3.4C foundation was inspected and retained. No new application authorization system, consent write path, migration, or runtime endpoint was introduced. The repository does not contain a CYON executive role/grant evaluator: the existing `authorization_private` catalog is exclusively the separate `PLATFORM_ADMIN` mechanism. Reusing that platform role or adding an ad hoc Secretary allowlist would violate the approved separation of platform and CYON executive authority. Therefore, no secure Secretary verification operation can be implemented against the current architecture without adding a new authorization foundation beyond this focused prerequisite closure.

A regression test was added to verify that `anon`, `authenticated`, and `service_role` cannot directly update or delete consent state. Existing tests continue to exercise the approval guard and append-only history. This is local database verification, not hosted proof.

## Repository baseline and preservation

- Branch: `development`.
- HEAD: `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`.
- The working tree contained numerous modified and untracked files before this stage; they were preserved. No Git staging, commit, branch change, reset, or cleanup occurred.
- `.env.local` was inspected without printing secret values. Its configured Supabase host is `crfcglxcsnmeovnipnko.supabase.co`, and `CYON_ACTIVE_PARISH_ID` is `3f1937e0-5f82-44d9-b919-7189649763b2`. No `DATABASE_URL` is configured.
- A read-only REST GET was attempted only after verifying the configured host exactly matched the authorized development project. It failed with a network `HttpRequestException`; no response data was received. No privileged credential was used as a workaround.

## Parish identity

The owner-supplied parish UUID matches the local `CYON_ACTIVE_PARISH_ID` value and the parish UUID used by `tests/membership-application/applicant-application-repository.test.ts`. The seed migration `supabase/migrations/20261008090000_identity_foundation.sql` inserts the parish by name/type without a fixed UUID; PostgreSQL generates the ID. The local operational-parish resolver validates a configured ID against the database row and expected parish identity. These repository/configuration facts do not prove the persisted development project's row.

**Result:** owner-provided UUID recorded in local configuration and fixtures; persisted development row and `unit_type` remain **NOT VERIFIED** because the authorized read-only request could not reach the project. The required missing evidence is a successful read-only query of that project's `public.org_units` row, returning the supplied UUID, parish type, and expected name. No parish row or UUID was created or changed.

## Technical Director identity and bootstrap

The supplied email `nwankwolinus9@gmail.com` was not verified against hosted Auth or application-account records. The repository documents the relationship `auth.users` → unique `public.user_accounts.auth_user_id` → `public.members`; schema-level foreign keys and uniqueness constrain those links, but they do not establish that the supplied person exists or is linked. No `DATABASE_URL` or usable local database was present, and the permitted hosted read could not be completed. No Auth user ID, account ID, or member ID is asserted.

The historical `provision_initial_identity` function is production-reference-bound in `20261014080000_initial_identity_provisioning.sql`; the following development-only migration, `20261014080001_dev_disable_initial_identity_provisioning.sql`, replaces it with an unconditional rejection and removes its grants. It is not a Technical Director bootstrap and must not be invoked. The separate platform-admin bootstrap uses a Vault project binding, is limited to `PLATFORM_ADMIN`, and does not establish a CYON Technical Director role. No bootstrap or provisioning was executed.

**Readiness classification:** structural identity-link architecture is present; actual identity existence/linkage is **NOT VERIFIED**; legacy identity bootstrap is disabled in the development migration stream; Technical Director bootstrap is not available or ready for execution. A safe later bootstrap requires separately authorized, development-targeted implementation after read-only identity/link verification and an independent authority source.

## Consent verification and PRO projection

The forward-only foundation in `supabase/migrations/20261125100000_membership_guidance_consent_foundation.sql` stores private application-linked `pending`, `verified`, or `rejected` state, verifier Auth ID, database-stamped decision time, and append-only history. It revokes direct table access from `PUBLIC`, `anon`, `authenticated`, and `service_role`. The approval trigger blocks approval when `guidance_consent_required` is true and no verified record exists. The applicant submission path remains fail-closed for ages 16–17.

There is no approved evidence source/format, no consent verification RPC/service, and no runtime Secretary role/grant evaluator with exact parish scope. The `PLATFORM_ADMIN` role and its grants are not valid substitutes. Consequently, Secretary identity, current authority, and exact-scope authorization cannot be safely checked; no verification can be accepted through the application. The existing non-exposed tables remain inaccessible to application roles, including the service role.

The approved PRO boundary remains status-only and excludes evidence, document metadata, verifier identity/time, DOB/age, protected safeguarding information, and sacramental/sensitive fields. However, no runtime projection exists, and the present schema does not store a verified consent evidence reference or independently establish the consent subject/provider. A future projection must fail closed when required consent is absent, invalid, or unverifiable. Proposed `clear` / `blocked` output semantics remain design-only until the authoritative status source and projection are implemented and tested. No evidence workflow or safeguarding procedure was invented here.

## Legacy environment isolation

`infrastructure/config/public.ts` and `tests/infrastructure/env.test.ts` enforce the development project target and reject the production Supabase reference for development. The `.env.local` host matched the approved development reference. The historical first-identity RPC remains production-bound in its original migration, but the effective development migration replaces it with an always-rejecting stub. No migration or provisioning semantics were changed.

## Changes made

- `tests/database/guidance-consent.test.ts`: extended the application-role boundary test to assert that `anon`, `authenticated`, and `service_role` cannot update or delete the private current consent state.
- `docs/planning/SPRINT_3_STAGE_3_4C_1_IMPLEMENTATION_REPORT.md`: this verification and closure record.

No source implementation, database migration, API, frontend, hosted resource, or identity record was changed.

## Verification

- `npx vitest run tests/database/guidance-consent.test.ts tests/infrastructure/env.test.ts tests/database/initial-identity-provisioning.test.ts --maxWorkers=1` — **3 files, 21 tests passed**.
- `npm test -- --maxWorkers=1` — **52 files, 409 tests passed** in 589.28 seconds.
- `npm run lint` — passed with **0 errors and 11 existing warnings** in `tests/membership-application/photo-cleanup.test.ts`.
- `npm run typecheck` — passed.
- `npm run arch:check` — passed (115 modules, 287 dependencies; no violations).
- `npm run build` — passed.
- `npm run security:bundle-scan` — passed (39 client files checked).
- `npm run secrets:scan` — passed (198 files checked).
- `npx prettier --check docs/planning/SPRINT_3_STAGE_3_4C_1_IMPLEMENTATION_REPORT.md tests/database/guidance-consent.test.ts` — passed.
- `git diff --check` — passed (Git emitted only existing LF-to-CRLF working-copy advisory messages for unrelated files).
- Hosted project GET — **INCONCLUSIVE**, failed before receiving a response (`HttpRequestException`). No hosted data or test result is claimed.

The PGlite database suite uses a local Supabase stub. It does not verify hosted Supabase-managed roles, Auth identity records, deployed migration state, or RLS behavior in the development project.

## Remaining dependencies and acceptance

1. A successful authorized read-only development database query is required to verify the persisted parish row and the supplied Technical Director Auth/account/member linkage. Current network access is the concrete blocker; no password/service-role fallback was attempted.
2. An implemented CYON executive authority evaluator and trusted authenticated write path are required before Secretary consent verification can be enabled. This is an architecture prerequisite, not a safe ad hoc allowlist change.
3. An approved consent evidence source, capture/verification procedure, protected evidence access/retention rules, and auditable reference model remain unspecified. The Secretary designation alone does not provide these technical controls.
4. The status-only PRO projection and its policy/DB/application authorization enforcement remain unimplemented.
5. The applicant path still rejects ages 16–17; this stage did not activate intake or permit unverified-consent approval.

Stage 3.4C.1 does **not** satisfy acceptance for Stage 3.4. Do not implement the review queue until the identity/scope evidence, runtime authorization path, and consent projection/evidence dependencies have been separately resolved and authorized.

## KILL-CRITIC

- No unauthorized consent verification path was exposed; private data stays inaccessible to browser and service roles.
- Database approval guard still fails closed for applications marked as requiring consent.
- Consent transition history remains append-only and final states cannot be changed through the existing trigger rules.
- Cross-parish Secretary authorization cannot be proven because there is no executive grant evaluator; implementation remains unavailable rather than inferring a role from title or `PLATFORM_ADMIN`.
- Supplied parish UUID/configuration agreement is not confused with verification of the persisted hosted record.
- Technical Director email is not confused with a verified Auth identity or application-account link.
- No production-targeted or privileged operation was run; the legacy development identity RPC is disabled.

**Historical C.1 result at the time of the initial assessment:** `KILL-CRITIC: CONDITIONAL PASS — hosted identity/parish evidence and an authorized Secretary consent-verification path were unavailable`.

## Operational boundary

Applicant intake activation, review access, reconciliation scheduling, cleanup, retention enforcement, photo deletion, account provisioning, and production deployment remain disabled or outside this stage. No hosted writes or production operations occurred. Stop here pending explicit Project Owner authorization for the next stage.

## Autonomous architectural gap-closure follow-up

This section supersedes the earlier C.1 conclusion that a local CYON executive authorization mechanism could not be built. The Project Owner's subsequent directive authorized local implementation while preserving hosted identity, linking, provisioning, production, and deployment restrictions.

### Implemented local foundation

- `supabase/migrations/20261126090000_canonical_ijegun_parish_identity.sql` establishes the owner-confirmed parish UUID as the canonical local organization-unit identity and updates existing referencing rows transactionally. The focused migration test retains linked synthetic member/application rows. No hosted row was read or changed.
- `supabase/migrations/20261126100000_executive_authorization_and_consent_verification.sql` adds private parish-scoped executive appointments, explicit permission grants and role ceilings, revocation/history/audit records, server-side authorization evaluation, one-time Technical Director bootstrap and predecessor-first transfer functions. There are no automatic grants on appointment. `PLATFORM_ADMIN` is not mapped to CYON executive permissions.
- The one-time bootstrap accepts only a short-lived signed manifest bound to the development project and canonical parish. It requires an already-existing active Auth/account/member linkage and evidence references; it does not create or link identities. It was exercised only with synthetic local identities. It has not been invoked against hosted Supabase.
- Secretary consent verification now uses the authenticated identity, active member/account, explicit `membership_application.guidance_consent.verify` grant and exact parish scope. Verification/evidence references and transition history are private and append-only. Identical operation retries replay; changed payload reuse is rejected. Evidence bytes and an external intake provider are not implemented: the Secretary attests to verification of the referenced evidence through the approved operational procedure, which must be established before activation.
- The applicant submission route now accepts eligible 16–17-year-olds into a pending-consent workflow. Age is evaluated transiently on the server; the browser cannot supply the consent-required flag. A service-only atomic submission wrapper binds the flag into the idempotency payload, creates the linked pending consent state in the same transaction, and revokes direct execution of the previous ungated submission RPC. DOB remains excluded from persistence. Applicants under 16 remain rejected; adults require no consent gate.
- The consent-evidence read operation is limited to explicitly granted Technical Director, President and Secretary identities. The PRO can receive only the `clear`/`blocked` status-only gate and has no evidence permission. Approval remains database-guarded on verified consent.
- A hostile review identified and corrected a transitive delegation defect: the President may not grant another executive permission-administration permissions. Only the Technical Director may provision another grantor/revoker. The regression test covers this denial.

### External facts and operational limits

- The canonical parish ID is owner-confirmed and now has a deterministic local migration, but its persisted development Supabase row and unit type remain unverified because the permitted read-only request failed at the network layer.
- The supplied Technical Director identity has not been matched to a hosted Auth UUID, `user_accounts` row, or member row. No identity was created, linked, or provisioned. Bootstrap readiness is a mechanism, not proof that its manifest may be signed or executed.
- Bootstrap requires separately controlled storage of the development-only HMAC key in Supabase Vault, verification of the actual identity and parish data, a trusted manifest signer, and a separately authorized operation. Those steps have not occurred.
- Consent evidence is represented by an opaque private reference only. Actual evidence intake, storage, authenticity procedure, retention/KMS controls, and policy notices remain external design/operational dependencies. No consent document or fabricated hosted evidence was created.
- The canonical UUID migration is in the shared migration history. Before a future deliberate production deployment, reconcile the production parish identity and review this migration's target-specific effect; this task did not access production.
- No review queue or review UI was implemented, applicant intake remains inactive, and cleanup/retention enforcement/photo deletion remain disabled.

### Verification follow-up

- Focused local tests after consent-aware submission integration: **39/39 passed** across `submit-route.test.ts`, `membership-application.test.ts`, `executive-authorization-consent.test.ts`, and `guidance-consent.test.ts`.
- Final bootstrap provenance assertions rerun: `executive-authorization-consent.test.ts` **7/7 passed**.
- Canonical parish migration test: **1/1 passed**. Corrected authorization schema inventory and membership table tests passed within the targeted rerun (**52/52** across the two affected files).
- Full-suite run 1: **415 passed, 2 failed** because stale schema-inventory expectations omitted the new private consent evidence-reference table and intentionally granted authenticated CYON RPCs; a Vitest worker-update timeout was also reported. The expectations were corrected.
- Full-suite run 2 (after schema-expectation corrections and before the final consent-aware submission wrapper): **416/417 passed**. The only failed test timed out in the existing `platform-admin-bootstrap.test.ts` `beforeEach` after 120 seconds, followed by a closed-PGlite cleanup error. Running that file alone passed **6/6**. A clean full-suite result remains outstanding.
- `npm run lint` — passed, **0 errors and 11 pre-existing warnings** in `tests/membership-application/photo-cleanup.test.ts`.
- `npm run typecheck` — passed after final application changes.
- `npm run arch:check` — passed (115 modules, 287 dependencies; no violations).
- `npm run build` — passed after final application changes.
- `npm run security:bundle-scan` — passed (39 client files checked).
- `npm run secrets:scan` — passed (200 files checked).
- Prettier checks on changed application, tests and report — passed.
- `git diff --check` — passed at closeout (only existing LF-to-CRLF advisory messages for working-tree files).
- No hosted test, production test, or external identity verification is claimed.

The remaining incomplete prerequisites are external identity/parish read verification, Vault key provisioning, trusted bootstrap signing/authorization, and an operational evidence intake and retention procedure. The new local mechanisms are not a claim that these hosted or operational actions occurred.

**Current KILL-CRITIC result:** `KILL-CRITIC: CONDITIONAL PASS — hosted identity/parish verification and a clean full-suite run remain outstanding`.
