# Sprint 3 — Stage 3.7 Security, Concurrency & Database Testing

**Status: CONDITIONAL PASS — local synthetic verification completed; process-resource, true concurrent-session, managed Supabase, and browser verification remain outstanding.**

## Scope and baseline

Stage 3.7 inspected the existing membership review, approval, identity, consent, and staff-interface implementation and extended the existing PGlite lifecycle tests. No application feature, migration, or hosted resource was changed. No real application—including the Project Owner's application—was queried or used as test data.

- Branch: `development`
- HEAD: `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7` (`feat(ui): polish applicant journey and motion`)
- Remote tracking: `origin/development` at the same commit.
- Staging index: clean.
- Working tree: contains extensive pre-existing unstaged and untracked work from prior stages. It was preserved. `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md` remains untracked and untouched.

## Test environment and strategy

`tests/support/db.ts` creates a fresh in-memory PGlite database per database test, applies the local Supabase stub and all migrations in timestamp order, and provides synthetic Auth users and role/JWT helpers. Tests exercised only that isolated local harness. No Supabase project, remote database, or hosted credentials were used.

This fixture can exercise constraints, policies, RPCs, and transaction rollback locally. Its single PGlite connection does not model competing independent PostgreSQL sessions. No browser automation/DOM accessibility tooling is installed in the project.

## Security and database results

The existing suites verified the following using synthetic fixtures:

- **Authorization and RLS:** anonymous denial, authenticated users without grants, private table access restrictions, current permission revocation, role-specific detail projection, protected audit access, and authenticated-only RPC execution.
- **Parish and role boundaries:** exact parish-scoped review grants, cross-parish denial, constrained President delegation, and identity/RLS isolation.
- **Self-review and stale authority:** self-review denial; authorization is rechecked for decisions and idempotent replays after permission revocation.
- **Consent and eligibility:** consent verification restricted to parish-authorized Secretary, repeat verification behavior, approval denial when required consent is not verified, under-16 rejection, minor approval only with verified consent, and fail-closed missing protected DOB material.
- **Identity and database integrity:** unique Auth/account/member relationships, foreign keys, status separation, append-only evidence, default-deny policies, and invalid identity writes are covered by the existing identity and lifecycle suites.
- **Privacy:** queue/detail role projections exclude DOB, exact age, consent evidence, safeguarding and restricted audit data; PRO projection remains status-only for the consent gate.
- **Atomicity:** synthetic trigger failure during approval success-audit insertion rolls back member creation, decision, association, terminal application status, business history, and success audit. Existing submission tests also inject audit failure and verify full rollback.
- **Direct RPC and audit:** unauthorized/revoked direct calls are denied. The known Stage 3.5 limitation remains: a raw authenticated RPC denial itself does not persist a separate denial audit event. HTTP workflow failure recording uses a separate best-effort service-only operation.
- **Errors:** review route tests verify generic responses for authentication and infrastructure failures. They do not establish absence of every possible sensitive value in logs or managed platform diagnostics.

## Concurrency results

A new synthetic test submits competing approve and reject operations against the same application using `Promise.allSettled`, then verifies exactly one terminal decision, one terminal history entry, one successful audit, and that approval alone creates the association/member. On PGlite's single connection this is a serialized competing-request/state-consistency test; it is **not** proof of simultaneous row-lock behavior across independent PostgreSQL sessions.

Existing tests cover same-operation retries, payload conflict, replay after revocation, unique one-outcome-per-application constraints, and invalid terminal transitions. Genuine concurrent approval/approval, rejection/rejection, and approval/rejection races remain unverified until an isolated local PostgreSQL test service with independent sessions is available. No hosted test was attempted.

## Test results

Commands and observed outcomes:

| Command                                                                                                                                      | Result                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx vitest run tests/database/membership-approval-member-lifecycle.test.ts --pool=threads --maxWorkers=1 --minWorkers=1`                    | Pass: 1 file, 16 tests                                                                                                                                                                                          |
| `npx vitest run tests/database/membership-review-access.test.ts --pool=threads --maxWorkers=1 --minWorkers=1`                                | Pass: 1 file, 9 tests                                                                                                                                                                                           |
| `npx vitest run tests/database/executive-authorization-consent.test.ts --pool=threads --maxWorkers=1 --minWorkers=1`                         | Pass: 1 file, 7 tests                                                                                                                                                                                           |
| `npx vitest run tests/database/identity.test.ts --pool=threads --maxWorkers=1 --minWorkers=1`                                                | Pass: 1 file, 38 tests                                                                                                                                                                                          |
| `npx vitest run tests/membership-review --pool=threads --maxWorkers=1 --minWorkers=1`                                                        | Pass: 4 files, 15 tests                                                                                                                                                                                         |
| `npx vitest run tests/database/membership-application.test.ts -t 'submits a minor application' --pool=threads --maxWorkers=1 --minWorkers=1` | Pass: 1 selected test; 16 skipped                                                                                                                                                                               |
| Focused `membership-application.test.ts` submission regression selection                                                                     | Pass: 3 selected tests; 14 skipped                                                                                                                                                                              |
| `npx vitest run tests/database/safety.test.ts --pool=threads --maxWorkers=1 --minWorkers=1`                                                  | Pass after Stage 3.7A recovery: 1 file, 16 tests; production reset/seed guard and dry-run paths were tested without contacting a database.                                                                      |
| `npm test -- --pool=threads --maxWorkers=1 --minWorkers=1`                                                                                   | **Did not complete.** One minor-consent test encountered `Array buffer allocation failed`; that test passed alone. The process later terminated with fatal Node/V8 out-of-memory during the architecture tests. |
| `npm run lint`                                                                                                                               | Pass: 0 errors, 11 existing unused-parameter warnings in `tests/membership-application/photo-cleanup.test.ts`.                                                                                                  |
| `npm run typecheck`                                                                                                                          | Pass.                                                                                                                                                                                                           |
| `npm run arch:check`                                                                                                                         | Pass: 137 modules, 354 dependencies, no violations.                                                                                                                                                             |
| `npm run build`                                                                                                                              | Initially blocked in the sandbox (`spawn EPERM`); subsequently completed successfully through the approved local outside-sandbox execution path.                                                                |
| `npm run security:bundle-scan`                                                                                                               | Pass after Stage 3.7A recovery: 46 client files checked.                                                                                                                                                        |
| `npm run secrets:scan`                                                                                                                       | Pass after Stage 3.7A recovery: 239 files checked.                                                                                                                                                              |
| `npm audit --offline --json`                                                                                                                 | Pass from locally cached advisory data: 550 dependencies, 0 reported vulnerabilities. Offline cache freshness was not independently verified.                                                                   |
| `git diff --check`                                                                                                                           | Executed during baseline verification; passed with Git line-ending conversion warnings for existing modified files.                                                                                             |

The full test command was run once in serial mode to reduce parallel memory pressure. It still exceeded available process memory; affected focused tests were rerun separately. No test failure was suppressed or weakened.

The focused submission regression command was:

```text
npx vitest run tests/database/membership-application.test.ts -t 'stores resumable drafts|commits the application|rolls back every submission record' --pool=threads --maxWorkers=1 --minWorkers=1
```

## Accessibility and browser verification

The repository has no installed Playwright, Cypress, Puppeteer, jsdom, or Testing Library browser/DOM test dependency. Existing server-rendered presentation and cursor tests passed, but no viewport, keyboard/focus, dialog, assistive-technology, or live browser check was possible. These remain unverified; Stage 3.6's manual checklist and limitations remain applicable.

## Remediation and files changed in Stage 3.7

- `tests/database/membership-approval-member-lifecycle.test.ts` — added competing approve/reject consistency coverage with an explicit single-connection limitation, and injected success-audit failure rollback coverage for the full approval aggregate.
- `docs/security/MEMBERSHIP_REVIEW_AUTHORIZATION_THREAT_MODEL.md` — appended the Stage 3.7 local verification matrix and limits.
- `docs/planning/REQUIREMENTS_TRACEABILITY.md` — appended Stage 3.7 evidence against existing requirement identifiers only.
- `docs/planning/OPEN_DECISIONS.md` — retained managed verification, full-concurrency, direct-RPC denial telemetry, and browser testing limitations.
- `docs/planning/SPRINT_ROADMAP.md` — records Stage 3.7 as locally tested but conditional; Stage 3.8 remains not started.

No migration or application source defect was established by the local tests. The test addition did not change business behavior.

## Remaining limitations / KILL-CRITIC

Critical local authorization defects were not found in the tested paths. The main acceptance gaps are environmental and verification-related: full-suite OOM, build/scanner process spawn denial, no independent PostgreSQL sessions, no browser harness, and no managed Supabase verification. The direct raw-RPC denial telemetry limitation is still open. The absence of evidence here is not a claim that hosted behavior is safe or deployed.

**KILL-CRITIC: CONDITIONAL PASS — full serial suite and quality scans/build did not complete in this environment, and true concurrent-session and browser/managed-Supabase verification remain outstanding.**

Stage 3.8 has not started. No Git staging, commit, push, deployment, or hosted operation occurred.

## Stage 3.7A — verification gap closure (28 November 2026)

Stage 3.7A resumed from the same branch and HEAD, preserved the existing working tree, and did not restart implementation or repeat hosted verification.

### Environment and independent database sessions

The in-memory test target remains `freshDb()` from `tests/support/db.ts` (PGlite with synthetic Supabase roles and all local migrations). A local PostgreSQL 16 Windows service was found running at `127.0.0.1:5432`; `pg_isready` reported it accepting connections. The read-only `psql` probe to the default `postgres` database failed with `fe_sendauth: no password supplied`. The local Docker service is stopped. No saved password was read, no database was selected for writes, and no local or hosted data was changed. Therefore independent-session approval/rejection concurrency could not be run safely.

### Resource-controlled regression inventory

Vitest config discovers `tests/**/*.test.ts`; the repository has 63 test files, including 15 under `tests/database`. The 48 non-database files were run one at a time with one worker per Vitest process: **48 files passed, 333 tests passed, zero failures, zero skips**. `tests/database/safety.test.ts` separately passed: **1 file, 16 tests**, exercising production reset/seed guards and dry-run CLI paths without contacting a database.

The per-file command pattern was `node_modules/.bin/vitest.cmd run <test-file> --pool=threads --maxWorkers=1 --minWorkers=1`. The 48-file batch covered:

```text
tests/applicant-auth/eligibility.test.ts
tests/applicant-auth/routes.test.ts
tests/applicant-auth/session-reader.test.ts
tests/applicant-auth/session.test.ts
tests/applicant-auth/sign-in.test.ts
tests/applicant-auth/supabase-applicant-identity-creator.test.ts
tests/applicant/journey.test.ts
tests/architecture/boundaries.test.ts
tests/authorization/current-platform-admin-route.test.ts
tests/authorization/supabase-current-platform-admin-reader.test.ts
tests/health/readiness.test.ts
tests/health/routes.test.ts
tests/homepage.test.ts
tests/identity/api/get-my-identity-route.test.ts
tests/identity/application/get-my-identity.test.ts
tests/identity/domain-contracts.test.ts
tests/identity/infrastructure/supabase-identity-adapters.test.ts
tests/identity/presentation/identity-experience.test.ts
tests/infrastructure/env.test.ts
tests/infrastructure/operational-parish.test.ts
tests/infrastructure/read-bounded-request-body.test.ts
tests/infrastructure/supabase-clients.test.ts
tests/membership-application/applicant-application-repository.test.ts
tests/membership-application/cleanup-request-auth.test.ts
tests/membership-application/cleanup-timeout-fetch.test.ts
tests/membership-application/dob-envelope.test.ts
tests/membership-application/draft-payload.test.ts
tests/membership-application/draft-route.test.ts
tests/membership-application/form.test.ts
tests/membership-application/passport-photo-cleanup-storage.test.ts
tests/membership-application/passport-photo-repository.test.ts
tests/membership-application/passport-photo.test.ts
tests/membership-application/photo-cleanup-route.test.ts
tests/membership-application/photo-cleanup.test.ts
tests/membership-application/photo-upload-route.test.ts
tests/membership-application/submission-domain.test.ts
tests/membership-application/submission-primitives.test.ts
tests/membership-application/submit-route.test.ts
tests/membership-review/decision-routes.test.ts
tests/membership-review/presentation.test.ts
tests/membership-review/queue-cursor.test.ts
tests/membership-review/routes.test.ts
tests/security/existing-auth-identity-manifest.test.ts
tests/security/platform-admin-bootstrap-manifest.test.ts
tests/security/platform-admin-manifest-preparation.test.ts
tests/security/secrets.test.ts
tests/shared/errors.test.ts
tests/shared/logging.test.ts
```

Database-backed migration suites continued to terminate with native Node/V8 `Fatal process out of memory: Zone`, including fresh one-file runs of `application-identity-provisioning.test.ts`, `canonical-parish-identity.test.ts`, `erd.test.ts`, and `identity.test.ts`; the `canonical-parish-identity.test.ts` retry with the fork pool also OOMed. The executive authorization database suite was interrupted after the same repeated failure pattern. These results are failures/limitations, not passes. The other database-backed suites were not run in this follow-up. Previously passing targeted Stage 3.7 database tests remain recorded above, but the complete 63-file inventory is not verified.

### Build, scans, and browser check

`npm run build` completed successfully outside the sandbox; Next.js compiled, typechecked, generated 12 static pages, and collected traces. `npm run security:bundle-scan` passed for 46 client files. `npm run secrets:scan` passed for 239 files. `npm audit --offline --json` reported 0 known vulnerabilities across 550 dependencies using locally cached advisory data; cache freshness was not independently checked. The earlier sandbox `spawn EPERM` was an execution boundary; using the approved outside-sandbox path allowed the build and repository scanners to complete.

No Playwright, Cypress, Puppeteer, jsdom, or Testing Library browser/DOM package is installed. No browser interaction was attempted, so layout, keyboard/focus, dialog, and assistive-technology behavior remain unverified. Manual checklist for a later browser-enabled review:

1. At narrow phone, tablet, and desktop widths, inspect queue, detail, and decision panel for clipping or horizontal scroll.
2. Navigate all filters, pagination, detail links, decision controls, confirmation, and retry using keyboard only; verify visible focus and logical order.
3. Confirm loading, error/retry, success, empty, and filtered-empty states are distinguishable and announced.
4. Confirm confirmation/dialog focus entry, Escape/close behavior where applicable, and focus return.
5. Inspect screen-reader announcements and verify role-projected data remains the only response data shown or exposed.

### Closure result

Build and security-scan gaps from Stage 3.7 are closed locally. Safe independent PostgreSQL concurrency could not be established because the local service requires an unavailable password and Docker is stopped. PGlite-backed suite reruns remain blocked by native OOM; browser verification remains unavailable. No implementation defect was established or source/migration change made in Stage 3.7A. The raw-RPC denial telemetry limitation remains open.

**Stage 3.7A KILL-CRITIC: CONDITIONAL PASS — independent PostgreSQL sessions and the complete database-backed regression inventory remain unverified; browser/accessibility verification also remains unavailable.**

Stage 3.8 remains not started. No hosted or production operation, staging, commit, push, or deployment occurred.
