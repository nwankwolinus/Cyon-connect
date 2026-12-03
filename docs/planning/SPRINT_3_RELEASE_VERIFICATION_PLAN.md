# CYON Connect — Sprint 3 Release Verification Execution Plan

**Project:** CYON Connect  
**Scope:** Controlled verification and approved remediation of Sprint 3 release-verification backlog (`R1`–`R7`)  
**Baseline:** Branch `development` @ `7ff7ea381ea7e1082043dcebaa2e023dddf0d1dc` (with preserved 43 modified + 126 untracked files, including `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md`)  
**Status:** PROPOSED EXECUTION PLAN — **STOPPED FOR PROJECT OWNER APPROVAL**  

---

## 1. Execution Principles & Guardrails

1. **Preserve existing work first:** Never run `git reset`, `git checkout --`, `git clean`, `git stash`, or `supabase db reset` against shared/uncommitted directories without an explicit verified backup or Project Owner commit checkpoint.
2. **Non-production isolation only:** Production (`bpooqfgadtbyeduapwyi`) is strictly out of bounds. No real applicant data (including the Project Owner's application) may be queried, modified, approved, or rejected.
3. **No silent test dilution:** Do not skip, weaken, delete, or alter assertions in any database or unit test to make suites pass.
4. **Gate operational activation:** Operational applicant registration/submission (`APPLICANT_REGISTRATION_ENABLED`, `MEMBERSHIP_APPLICATION_SUBMISSION_ENABLED`) remain `"false"` until all release blockers (`R1`, `R2`, `R3`, `R4`, `R5`, `R6`) and KMS/safeguarding prerequisites are formally signed off.

---

## 2. Work Packages & Dependencies

```text
[WP-0: Worktree Checkpoint & Owner Approvals]
   ├──► [WP-1: R2 Complete 74-File / 17-DB Regression]
   ├──► [WP-2: R1 Independent PostgreSQL Concurrency]
   ├──► [WP-3: R5 Online Dependency Advisory Audit]
   ├──► [WP-4: R6 Browser Accessibility & Responsive Checklist]
   ├──► [WP-5: R7 Photo-Cleanup Lint Warning Cleanup (optional/low)]
   └──► [WP-6: R4 Denial Telemetry ADR + Implementation] ──► [WP-7: R3 Non-Prod Managed Supabase Verification]
                                                                    │
                                                                    ▼
                                                    [WP-8: Final KILL-CRITIC & Release Gate]
```

| Package | Backlog ID | Dependencies | Owner Approval Point |
| --- | --- | --- | --- |
| **WP-0** | Pre-execution | None | Approve verification plan, commit/backup strategy for dirty worktree, and non-prod target access. |
| **WP-1** | **R2** | WP-0 | Approve execution venue (CI runner or clean high-memory local session). |
| **WP-2** | **R1** | WP-0, WP-1 | Approve isolated PostgreSQL 17 test container/database and new concurrency test harness. |
| **WP-3** | **R5** | WP-0 | Approve trusted network/CA path or CI audit check; approve any dependency patch PR if high/critical prod findings emerge. |
| **WP-4** | **R6** | WP-0 | Approve manual test checklist execution (or separate approval if Playwright/axe devDependencies are requested later). |
| **WP-5** | **R7** | WP-0 | Optional minor test-file cleanup; approve if zero-warning lint gate is desired. |
| **WP-6** | **R4** | WP-0 | **Mandatory ADR approval** selecting Option B/C/D (or bounded Option A) before any code/migration edits. |
| **WP-7** | **R3** | WP-1, WP-2, WP-6 | **Mandatory deployment approval** before pushing `20261202100000`, `20261202110000`, and any WP-6 migration to `cyon-connect-security-test` (`crfcglxcsnmeovnipnko`). |
| **WP-8** | Release Gate | WP-1 through WP-7 | Final Project Owner release-readiness sign-off. |

---

## 3. Detailed Work Package Specifications

### WP-0 — Worktree Safety & Prerequisites
- **Environment:** Local workspace (read-only snapshot) + GitHub / backup branch if owner approves checkpointing.
- **Steps:**
  1. Confirm `git status --short` and verify `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md` is backed up / excluded from any staging if owner wants it kept untracked.
  2. Confirm whether `development` (`7ff7ea3`) and the working tree should be archived/committed on a verification branch before running any remediation (`WP-5`/`WP-6`).
- **Pass criteria:** Explicit owner authorization recorded; zero uncommitted files lost.
- **Stop condition:** Any unexpected file mutation or merge conflict.

### WP-1 — Complete Database-Backed & Full Regression (`R2`)
- **Required environment:** Clean runner with `>= 4 GB` free RAM (recommended: GitHub Actions `ubuntu-latest`/`windows-latest`, or local Windows session with memory freed and `NODE_OPTIONS="--max-old-space-size=4096"`).
- **Safe execution sequence:**
  1. Run all **57** non-database test files individually with `--pool=threads --maxWorkers=1 --minWorkers=1`.
  2. Run all **17** database test files individually under `tests/database/` with `--pool=threads --maxWorkers=1 --minWorkers=1`:
     - `application-identity-provisioning.test.ts` (6)
     - `canonical-parish-identity.test.ts` (1)
     - `erd.test.ts` (3)
     - `executive-authorization-consent.test.ts` (7)
     - `guidance-consent.test.ts` (6)
     - `identity-review.test.ts` (4)
     - `identity.test.ts` (38)
     - `initial-identity-provisioning.test.ts` (4)
     - `membership-application.test.ts` (18) — if a single process still hits V8 OOM locally due to 19 `freshDb()` instantiations, run in 4 deterministic `-t` partitions covering all 18 tests with zero overlaps and zero omitted tests, and verify sum = 18/18.
     - `membership-approval-member-lifecycle.test.ts` (16)
     - `membership-review-access.test.ts` (9)
     - `migrations.test.ts` (5)
     - `org-units-policy-correction.test.ts` (2)
     - `platform-admin-bootstrap.test.ts` (4)
     - `safety.test.ts` (16)
     - `td-owner-activation.test.ts` (3)
     - `technical-director-workspace.test.ts` (2)
  3. Refresh quality gates on the exact verified tree: `npm run lint`, `npm run typecheck`, `npm run arch:check`, `npm run build`, `npm run security:bundle-scan`, `npm run secrets:scan`.
- **Expected evidence:** Per-file command log showing `74/74` test files passed, `0` failed, `0` unexecuted tests.
- **Pass criteria:** 100% of 74 files and all quality gates pass without weakening assertions.
- **Stop condition:** Any test failure, V8 OOM without complete partitioned/CI execution, or skipped DB suite.

### WP-2 — Independent PostgreSQL Concurrency Verification (`R1`)
- **Required environment:** Ephemeral isolated PostgreSQL 17 instance (Docker container or dedicated local/CI test DB; **never** production or shared hosted data) initialized with `pgcrypto`, `tests/support/supabase-stub.sql` (or Supabase CLI local stack), and all 26 migrations in `supabase/migrations/`.
- **Test scenarios (using synthetic UUIDs and independent `pg` / `postgres` TCP connections with explicit `BEGIN` / barrier synchronization):**
  1. **Approve vs. Approve (distinct `operation_id`s):** Two reviewers/sessions concurrently call `public.decide_membership_application` with valid assertions. Assert exactly 1 succeeds, 1 raises `application_not_decidable` / `application_already_decided`, `members` count increases by 1 (for `new_member`), `application_member_decisions` = 1, `application_member_associations` = 1, `security_audit_events` success = 1.
  2. **Approve vs. Approve (same `operation_id` & payload, same reviewer):** Two concurrent sessions execute identical retry. Assert `applications` `FOR UPDATE` serializes them; one commits (`was_replay = false`) and one returns replay (`was_replay = true`) with identical `decision_id`/`member_id` and no duplicate member/audit.
  3. **Reject vs. Reject:** Two concurrent rejection sessions. Assert exactly 1 commits (`rejected`), 0 members/associations, 1 decision, 1 terminal history, 1 success audit.
  4. **Approve vs. Reject:** Simultaneous barrier on same application. Assert deterministic single winner (`approved` OR `rejected`), never mixed state (0 members if `rejected`; 1 member if `approved`).
  5. **Rollback and Retry:** Session A injects trigger failure during `security_audit_events` insert and rolls back; verify `application_eligibility_assertions`, `members`, `application_member_decisions`, and `applications.status` are completely rolled back; Session B then executes valid approval and succeeds cleanly.
  6. **Permission Revocation During Decision:** Session A enters/executes decision while Session B concurrently calls `revoke_cyon_executive_permission` (or `revoke_cyon_executive_role`). Verify `FOR SHARE OF ap, g` vs revocation update ensures either (a) decision commits *before* revocation takes effect, or (b) revocation commits first and decision fails with `42501` — never a post-revocation commit. Also test revocation between HTTP `read_application_eligibility_material` and `decide_membership_application`.
- **Expected evidence:** Reproducible test script + raw transaction output logs from independent Postgres sessions + post-test invariant assertions.
- **Pass criteria:** All 6 multi-session scenarios satisfy ACID invariants with zero split state or post-revocation commits.
- **Stop condition:** Any split state, duplicate member creation, lost rollback, deadlock without deterministic handling, or post-revocation commit.

### WP-3 — Online Dependency Advisory Freshness (`R5`)
- **Required environment:** Trusted HTTPS connectivity to `https://registry.npmjs.org` with valid system/Node TLS verification (or GitHub Actions CI `dependency-audit` job). Never set `NODE_TLS_REJECT_UNAUTHORIZED=0` or `strict-ssl=false`.
- **Steps:**
  1. Run `npm audit --json` and `npm audit --omit=dev --audit-level=high` against the live registry.
  2. Reconcile any reported advisories against `package-lock.json` and `OPEN_DECISIONS.md` (TD-4), distinguishing production runtime dependencies (`next`, `@supabase/*`, `sharp`, `zod`) from dev-only test/lint tooling.
- **Expected evidence:** Timestamped `npm audit --json` report + triage summary.
- **Pass criteria:** Zero unmitigated Critical/High production vulnerabilities (or explicit owner-approved upgrade/remediation stage if advisories exist).
- **Stop condition:** TLS failure, offline/stale cache substitution, or unaccepted Critical/High production advisory.

### WP-4 — Browser Accessibility & Responsive Verification (`R6`)
- **Required environment:** Local `npm run build && npm run start` (or authorized non-prod staging) accessed via real desktop/mobile browsers (Chromium + Firefox/WebKit), keyboard-only navigation, and screen reader (NVDA on Windows or VoiceOver), using synthetic test fixtures.
- **Checklist:**
  1. **Viewports (`375px` phone, `768px` tablet, `1280px` desktop):** Inspect `/membership-review`, `/membership-review/[reference]`, `/applicant`, `/applicant/register`, `/applicant/sign-in`, `/applicant/form`, `/auth/continue`, `/technical-director`, and `/technical-director/activate` for horizontal overflow, text truncation/clipping, and >= 44px touch targets.
  2. **Review queue (`/membership-review`):** Verify keyboard tab order across search input, status `<select>`, `Apply filters`, `View application` links, and `Previous`/`Next` pagination; verify focus behavior when `busy` hides the list and disables `Previous`/`Next`; verify `aria-busy`, `role="status"` ("Loading applications…"), `role="alert"` + Retry button, and empty vs. filtered-empty messages.
  3. **Review detail & decision panel (`/membership-review/[reference]`):**
     - Verify PRO projection renders only ordinary fields + status-only eligibility gate (`Clear`/`Blocked`), with zero DOB, age, consent evidence, safeguarding, sacramental fields, or internal UUIDs in DOM or network responses.
     - Verify whitespace-only rationale triggers inline `role="alert"` error associated via `aria-describedby` and `aria-invalid="true"`.
     - Verify `window.confirm` displays public `applicationReference` and accurate approval/rejection consequences; test Cancel (returns focus cleanly without API call) and Confirm (submits once, disables duplicate clicks).
     - Verify post-save `router.refresh()` when panel unmounts (`completed = true`): verify focus is not lost in a dead element and status badge reflects `Approved`/`Rejected`.
  4. **Applicant & TD routes:** Verify sign-in -> `/auth/continue` redirect, conditional links on `/applicant`, fail-closed unavailable states, and contrast/screen-reader labels.
- **Expected evidence:** Completed signed checklist with viewport screenshots (no PII/secrets) and defect log.
- **Pass criteria:** Zero WCAG A/AA keyboard/focus/announcement blockers and zero layout/privacy leaks.
- **Stop condition:** Keyboard trap, invisible focus, unannounced error/state change, or sensitive-field leak in DOM/network.

### WP-5 — Existing Lint Warnings (`R7`, Optional / Non-Blocking)
- **Steps:** Under an approved maintenance edit, decide whether to prefix/omit unused mock parameters or adjust ESLint `argsIgnorePattern: "^_"` / mock signatures in `tests/membership-application/photo-cleanup.test.ts` (11 warnings).
- **Pass criteria:** `npm run lint` passes with 0 errors (and 0 warnings if remediated) without altering test assertions.

### WP-6 — Direct-RPC Denial Telemetry Remediation (`R4`)
- **Prerequisites:** Project Owner ADR approval selecting one architecture from Stage 3.9 Report §3 (R4 Option B, C, D, or bounded Option A).
- **Steps:**
  1. Draft ADR documenting selected design, rate-limit/anti-flooding guarantees, privacy constraints, and failure behavior.
  2. Implement approved DB migration and/or server route updates (including closing unlogged failure branches in `decisions/route.ts` / `screening` if in scope).
  3. Add unit, route, and PostgreSQL tests covering: direct-RPC unauthorized denial durability, self-review/recusal denial, duplicate `operation_id` handling, bounded storage/flooding resistance, PII exclusion, and full business-table rollback on denial.
- **Pass criteria:** Denied direct RPCs and HTTP route denials produce bounded, tamper-resistant telemetry without rolling back protection or weakening transaction atomicity.
- **Stop condition:** Any design that commits partial business state on denial, leaks PII, or allows unauthenticated/unbounded audit table flooding.

### WP-7 — Non-Production Managed Supabase Verification (`R3`)
- **Target:** `cyon-connect-security-test` (`crfcglxcsnmeovnipnko`) ONLY. (**Production `bpooqfgadtbyeduapwyi` excluded.**)
- **Prerequisites:** WP-1, WP-2, WP-6 complete locally; explicit Project Owner authorization for pushing `20261202100000`, `20261202110000`, and any WP-6 migration.
- **Non-production verification checklist:**
  1. **Migration reconciliation:** `supabase_migrations.schema_migrations` matches all local `supabase/migrations/*.sql` timestamps 1:1.
  2. **Roles & schema grants:** Verify `anon`, `authenticated`, `service_role`, `authenticator` privileges on `public`, `membership_private`, `authorization_private`, `identity_private` (default deny on private schemas).
  3. **Function security attributes:** Query `pg_proc` for all `public` and private functions: verify `proowner = postgres`, `prosecdef = true` where required, `proconfig` includes `search_path=""`, and `proacl` restricts `service_role`-only functions from `anon`/`authenticated`.
  4. **RLS & policies:** Verify `relrowsecurity = true` on all protected tables and `storage.objects`; verify no unintended permissive `public`/`anon`/`authenticated` policies exist.
  5. **Anonymous & authenticated negative probes:** Using anon key and non-reviewer synthetic user JWT against PostgREST/RPC, confirm 401/403/42501/null denial on queue, detail, screening, decision, audit, and private tables.
  6. **Service-role isolation & Vault/KMS custody:** Execute boolean-only Vault existence/structure/length checks (never print secret values) for `cyon-approval-eligibility-hmac-key`, `cyon-technical-director-bootstrap-v1`, `membership_photo_cleanup_hmac_secret`, `membership_photo_cleanup_url`. Verify `dob-key-provider.ts` behavior and `APP_ENV` guards.
  7. **TD post-migration & Auth settings:** Run `docs/runbooks/TD_POST_MIGRATION_DIAGNOSTICS.sql`; confirm hosted Auth `disable_signup` setting matches policy before any intake activation.
- **Pass criteria:** All 7 hosted verification areas pass with recorded read-only SQL/probe outputs.
- **Stop condition:** Any unexpected grant to `anon`/`authenticated`, missing `search_path`, unencrypted/missing Vault secret, migration drift, or RLS bypass.

### WP-8 — Final KILL-CRITIC & Release Readiness Decision
- Aggregate evidence from WP-1 through WP-7, verify zero unapproved worktree regressions, run final `npm run check` (or partitioned equivalent) + `git diff --check`, and present final release-readiness recommendation to the Project Owner.

---

**HARD STOP:** Do not start WP-0 through WP-8 without explicit Project Owner authorization.
