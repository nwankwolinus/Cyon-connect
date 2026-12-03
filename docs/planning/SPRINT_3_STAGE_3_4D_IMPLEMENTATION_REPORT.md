# Sprint 3 Stage 3.4D — Review Queue & Protected Application Detail

**Status:** Local implementation and verification complete; hosted verification not performed.  
**Scope:** Read-only parish-scoped review queue and ordinary application detail access.  
**Hard boundaries:** No review decisions, consent-evidence/safeguarding/audit reader, hosted Supabase operation, deployment, or Stage 3.5 work.

## Baseline and policy

This stage builds on the owner-approved Stage 3.4A authorization policy and the existing local executive appointment, permission grant, parish-scope evaluator, private application schema, consent state, and identity foundations. Secretary, President, and PRO are the approved review authorities. Technical Director/PLATFORM_ADMIN provisioning authority does not imply applicant-data access. PRO detail remains the more restrictive projection and excludes protected sacramental/sensitive fields.

The working tree contained extensive uncommitted and untracked work before this stage. Those files were preserved. This stage added the review-access migration, module, routes, pages, tests, and the documentation addenda listed below. No Git operation that stages, commits, or pushes was performed.

## Implemented behavior

- Added `supabase/migrations/20261127100000_membership_review_queue_and_detail.sql` with three authenticated-only, `SECURITY DEFINER` RPCs. Each has an empty fixed `search_path`, is owned by `postgres`, and has PUBLIC/anon/service-role execution revoked.
- Queue reads require a current `membership_application.queue.read` grant and return only public reference, submission time, reviewable status, applicant display name, screening outcome, resubmission indicator, and a PRO-only `clear`/`blocked` consent gate. The gate contains no evidence metadata; Secretary and President do not receive it through this read path.
- Detail reads require `membership_application.details.read`, use the application's persisted parish scope, exclude the caller's own application, and accept only `submitted`, `under_review`, and `on_hold` records. Unknown, unauthorized, self-owned, out-of-scope, and non-reviewable references return no detail.
- Detail is assembled from explicit nested field allowlists. The PRO projection excludes sex/marital status, address, sacramental fields, DOB/age, evidence, safeguarding, emergency contact, school, and audit/history. The Secretary/President projection includes ordinary address and sacramental fields but still excludes evidence, safeguarding, and audit/history.
- Added server-side routes and pages. Requests are uncached, inputs are bounded/validated, inaccessible references share a generic response, and protected details are rendered through a server component rather than placed in client component state.
- Added a dashboard entry point shown only when a server-side permission hint says queue access is currently available. This hint is not an authorization boundary; both page RPCs enforce authorization independently.
- No approval/rejection, assignment, consent-evidence access, audit access, safeguarding access, or member/account lifecycle operation was added.

## Files created or modified for Stage 3.4D

- `supabase/migrations/20261127100000_membership_review_queue_and_detail.sql` — read-only RPCs and grants.
- `modules/membership-review/domain/review.ts` — strict query and response schemas.
- `modules/membership-review/application/review-contracts.ts` — layer-safe application DTO contracts.
- `modules/membership-review/infrastructure/supabase-review-session.ts` — verified server-session adapter.
- `modules/membership-review/composition.ts` — authenticated RPC composition, validation, and error mapping.
- `modules/membership-review/presentation/review-queue.tsx` — queue filters and cursor navigation.
- `modules/membership-review/presentation/review-application-detail.tsx` — server-rendered ordinary detail projection.
- `app/api/membership-review/route.ts` — queue GET endpoint.
- `app/api/membership-review/[reference]/route.ts` — detail GET endpoint.
- `app/membership-review/page.tsx` — protected queue page.
- `app/membership-review/[reference]/page.tsx` — protected detail page.
- `app/applicant/page.tsx` and `components/applicant/applicant-dashboard.tsx` — conditional review link only.
- `tests/database/membership-review-access.test.ts` — SQL authorization/projection tests.
- `tests/membership-review/routes.test.ts` — HTTP status, cache, and non-disclosure tests.
- `docs/architecture/MEMBERSHIP_REVIEW_AUTHORIZATION_POLICY.md` — current implementation addendum.
- `docs/architecture/PARISH_SCOPED_AUTHORIZATION_ARCHITECTURE.md` — status clarification.
- `docs/planning/REQUIREMENTS_TRACEABILITY.md` — existing-ID implementation trace.
- `docs/planning/SPRINT_ROADMAP.md` — current stage status.
- This report.

## Test and quality results

Record actual command results below before declaring this stage complete. All database tests use synthetic PGlite identities and applications. No hosted queries were executed.

| Check                         | Result                                                                                                                                                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Focused review database tests | Passed: 8 tests, including RPC ownership/path/grants, direct-table denial, scope, self-review, historical state denial, and PRO redaction.                                                                                                                                                       |
| Review route tests            | Passed: 7 tests for uncached responses, input validation, generic denied/missing responses, and failure mapping.                                                                                                                                                                                 |
| Migration parser tests        | Passed: 5 tests. The full PGlite suite also applied all migrations successfully.                                                                                                                                                                                                                 |
| Typecheck                     | `npm run typecheck` passed.                                                                                                                                                                                                                                                                      |
| Architecture check            | `npm run arch:check` passed: 132 modules / 336 dependencies, no violations.                                                                                                                                                                                                                      |
| Lint                          | `npm run lint` passed: 0 errors; 11 warnings in `tests/membership-application/photo-cleanup.test.ts`.                                                                                                                                                                                            |
| Full serial test suite        | Passed: 60 files / 456 tests using one worker. One earlier run was interrupted after revealing the RPC inventory needed updating; the final complete run passed.                                                                                                                                 |
| Production build              | `npm run build` passed; Next.js compiled, type/lint checks ran, and all routes generated.                                                                                                                                                                                                        |
| Bundle scan                   | `npm run security:bundle-scan` passed: 44 client files checked.                                                                                                                                                                                                                                  |
| Secret scan                   | `npm run secrets:scan` passed: 230 files checked.                                                                                                                                                                                                                                                |
| Targeted Prettier check       | All changed TypeScript/TSX and this new report are formatted. Full-file checks also flagged pre-existing formatting drift in `REQUIREMENTS_TRACEABILITY.md` and `SPRINT_ROADMAP.md`; neither whole file was reformatted to avoid unrelated changes. SQL is not supported by configured Prettier. |
| `git diff --check`            | Passed; Git emitted only line-ending normalization warnings for existing working-tree files.                                                                                                                                                                                                     |

## KILL-CRITIC

The hostile review identified and corrected these issues before full verification:

1. A known historical application reference could otherwise have reached the detail RPC. The detail query now restricts results to the active reviewable states.
2. Initial module imports crossed the repository's enforced presentation/composition boundaries. These were replaced with application-layer contracts and a review-local server session adapter; `npm run arch:check` then passed.
3. The PRO projection is constructed from explicit JSON allowlists at nested parish-history and sacramental boundaries; payload subobjects are not returned wholesale.
4. Read RPC grants, fixed search path, function owner, direct private-table denial, immediate revocation and expiry, self-review, scope, and projection redaction have focused local database coverage.

No unresolved critical local defect is currently known. Hosted role/grant state, managed Supabase behavior, deployment, and production readiness are not verified by this local stage.

## Limitations and remaining dependencies

- The migration is local and unapplied to hosted Supabase. Actual hosted executive accounts/grants and managed RLS/runtime behavior remain unverified.
- The current permission evaluator uses the approved canonical parish UUID in its existing implementation; this stage does not redesign multi-parish support or introduce inherited scope.
- Derived consent-gate disclosure is status-only, but its deployment privacy assessment and hosted behavior remain to be verified.
- Consent evidence, safeguarding, business-history, and security-audit access are intentionally absent from these read endpoints.
- No review decision or application lifecycle state transition is available from Stage 3.4D.
- No real applicant reference or identity is included in automated fixtures or changed.

## Disposition

Local implementation and verification are complete. Hosted verification is **NOT RUN**. Stage 3.5 is **NOT STARTED**. No operational intake or cleanup was enabled.
