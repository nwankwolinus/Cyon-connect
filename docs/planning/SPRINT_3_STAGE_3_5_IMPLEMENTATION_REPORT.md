# Sprint 3 Stage 3.5 — Implementation Report

**Scope:** Review decisions, business history and security audit  
**Mode:** Local implementation and verification only  
**Hosted Supabase:** Not accessed  
**Production:** Not accessed  
**Git:** No stage, commit, push or deployment performed

## Outcome

Stage 3.5 integrates the existing protected Stage 3.4D queue/detail and the existing Stage 3.4C.5 approval transaction. It adds human screening and decision controls to the protected detail experience, routes submissions through the existing authorization and eligibility mechanisms, and strengthens failure audit and replay protections. The Project Owner's real application was not queried or used as test data. All database tests use synthetic identities and applications.

The application detail continues to use its public reference. Internal application IDs are resolved only by a service-role-only server function and remain inside server-side adapters. After a decision, the protected read projection can show `approved` or `rejected` so a refresh reflects the committed result; the queue remains limited to reviewable states. The action panel receives only the public reference, status, screening outcome and the permitted status-only consent gate.

## Existing lifecycle reused

- `public.record_membership_application_screening` writes append-only human screening evidence and application history.
- `public.decide_membership_application` and its internal transaction enforce action permission, parish scope, self-review and recusal, screening disposition, application status, idempotency and atomic decision/member association/history/success audit.
- The Stage 3.4C.5 server repository decrypts protected DOB and supplies a short-lived signed assertion; the database revalidates eligibility and verified consent in the approval transaction.
- Rejection requires rationale and creates no member or account. Approval creates or associates the member transactionally, without linking or activating an Auth account and without provisioning executive authority.
- Existing direct-table RLS denial and append-only business/audit histories remain in force.

## Corrections and KILL-CRITIC findings

1. **High — operation replay before current authorization.** The original decision function could return a prior member ID before checking whether the actor still held the action grant. A forward-only corrective migration now locks and checks current detail/action grants, persisted parish, self-review and recusal before any replay. Screening replay likewise requires current authority.
2. **High — internal-ID resolution boundary.** A public authenticated resolver would have exposed an internal application UUID to browser callers. Resolution is now service-role-only in a server-only adapter and independently verifies the server-verified actor's current account, appointment, explicit action grant and exact parish scope. The final mutation RPC repeats authorization.
3. **High — protected DOB material read.** The service-only DOB material function previously relied on an earlier preflight. It now independently verifies the reviewer, reviewable state, recusal and current detail/approve grants, locking those grants while the material is read. The final decision still rechecks them.
4. **Medium — post-decision state visibility.** The detail projection previously excluded terminal decisions, so refreshing after success could not show the committed outcome. It now permits read-only `approved`/`rejected` detail for currently authorized, non-self reviewers; queue visibility and decision operations remain state-restricted.
5. **Medium — audit scope and failed transactions.** Existing audit rows had no persisted parish scope, and failure writes inside a rolled-back transaction would disappear. A trigger now derives scope from the persisted application, and a constrained service-only recorder writes authenticated HTTP-workflow failure categories after rollback. A metadata-only audit read RPC requires the existing audit permission (Technical Director/President policy) and logs the read in the existing authorization audit.

The review found no remaining critical local implementation defect in the tested scope. Failure recording is best-effort if its separate audit transport is unavailable. An authenticated caller who bypasses the HTTP workflow and calls a decision RPC directly can receive a database denial without a transaction-persistent failure event; the database still denies the action. This telemetry limitation remains documented for operational review.

## Security and lifecycle controls

- The routes require a trusted origin, bounded request bodies, `no-store` responses, strict Zod payload schemas and generic error messages.
- Screening and decisions are server-side operations and each mutation uses a payload-bound operation ID. Repeated clicks are disabled; retries with unchanged payload reuse the same key.
- Screening and decision records are append-only. Decision/member association/application history/success audit are written in one database transaction.
- The PRO action component receives no DOB, age, consent evidence, safeguarding information, audit events or full applicant detail. Existing PRO detail projection remains responsible for its restricted fields and returns only the approved status-only consent gate.
- Approval remains blocked for under-16 applicants, missing/unreadable DOB/KMS material, unresolved/mismatched screening, and unverified required consent. Ages 16–17 require verified consent; 18+ have no maximum age.
- Business review history and security audit are distinct. Audit read permission remains separately bounded to Technical Director/President; no audit UI is implemented here.
- No Auth identity, account, member, permission, appointment, hosted row or Storage object was modified by this work.

## Files changed for Stage 3.5

**Migration**

- `supabase/migrations/20261127110000_membership_review_decision_authorization.sql` — forward-only replay authorization, server-only target resolver, current-authority DOB material read, parish-scoped audit metadata and failure recorder, protected audit reader, and final-status detail projection.

**Application and presentation**

- `app/api/membership-review/[reference]/decisions/route.ts` — authenticated approval/rejection route.
- `app/api/membership-review/[reference]/screening/route.ts` — authenticated screening route.
- `modules/membership-review/composition.ts` — strict input validation, action target resolution, mutation orchestration and bounded failure audit call.
- `modules/membership-review/infrastructure/supabase-review-decision-audit.ts` — server-only privileged resolver/failure-audit adapter.
- `modules/membership-review/domain/review.ts` — strict screening/decision contracts and terminal read-status schema.
- `modules/membership-review/presentation/review-application-detail.tsx` — embeds the decision panel with a minimal client projection.
- `modules/membership-review/presentation/review-decision-panel.tsx` — human screening, approval and rejection controls, confirmation, retry and safe feedback.
- `modules/membership-application/composition.ts` — decision repository composition export.
- `modules/membership-application/infrastructure/supabase-membership-approval-repository.ts` — maps protected RPC failures to bounded safe audit categories.

**Tests**

- `tests/database/membership-approval-member-lifecycle.test.ts`
- `tests/database/membership-review-access.test.ts`
- `tests/database/identity.test.ts`
- `tests/membership-review/decision-routes.test.ts`

**Documentation**

- `docs/architecture/MEMBERSHIP_APPROVAL_TO_MEMBER_LIFECYCLE.md`
- `docs/planning/SPRINT_ROADMAP.md`
- `docs/planning/REQUIREMENTS_TRACEABILITY.md`
- `docs/planning/OPEN_DECISIONS.md`
- `docs/planning/SPRINT_3_STAGE_3_5_IMPLEMENTATION_REPORT.md`

## Verification

Results are recorded from actual local runs only. No hosted tests are claimed.

| Check                            | Result                                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| Focused database and route tests | 4 files / 65 tests passed (serial)                                                             |
| Full test suite                  | Passed serially: 61 files / 465 tests                                                          |
| Typecheck                        | Passed                                                                                         |
| Architecture check               | Passed: 136 modules, 353 dependencies, no violations                                           |
| Lint                             | Passed: 0 errors, 11 existing warnings in `tests/membership-application/photo-cleanup.test.ts` |
| Production build                 | Passed: `next build`                                                                           |
| Bundle scan                      | Passed: 46 client files checked                                                                |
| Secret scan                      | Passed: 236 files checked                                                                      |
| Targeted Prettier                | Passed for the 13 changed TypeScript/TSX implementation and test files                         |
| `git diff --check`               | Passed; Git emitted only existing LF-to-CRLF working-copy notices                              |

An initial default parallel Vitest run exhausted Node/V8 memory while launching multiple PGlite databases. The complete serial rerun passed. The initial parallel resource issue is recorded for future test-runner tuning; it does not change the serial result.

## Outstanding limitations and external dependencies

- Hosted Supabase migrations, managed grants/RLS, KMS/Vault configuration and service-role isolation were not verified or exercised. The approved development and production projects were not accessed.
- Real human identity matching remains a human evidence-based review; no matching algorithm or automatic merge was introduced. Existing-member selection still requires an explicitly identified active same-parish member.
- Member identity uniqueness per real person cannot be guaranteed by current available identity attributes. No name/email/phone uniqueness constraint was added.
- Decision correction/reversal, conflict reassignment/fallback policy, and audit telemetry for direct raw-RPC failures remain outside this stage or unresolved as noted in the open-decision register.
- Full true-concurrent-session behavior and managed Supabase behavior require later integration/hosted verification. Local PGlite tests verify transaction constraints and retry paths, not hosted concurrency.
- No audit UI, safeguarding UI, consent evidence UI, notifications, applicant intake activation, cleanup, retention enforcement, photo deletion, account activation or executive provisioning was added.

## Stage boundary

Sprint 3 Stage 3.5 ends after local verification and documentation. Stage 3.6, Stage 3.7 and Stage 3.8 have not started. No Git staging, commit, push, deployment or hosted operation occurred.
