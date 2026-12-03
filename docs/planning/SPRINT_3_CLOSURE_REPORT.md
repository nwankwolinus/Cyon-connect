# CYON Connect — Sprint 3 Closure Report

**Sprint:** Membership Application Review  
**Closure decision:** **CONDITIONAL CLOSURE — local implementation stages documented; release and full verification blockers remain.**  
**Closure date:** 28 November 2026  
**Verification reconciliation:** 30 November 2026

## Scope

Sprint 3 established the local foundation for parish-scoped membership application review: authority and scope, applicant identity and consent prerequisites, protected queue/detail access, human screening, approval/rejection, member association, business history/security audit, and staff review UI. This report closes the implementation sprint conditionally; it does not approve operational activation, production deployment, or Sprint 4.

## Baseline

- Branch: `development`
- HEAD: `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7` (`feat(ui): polish applicant journey and motion`)
- `origin/development` tracks the same commit.
- The working tree contains the existing unstaged and untracked work accumulated during prior stages. The index is clean. The user-owned RBAC proposal remains untracked and preserved.

## Stage disposition

| Stage              | Disposition                                                                                                                | Evidence                                                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3.1 / 3.1A         | Baseline assessment and reconciliation documented                                                                          | Stage reports preserved.                                                                                                                                         |
| 3.2 / 3.2A / 3.2B  | RBAC design and owner-approved governance baseline documented                                                              | RBAC architecture and governance closure reports.                                                                                                                |
| 3.3                | Parish scope and authorization architecture documented                                                                     | Stage 3.3 report and architecture artifacts.                                                                                                                     |
| 3.4B / 3.4C / 3.4D | Authorization prerequisites, local identity/consent foundations, and protected review access implemented in local worktree | Individual reports and local migrations; hosted verification not claimed.                                                                                        |
| 3.5                | Review decisions, human screening, append-only business history, and atomic success audit implemented locally              | Stage 3.5 implementation report; direct raw-RPC denial audit gap remains.                                                                                        |
| 3.6                | Staff review interface refinements completed locally                                                                       | Stage 3.6 report; browser/assistive-technology verification remains open.                                                                                        |
| 3.7                | Adversarial local verification performed, conditional                                                                      | Focused security/database tests and new transaction/concurrent-request consistency tests; full suite did not complete.                                           |
| 3.7A               | Verification gaps partly closed, conditional                                                                               | 48 non-database files / 333 tests, production safety 16/16, successful build and local scans; complete database suite and independent-session tests remain open. |
| 3.8                | Final review and risk disposition complete, conditional closure                                                            | See `SPRINT_3_STAGE_3_8_IMPLEMENTATION_REPORT.md`.                                                                                                               |

Historical stage reports are evidence of what those executions reported; they do not imply hosted deployment or operations.

## Architecture and security summary

- Authentication identity, application account, member identity, membership status, account status, executive appointment, and permission grant remain distinct.
- Supabase Auth remains the authentication authority. Approval does not create/activate an Auth account or grant executive authority.
- Review access is authenticated, action-specific, parish-scoped, default-deny, rechecked at mutation, and excludes self-review/recused actors.
- Queue/detail data is projected by reviewer role. PRO receives the approved status-only consent gate without DOB, exact age, consent evidence, safeguarding or restricted sacramental fields.
- Under-16 approval is denied; ages 16–17 require verified consent; adult eligibility has no upper age limit. Approval revalidates eligibility and consent inside the protected transaction.
- Approval/member association/history/success audit are transaction-bound; rejection requires a reason and does not create a member/account. Decision and evidence history are append-only under local database controls.
- The raw direct-RPC denial does not persist its own separate denial audit event. The HTTP workflow makes a bounded server-only best-effort audit call after a denied/failed transaction.
- No hosted Supabase/production behavior, KMS/Vault configuration, managed RLS, or independent PostgreSQL-session concurrency is claimed as verified.

## Verification summary

- Current Stage 3.8: `npm run lint` passed with 11 existing warnings and no errors; `npm run typecheck` passed; `npm run arch:check` passed (137 modules / 354 dependencies); `git diff --check` passed.
- Stage 3.7A: controlled non-database regression batch passed 48 files / 333 tests; destructive-operation safety suite passed 16/16.
- Stage 3.7A: `npm run build` passed; bundle scan checked 46 client files; secret scan checked 239 files.
- Stage 3.7A: offline dependency audit reported 0 known vulnerabilities across 550 dependencies, but cache freshness was unknown. Stage 3.8's online audit failed TLS validation, and the system-CA retry received no response within about 90 seconds.
- Stage 3.7: targeted review/identity/consent suites and lifecycle tests passed as recorded in that report. The full serial test suite and later database-backed suite reruns encountered native Node/V8 memory exhaustion; the entire database-backed test inventory is not verified.
- Independent PostgreSQL approval/rejection races were not tested. A local service required a password that was unavailable; Docker was stopped. No credentials were inspected and no write was attempted.
- No browser/DOM test harness was available; responsive layout, keyboard/focus, dialog, and assistive-technology behavior are unverified.

Exact commands, counts and outcomes are in the Stage 3.7 and Stage 3.7A sections of the Stage 3.7 report and in the Stage 3.8 report.

### Additional targeted verification — 30 November 2026

The following individual test results were supplied by the Project Owner as actual local executions. The original invocation output is not preserved in the repository, so these are recorded with that provenance; they were not rerun for this documentation-only reconciliation. The current test files were inspected to confirm the relevant cases and test inventory.

| Test file | Result | Scope |
| --- | ---: | --- |
| `tests/applicant/journey.test.ts` | 19/19 passed | Includes authorized review-link visibility, unauthorised applicant hiding both link and destination, and authorization-check error propagation. |
| `tests/database/membership-review-access.test.ts` | 9/9 passed | Role/action-specific access, parish isolation, self-review, terminal state, audit permission, least-data detail, consent status, pagination, and anonymous RPC denial. |
| `tests/database/identity-review.test.ts` | 4/4 passed | Foreign-key delete/update behavior, signed-in row-lock restrictions, protected cross-table joins, and documented identity indexes. |
| **Combined targeted result** | **32/32 across 3 files** | Additional targeted verification only; not a full regression run or complete database test inventory. |

### Latest quality-gate reconciliation — 30 November 2026

These latest results were also supplied by the Project Owner as actual local executions. The execution output is not preserved in the repository and the commands were not rerun for this documentation-only reconciliation.

| Command | Supplied result | Provenance / note |
| --- | --- | --- |
| `npm run typecheck` | Passed | Owner-supplied latest local result. |
| `npm run lint` | 0 errors; 11 warnings | Warnings remain in `tests/membership-application/photo-cleanup.test.ts` and concern unused underscore-prefixed mock parameters. They are not removed, suppressed, or reclassified here. |
| `npm run arch:check` | Passed: 137 modules, 354 dependencies | Owner-supplied latest local result. |
| `npm run build` | Passed | Owner-supplied latest local result; the build did not change the observed `git status --short` output. Stage 3.7A's separately recorded build result remains historical evidence. |
| `git diff --check` | Passed | LF-to-CRLF messages were Git conversion warnings, not whitespace-check failures. |
| `git diff --cached --stat` | Empty output | No staged changes were reported. |

These results supplement, and do not replace or aggregate into, the historical Stage 3.7A result of 48 non-database files / 333 tests or the separate 16/16 production-safety suite. They do not establish complete suite coverage, independent PostgreSQL-session concurrency, managed Supabase/RLS/Vault/KMS/service-role behavior, browser accessibility, or current dependency-audit freshness. No online audit pass is claimed; the prior offline audit's advisory cache freshness remains unknown.

## Residual risk disposition

The detailed register is in `SPRINT_3_STAGE_3_8_IMPLEMENTATION_REPORT.md`. The principal open risks are:

1. **Medium — direct-RPC denial audit telemetry:** deferred. It does not bypass authorization, but it weakens accountability. A durable, bounded denial-recording design is required before operational activation.
2. **High verification risk — independent-session concurrency and complete database regression:** blockers for release/full acceptance. Local row locks, uniqueness, and focused PGlite tests are evidence, not substitutes for independent sessions and the incomplete database suite.
3. **High operational risk — managed Supabase/RLS/Vault/KMS verification:** deployment blocker; no hosted verification was performed.
4. **Medium — browser accessibility and online dependency audit freshness:** deferred pending appropriate browser tooling and trusted registry certificate/network access.
5. **Low — existing 11 lint warnings:** deferred, non-blocking; lint has no errors.

No risk is represented as explicitly accepted by the Project Owner. No production or applicant workflow activation is authorized by this closure.

## Sprint 3 acceptance disposition

| Acceptance area                                                                    | Status                                                     | Basis                                                                                                                                    |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Identity/lifecycle separation and approval rules                                   | Locally implemented; focused verification passed           | Stage reports and lifecycle tests.                                                                                                       |
| Parish/action-specific authorization, revocation, self-review, privacy projections | Locally implemented; focused tests passed                  | RLS/RPC and role-projection PGlite tests. Managed platform behavior remains unverified.                                                  |
| Transactional approval/member linkage and append-only evidence                     | Locally implemented; focused rollback/history tests passed | Lifecycle migration and PGlite tests; independent concurrency remains unverified.                                                        |
| Applicant/review regression                                                        | Partial inventory passed                                   | Historical Stage 3.7A: 48 non-DB files / 333 tests; separate latest targeted result: 32/32 across 3 files. Full DB inventory remains unverified due OOM. |
| Build, static scans, typecheck, lint, architecture                                 | Passed locally with stated warnings and scan limits        | Stage 3.7A build/scans and Stage 3.8 checks remain attributed to their reports; additional 30 November quality-gate results above are owner-supplied, not rerun here. |
| Deployment and operational readiness                                               | **Not accepted**                                           | Managed Supabase, KMS/Vault, independent concurrency, full DB tests, fresh dependency audit, and other operational prerequisites remain. |

**Sprint 3 decision: CONDITIONAL CLOSURE.** The planned local implementation sprint is concluded at Stage 3.8. Release readiness and deployment are not approved. The listed blockers must be cleared in a separately authorized verification/release process. Sprint 4 has not started.

No hosted or production operation, applicant decision, account provisioning, migration deployment, stage/commit/push, or application deployment occurred during Stage 3.8.
