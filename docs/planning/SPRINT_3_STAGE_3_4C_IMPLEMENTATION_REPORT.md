# Sprint 3 Stage 3.4C — Local Prerequisite Implementation

**Date:** 25 November 2026  
**Execution:** local development repository only. No hosted Supabase, production, credentials, Auth provisioning, deployment, Git staging, commit, or push.

## Implemented

### Age eligibility correction

The server-side exact-birthday evaluator now enforces the approved minimum age of 16 with no upper bound. The adult registration path permits ages over 40; the submission evaluator still returns `guardian_consent_required` for ages 16–17, and the submission route remains fail-closed. Applicant-facing registration and public membership information now state the minimum-age/no-maximum rule.

### Guidance-consent foundation

Forward-only migration `supabase/migrations/20261125100000_membership_guidance_consent_foundation.sql` adds:

- A boolean application gate marker, not DOB or age.
- A private application-linked consent state with `pending`, `verified`, or `rejected` values.
- Verifier Auth identity and verification timestamp for final outcomes.
- Append-only transition history with generated correlation IDs and timestamps.
- Transition checks requiring attribution and preventing alteration after a final decision.
- A database approval guard that rejects both insertion and status transition to `approved` when the application is marked consent-required and has no verified consent record.
- RLS enabled and all direct grants revoked from `PUBLIC`, `anon`, `authenticated`, and `service_role`.

No evidence format or provider was invented. No evidence files or URLs are stored. This foundation has no callable write endpoint because the repository has no reviewer permission store/evaluator to verify the Secretary's identity and parish scope. A future authorized verifier path must derive actor identity from the authenticated server context, check Secretary authority and scope, record the approved evidence reference in its protected system, and audit the action. Consequently, this is not an operational consent-verification workflow.

## Tests

- Unit eligibility tests cover below-minimum, exact birthday, ages 16/17, 18, above 40, substantially older ages, malformed/future dates, and parish-local date calculation.
- Route tests verify underage denial, invalid DOB denial, and acceptance path for a synthetic applicant over 40 without forwarding DOB to Auth.
- Database tests cover pending-to-verified audit history, approval denial before verification, approval success after verification, missing-verifier denial, final-state immutability, direct role denial, and append-only/deletion protections.
- Applicant landing tests verify the corrected age statement.

Focused run before the final migration hardening: **4 files, 46 tests passed**. The affected existing membership database suite passed serially: **16/16**. Full serial suite before the final timestamp/initial-state hardening: `npm test -- --maxWorkers=1` — **52 files, 408 tests passed**. After the final SQL/test changes, the same focused eligibility, route, applicant journey, and consent database run passed **4 files, 47 tests**.

`npm run check` was attempted. Lint (0 errors, 11 existing fixture warnings), typecheck, and architecture check passed. Its default parallel Vitest run reported 407 passing tests and one existing draft-cleanup database test timing out at 60 seconds, followed by two Vitest worker RPC timeouts under PGlite contention. The timed-out test passed when run alone, and the full serial suite then passed. Because that scripted `npm run check` invocation returned failure, it is not reported as green. Build and security scans were run separately and passed.

## Identity and parish prerequisites

The Auth-to-application-account relation is structurally verified in migration source; the actual Technical Director Auth identity and account linkage remain unverified. No identity was created or linked. The legacy migration contains a production-reference guard, but the following development-only migration replaces the RPC with an always-rejecting function. The effective local function cannot provision identities. Do not call it; any production migration stream needs separate review of the historical function.

The Ijegun Parish name/type are seeded from migration source, but its UUID is generated. Local Docker was unavailable, so no database row was queried and the persisted ID remains unknown.

## Remaining boundaries

- Secretary is the approved consent verifier, but no executive permission store or authorization path exists to enforce that designation. No role is assigned by this migration.
- Consent evidence method/provider, capture, storage, access, retention, and external safeguarding requirements remain unspecified. The schema is a status/history foundation only.
- Current submission still rejects ages 16–17; no applicant intake or consent acceptance was activated.
- Review queue, detail access, review actions, approval service, and staff UI do not exist and were not implemented.
- Consent marker accuracy is a trusted server responsibility because DOB is intentionally not persisted. Future submission must set the marker based on the approved server-side eligibility calculation; unknown cases must fail closed. The final approval operation must revalidate the authoritative consent state.
- Technical Director bootstrap, actual parish UUID lookup, hosted Supabase verification, KMS, privacy assessment, and production changes remain outside this stage.

## Files changed

- `modules/applicant-auth/infrastructure/applicant-eligibility.ts`
- `modules/applicant-auth/presentation/auth-forms.tsx`
- `components/applicant/public-membership-information.tsx`
- `supabase/migrations/20261125100000_membership_guidance_consent_foundation.sql`
- `tests/applicant-auth/eligibility.test.ts`
- `tests/applicant-auth/routes.test.ts`
- `tests/applicant/journey.test.ts`
- `tests/database/guidance-consent.test.ts`
- `tests/database/membership-application.test.ts`
- `docs/architecture/APPLICANT_AUTHENTICATION_SPEC.md`
- `docs/architecture/TECHNICAL_DIRECTOR_IDENTITY_BOOTSTRAP.md`
- `docs/architecture/MEMBERSHIP_REVIEW_AUTHORIZATION_POLICY.md`
- `docs/planning/STAGE_3_APPLICATION_SUBMISSION_REQUIREMENTS.md`
- `docs/planning/SPRINT_3_STAGE_3_4B_PREREQUISITE_VERIFICATION_REPORT.md`
- `docs/planning/OPEN_DECISIONS.md`
- `docs/planning/REQUIREMENTS_TRACEABILITY.md`
- `docs/planning/SPRINT_ROADMAP.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_IMPLEMENTATION_REPORT.md`

## KILL-CRITIC

The database guard covers direct approved inserts and transitions. Consent state is private, has no application-role grants, and its history cannot be updated or deleted. State must start pending; final outcomes require a verifier FK, and the database stamps verification time. Duplicate or post-final transitions fail. Approval remains denied for a consent-required application unless a verified state exists. Age/DOB is not persisted or exposed, while the consent-required flag conveys only the requirement. The remaining critical implementation dependency for operational consent verification is a server-side Secretary permission/scope evaluator and a policy-approved evidence source; this stage deliberately creates no bypass around that boundary.

Technical Director identity/bootstrap, the persisted parish UUID, the Secretary authorization evaluator, and the approved consent evidence source remain unresolved. The current result is **not ready for Stage 3.4 review-access implementation** and does not authorize review queue implementation or operational activation. Await the next explicit stage instruction.
