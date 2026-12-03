# Sprint 3 — Stage 3.4C.5 Implementation Report

**Stage:** Protected Date of Birth, Key Management & Approval Eligibility Enforcement  
**Branch baseline:** `development` at `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7` (working tree already contained extensive unstaged and untracked Stage 3 work)  
**Scope:** Local source, forward-only migration, synthetic local tests, architecture/security documentation. No hosted database connection or write, production operation, real application decision, commit, push, or deployment was performed.

## Existing architecture findings

Applicant DOB was collected transiently by the submission route and used for exact-date eligibility validation, but `toPersistedApplicationPayload` removed it and the submitted `application_data.dob_envelope` remained null. Consequently, the approval database transaction could not establish age. Existing lifecycle approval already locked the application, enforced reviewer permissions/recusal and screening, created/associated a member, and committed decision, history, and audit atomically. The existing approval RPC was a single seven-argument public function. Consent is stored separately in application-linked private records with append-only evidence provenance.

## Implementation

- Added a server-only AES-256-GCM envelope service with fresh nonces, random data keys, wrapped-key metadata, key IDs, versioned format, and AAD bound to applicant Auth UID and parish UUID. Envelope tampering, context mismatch, unknown key, or key failure fails closed.
- Added development/test local keyring loading from server-only environment settings and a managed-KMS adapter port. Production/staging have no development-key fallback and fail closed until a provider is installed.
- New submissions now call the protected-DOB service-role RPC, which validates the envelope shape and persists it within the existing submission transaction. The old unprotected submission wrapper is revoked from API roles. Existing null legacy DOB remains representable, but cannot pass approval without an eligibility assertion.
- Added a shared exact-date age function. Policy: under 16 is ineligible; 16–17 requires verified consent; 18+ has no maximum. Date comparison uses the Africa/Lagos calendar date; Feb 29 birthdays reach their next age on March 1 in non-leap years.
- Added server-only approval orchestration: authenticate the reviewer, preflight-deny, fetch encrypted material via a service-role-only RPC, decrypt DOB server-side, calculate age, and sign a 60-second assertion. It returns neither DOB nor age. A decryption/configuration error returns unavailable.
- Added a forward-only migration that replaces the seven-argument public decision entry point with an eight-argument assertion-protected wrapper, keeps the original implementation non-executable, locks application/consent state, verifies assertion binding and reviewer authority, and requires an assertion ledger row in the same transaction when status changes to approved. The ledger is private, RLS-enabled, append-only, and unique by operation and nonce. The existing approval/member/history/audit transaction remains the write boundary.
- At approval, under-16 assertions fail; minor assertions require the immutable application consent requirement plus verified consent state and evidence provenance tied to the verifier. A stale consent/DOB/key/date assertion fails. Exact idempotent retries can return the existing recorded result without a new DOB read; a new approval without an assertion still fails at the approval trigger.

## Files created or modified

New:

- `docs/architecture/DOB_ENVELOPE_ENCRYPTION_AND_ELIGIBILITY.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_5_IMPLEMENTATION_REPORT.md`
- `modules/membership-application/infrastructure/dob-envelope.ts`
- `modules/membership-application/infrastructure/dob-key-provider.ts`
- `modules/membership-application/infrastructure/eligibility-assertion.ts`
- `modules/membership-application/infrastructure/supabase-membership-approval-repository.ts`
- `shared/membership-age-eligibility.ts`
- `supabase/migrations/20261126140000_protected_dob_approval_eligibility.sql`
- `tests/membership-application/dob-envelope.test.ts`

Modified:

- `.env.example` (comments only; no secret values)
- `docs/architecture/MEMBERSHIP_APPLICATION_DATA_MODEL.md`
- `docs/architecture/MEMBERSHIP_APPROVAL_TO_MEMBER_LIFECYCLE.md` (including ERD assertion ledger)
- `docs/security/MEMBERSHIP_REVIEW_AUTHORIZATION_THREAT_MODEL.md`
- `docs/planning/REQUIREMENTS_TRACEABILITY.md`
- `infrastructure/config/schema.ts`
- `infrastructure/config/server.ts`
- `modules/applicant-auth/infrastructure/applicant-eligibility.ts` (server-only re-export from shared policy function)
- `modules/membership-application/composition.ts`
- `modules/membership-application/infrastructure/supabase-submission-repository.ts`
- `supabase/migrations/20261126140000_protected_dob_approval_eligibility.sql`
- `tests/applicant-auth/eligibility.test.ts`
- `tests/database/identity.test.ts`
- `tests/database/membership-application.test.ts`
- `tests/database/membership-approval-member-lifecycle.test.ts`

## Migration treatment

The existing working tree contained untracked Stage 3 migrations, including the approval/member lifecycle migration. The new change is a forward-only migration ordered after the existing local approval and recusal migrations. No historical migration was rewritten, no hosted migration was run, and no real application/member record was modified.

## Verification

Final observed checks:

- Focused database regression command: `npm test -- --maxWorkers=2 --minWorkers=1 --run tests/database/membership-approval-member-lifecycle.test.ts tests/database/guidance-consent.test.ts tests/database/executive-authorization-consent.test.ts tests/database/membership-application.test.ts` — **4 files, 41 tests passed**.
- Full suite: `npm test -- --pool=threads --maxWorkers=1 --minWorkers=1` — **58 files, 441 tests passed, exit code 0**. An earlier two-worker run also executed all 441 tests but emitted a Vitest worker `onTaskUpdate` timeout; the single-worker rerun completed cleanly.
- `npm run lint` — **passed**, 0 errors and 11 existing warnings in `tests/membership-application/photo-cleanup.test.ts`.
- `npm run typecheck` — **passed** after correcting the discriminated-union narrowing in the exact-replay path.
- `npm run arch:check` — **passed**, 122 modules and 309 dependencies, no violations.
- `npm run build` — **passed**, optimized Next.js production build completed.
- `npm run security:bundle-scan` — **passed**, 39 client files checked.
- `npm run secrets:scan` — **passed**, 218 files checked.
- Targeted Prettier check for the two changed database test files — **passed** after formatting those files. A broader targeted check also identified pre-existing/non-normalized formatting in `docs/architecture/MEMBERSHIP_APPLICATION_DATA_MODEL.md` and `docs/planning/REQUIREMENTS_TRACEABILITY.md`; these documents were not wholesale reformatted.
- `git diff --check` — **passed**; Git emitted only line-ending normalization warnings for existing modified working-tree files.

All database tests use local PGlite fixtures and synthetic identities. No hosted query, migration, account operation, or real application decision was performed.

## Security review and remaining activation dependencies

Critical review identified and corrected the unsafe overlapping approval RPC signatures, malformed-claim null handling, test-only stale envelope shape, and exact retry behavior when preflight returns false for an already completed approval. Local tests exercise cryptographic tampering, nonce uniqueness, context binding, key rotation, exact birthdays, underage rejection, missing/verified minor consent, and no partial member creation for failed approval.

Operational activation remains separate and is not authorized here: configure and verify a managed KMS client/key; provision the matching signing secret in the server secret store and Supabase Vault; verify key custody, rotation/recovery, managed role/RLS behavior and hosted migration safety; then use a separately authorized test identity/application for hosted proof. This report does not claim hosted verification. Legacy applications without protected DOB fail closed for approval and need an authorized, auditable DOB correction/re-encryption path before they can be approved. No DOB correction interface is introduced here.

## Operational activation and limitations

- Install and configure the production managed-KMS provider and provision the matching server/Vault assertion HMAC key before hosted approval can run. The local implementation intentionally fails closed when these are absent.
- Verify managed Supabase role/function behavior and migration application in a separately authorized development-hosted operation. No hosted result is claimed here.
- Legacy submitted applications whose DOB envelope is null cannot be approved by this path. A separately authorized, attributable DOB collection/correction and encryption process is needed; this stage did not alter any existing application.
- No reviewer approval endpoint or review queue was added; this stage protects the database approval transition and provides the server-side eligibility orchestration for the later authorized review integration stage.

These are activation/integration dependencies, not defects in the local eligibility enforcement. The application database assertion is produced only by trusted server code after decryption and is bound again to locked application/consent state and the approval transaction.

## KILL-CRITIC

**PASS — READY FOR STAGE 3.4D.** Review covered direct RPC bypass, the retired seven-argument decision function, null/invalid/expired/mismatched/replayed assertions, changed consent or DOB envelope, stale date, self-review/recusal, under-16 and minor consent paths, atomic approval/member creation, retry payload binding, cryptographic tampering, context binding, key rotation, client bundle exposure, and failure-closed key/configuration behavior. No critical or high-severity local blocker remains. Stage 3.4D still requires explicit authorization and separately authorized hosted activation is not implied.

No hosted proof, real approval, operational activation, commit, push, or deployment is included in Stage 3.4C.5.
