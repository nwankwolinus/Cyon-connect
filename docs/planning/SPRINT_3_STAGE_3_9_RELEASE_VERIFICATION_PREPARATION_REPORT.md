# CYON Connect — Sprint 3 Stage 3.9 Release Verification Preparation Report

**Project:** CYON Connect  
**Stage:** Stage 3.9 — Read-Only Inspection, Evidence Reconciliation & Verification Planning  
**Classification:** Controlled verification preparation (READ-ONLY)  
**Date:** 3 December 2026  
**Status:** PREPARATION COMPLETE — STOP BEFORE EXECUTION OR REMEDIATION  

---

## 1. Mandate and Non-Negotiable Constraints

Sprint 3 (*Membership Application Review*) was conditionally closed as an implementation sprint at Stage 3.8 (`docs/planning/SPRINT_3_STAGE_3_8_IMPLEMENTATION_REPORT.md`, `docs/planning/SPRINT_3_CLOSURE_REPORT.md`), with release readiness and operational activation explicitly withheld.

This Stage 3.9 inspection was performed strictly **read-only** with respect to application source code, database migrations, test files, Supabase policies/functions, Vault/KMS configuration, environment variables, dependencies, and hosted/production systems. No code, migration, test, dependency, or hosted resource was modified, staged, committed, pushed, or deployed. The user-owned untracked `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md` was preserved untouched.

---

## 2. Actual Repository Baseline vs. Historical Closure Baseline

### 2.1 Observed Current Checkout (3 December 2026)

| Item | Observed Value |
| --- | --- |
| Current branch | `development` |
| Current `HEAD` | `7ff7ea381ea7e1082043dcebaa2e023dddf0d1dc` (`docs: diagnose TD post-migration verification state`) |
| `origin/development` | `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7` (`feat(ui): polish applicant journey and motion`) |
| Upstream tracking status | `## development...origin/development [ahead 1]` |
| Staged changes (`git diff --cached --name-only`) | `0` files (clean index) |
| Unstaged tracked modifications (`git diff --name-only`) | `43` files |
| Untracked files (`git ls-files --others --exclude-standard`) | `126` files (prior to Stage 3.9 report creation; includes `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md`) |
| `npm run lint` (read-only check run in Stage 3.9) | Pass, `0` errors, `11` pre-existing warnings in `tests/membership-application/photo-cleanup.test.ts` |

### 2.2 Baseline Drift & Documentation Reconciliation

Comparison of `SPRINT_3_CLOSURE_REPORT.md` and `SPRINT_3_STAGE_3_8_IMPLEMENTATION_REPORT.md` against the current repository reveals material post-Stage-3.8 state changes that must be accounted for in release verification:

1. **New commit ahead of `origin/development`:** Commit `7ff7ea3` (`docs: diagnose TD post-migration verification state`) sits on top of `80da1cb`, adding `SPRINT_3_STAGE_3_4C_11_POST_MIGRATION_VERIFICATION_INVESTIGATION_REPORT.md`, `docs/runbooks/TD_MANUAL_HOSTED_DEPLOYMENT.md`, `docs/runbooks/TD_POST_MIGRATION_DIAGNOSTICS.sql`, and `docs/runbooks/TD_POST_MIGRATION_READ_ONLY_VERIFICATION.sql`.
2. **Additional untracked/modified workspace work present locally:** The Technical Director workspace and post-login routing work documented in `docs/planning/TECHNICAL_DIRECTOR_WORKSPACE_AND_ROUTING_REPORT.md` (plus `20261202100000_bind_applicant_overview_to_auth_session.sql` and `20261202110000_technical_director_workspace_context.sql`) is present in the local working tree.
3. **Inventory growth since Stage 3.7A / 3.8:**
   - Migrations under `supabase/migrations/`: now **26** `.sql` files (up from 24 at Stage 3.4C.11 owner push report; `20261202100000` and `20261202110000` are undeployed locally).
   - Total test files under `tests/**/*.test.ts`: now **74** files (**17** under `tests/database/`, **57** non-database), up from 63 files (15 database, 48 non-database) recorded in Stage 3.7A.
   - Architecture module/dependency count: Stage 3.8 recorded 137 modules / 354 dependencies; `TECHNICAL_DIRECTOR_WORKSPACE_AND_ROUTING_REPORT.md` records 158 modules / 412 dependencies after TD workspace additions.
4. **Traceability/ID-1 wording reconciliation:** `OPEN_DECISIONS.md` records `ID-1` (`public.members.id` UUID primary key) as **CLOSED** in Stage 3.4C.4, and `REQUIREMENTS_TRACEABILITY.md` marks `FR-MEM-003` as `IMPLEMENTED`, whereas `SPRINT_ROADMAP.md` (Stage 3.4C.3B snapshot) still refers to "unresolved membership identifier format (ID-1/ID-2)". `ID-2` (member-profile PII representation and field-level access) remains **OPEN**. A concise factual Stage 3.9 reconciliation addendum has been appended to `docs/planning/REQUIREMENTS_TRACEABILITY.md` without rewriting historical reports or inventing requirement IDs.

---

## 3. Reconciliation of Controlling Release-Verification Backlog (R1–R7)

### R1 — Independent PostgreSQL Concurrency

- **Status:** `NOT VERIFIED`
- **Inspected implementation & test evidence:**
  - `supabase/migrations/20261127110000_membership_review_decision_authorization.sql`:
    - `public.decide_membership_application(...)` extracts `v_actor := auth.uid()`, acquires `FOR UPDATE` on `membership_private.applications` (line 99), checks self-review (`applicant_auth_id = v_actor`) and `application_review_recusals`, and locks current executive permissions (`authorization_private.lock_executive_permission(...)` using `FOR SHARE OF ap, g` on `executive_appointments` and `executive_permission_grants`) *before* any idempotent replay path or internal decision execution.
    - On `approved` with a signed eligibility assertion, the function verifies the Vault-stored HMAC key (`cyon-approval-eligibility-hmac-key`), re-locks `applications` (`FOR UPDATE`), locks `application_guidance_consent` (`FOR UPDATE`), re-checks recusals and `lock_executive_permission`, verifies `dob_sha256`, `key_version`, `consent_sha256`, `evaluatedOn`, `issuedAt`/`expiresAt`, inserts into append-only `application_eligibility_assertions` (unique `operation_id` and `nonce`), and calls `public.decide_membership_application_internal(...)`.
  - `supabase/migrations/20261126120000_membership_approval_member_lifecycle.sql`:
    - `decide_membership_application_internal` (renamed in `20261126140000`) checks `operation_id` replay/payload digest, acquires `FOR UPDATE` on `applications`, re-checks `operation_id` after lock, checks `status in ('submitted','under_review','on_hold')`, checks `lock_executive_permission`, checks `application_member_decisions` uniqueness, locks `existing_member_id` (`FOR UPDATE`) when `existing_member` is chosen, and writes `application_member_decisions` (`unique (application_id)`), `application_member_associations` (`unique (application_id)`), `applications.status`, `application_history`, and `security_audit_events` atomically.
  - `supabase/migrations/20261126140000_protected_dob_approval_eligibility.sql`:
    - `BEFORE UPDATE` trigger `enforce_guidance_consent_before_approval` verifies an assertion bound to `txid_current()` in the same transaction.
  - `tests/database/membership-approval-member-lifecycle.test.ts`:
    - Exercises single-connection `Promise.allSettled` competing approve/reject (lines 239–301) and synthetic audit-trigger rollback (lines 303–345) against PGlite (`tests/support/db.ts`).
- **Gap:** PGlite is single-connection and serializes async calls; it cannot exercise real concurrent row locking (`FOR UPDATE` / `FOR SHARE`), `READ COMMITTED` snapshot re-evaluation after lock acquisition, `operation_id` / `nonce` unique-constraint races across transactions, rollback-then-retry across sessions, or concurrent `revoke_cyon_executive_permission` / `revoke_cyon_executive_role` races during a decision.
- **Required multi-session test matrix (isolated local PostgreSQL instance, synthetic fixtures only):**
  1. `approve vs approve` (different `operation_id`s, same/different reviewers): exactly one commits (`approved`, 1 decision, 1 association, 1 member if `new_member`, 1 terminal history, 1 success audit); the loser fails deterministically (`application_not_decidable` or `application_already_decided`) with zero side effects.
  2. `approve vs approve` (identical `operation_id` and payload from same reviewer): second session waits on `applications` lock, then replays cleanly (`was_replay = true`) with zero duplicate member/decision/audit.
  3. `reject vs reject` (different `operation_id`s): exactly one commits (`rejected`, 0 members/associations); loser fails deterministically.
  4. `approve vs reject` (simultaneous barriers): exactly one terminal state wins; if `rejected` wins, 0 members/associations/consumed assertions remain; if `approved` wins, 1 member/association commits and rejection fails.
  5. `rollback and retry`: inject failure late in transaction (e.g., audit trigger or deferred constraint) in session A; confirm full rollback including `application_eligibility_assertions` and `members`; then retry in session B with fresh/valid assertion and confirm clean single commit.
  6. `permission revocation during a decision`: session A holds or enters `decide_membership_application` / multi-step preflight while session B executes `revoke_cyon_executive_permission` or `revoke_cyon_executive_role`; verify `FOR SHARE` / transaction serialization prevents a revoked reviewer from committing a decision after revocation commits.

### R2 — Complete Database-Backed Regression

- **Status:** `NOT VERIFIED`
- **Inspected evidence & root cause analysis:**
  - `vitest.config.ts` includes `tests/**/*.test.ts` (74 files total; `testTimeout: 120_000`, `hookTimeout: 120_000`, default worker pool).
  - `tests/database/` contains **17** test files:
    - `application-identity-provisioning.test.ts` (6 tests, 1 `freshDb` in `beforeAll` + `close` in `afterAll`)
    - `canonical-parish-identity.test.ts` (1 test, custom PGlite + `close` in `afterAll`)
    - `erd.test.ts` (3 tests, 1 `freshDb` + `close`)
    - `executive-authorization-consent.test.ts` (7 tests, 1 `freshDb` + `close`)
    - `guidance-consent.test.ts` (6 tests, 1 `freshDb` + `close`)
    - `identity-review.test.ts` (4 tests, 1 `freshDb` + `close`)
    - `identity.test.ts` (38 tests, 1 `freshDb` + `close`)
    - `initial-identity-provisioning.test.ts` (4 tests, 1 `freshDb` + `close`)
    - `membership-application.test.ts` (18 tests, **19** `freshDb()` calls — one per test — with `afterEach` `db.close()`)
    - `membership-approval-member-lifecycle.test.ts` (16 tests, 1 `freshDb` + `close`)
    - `membership-review-access.test.ts` (9 tests, 1 `freshDb` + `close`)
    - `migrations.test.ts` (5 tests, custom PGlite + `close`)
    - `org-units-policy-correction.test.ts` (2 tests, 1 `freshDb` + `close`)
    - `platform-admin-bootstrap.test.ts` (4 tests, 1 `freshDb` + `close`)
    - `safety.test.ts` (10 `it`/16 parameterized cases, no PGlite)
    - `td-owner-activation.test.ts` (3 tests, 1 `freshDb` + `close`)
    - `technical-director-workspace.test.ts` (2 tests, **2** `freshDb()` calls with `afterEach` `db.close()`)
  - **Root cause of native V8 OOM (`Fatal process out of memory: Zone` / `Array buffer allocation failed`):**
    1. Host hardware constraint: Windows 11 x64 machine has **7.77 GB total RAM**, with only **~0.71 GB free physical memory** observed during inspection.
    2. `freshDb()` instantiates a full PGlite WASM Postgres engine and runs `supabase-stub.sql` plus all **26 migrations** sequentially from scratch. When Vitest runs multiple files in parallel (or retains module/WASM allocations across tests in `membership-application.test.ts` with 19 `freshDb()` instantiations, or compiles large TypeScript/Vitest graphs alongside WASM heap), V8 Zone / WASM linear memory exceeds available physical/commit memory.
- **Controlled, evidence-preserving execution strategy:**
  - Do **not** remove tests, weaken assertions, skip DB tests, change test semantics, or hide failures.
  - Run in isolated single-file, single-worker OS processes (`node_modules/.bin/vitest.cmd run <file> --pool=threads --maxWorkers=1 --minWorkers=1`) or `NODE_OPTIONS="--max-old-space-size=4096"` on a clean runner with >= 4 GB free RAM (or GitHub Actions / dedicated CI runner with 7–16 GB RAM), closing idle host applications first if run locally.
  - For `membership-application.test.ts`, if a single 19-`freshDb()` process still hits memory limits on a 7.77 GB Windows host, partition execution via Vitest `-t` test-name filters across 3–4 non-overlapping batches whose union equals all 18 tests (verifying total executed count = 18, skipped = intentional batch complement only, 0 failures), OR run the unpartitioned file in a higher-memory runner. Record per-file exact command, passed/failed/skipped counts, and full manifest reconciliation so all 74 files / all 17 DB files are accounted for.

### R3 — Managed Supabase Security Verification

- **Status:** `NOT VERIFIED`
- **Inspected evidence:**
  - `tests/support/supabase-stub.sql` models only minimal `anon`, `authenticated`, `service_role` roles, a plaintext `vault.decrypted_secrets` table, GUC-based `auth.uid()`/`auth.role()`, a stub `cron.test_jobs` table, and a no-op `net.http_post`. It does **not** model Supabase Vault encryption (`pgsql_sodium`), `authenticator` / `supabase_admin` ownership, PostgREST `pgrst.db_schemas` / role switching, GoTrue `auth.users` signup/confirmation/attack-protection settings, Storage bucket RLS, or `pg_cron`/`pg_net` runtime execution.
  - Migrations define **93** `SECURITY DEFINER` occurrences across the 26 `.sql` files; inspection confirmed all 93 specify `set search_path = ''`.
  - Existing runbook `docs/runbooks/TD_POST_MIGRATION_DIAGNOSTICS.sql` covers TD-specific post-migration checks; Stage 3.4C.11 reported 24 local/remote migrations pushed previously, whereas 26 local migrations now exist (`20261202100000` and `20261202110000` remain unpushed locally).
  - Non-production target per project docs: `cyon-connect-security-test` (`crfcglxcsnmeovnipnko`); production ref (`bpooqfgadtbyeduapwyi`) is strictly excluded.
- **Verification scope required (non-production only, read-only SQL & authorized API probes):**
  - PostgreSQL roles (`anon`, `authenticated`, `service_role`, `authenticator`, `postgres`, `supabase_admin`), default privileges on `public`, `membership_private`, `authorization_private`, `identity_private`.
  - Function ownership (`proowner = postgres`), `prosecdef = true`, `proconfig` containing `search_path=""`, and `EXECUTE` ACLs (`pg_proc.proacl`) confirming `anon`/`PUBLIC` have no access to private or review RPCs, `authenticated` only has intended RPCs, and `service_role`-only functions (`resolve_membership_application_decision_target`, `read_application_eligibility_material`, `record_membership_review_failure`, `submit_membership_application_with_protected_dob`, TD bootstrap/activation RPCs) are revoked from `anon` and `authenticated`.
  - RLS enabled (`relrowsecurity`) and forced/policy checks across all `public`, `membership_private`, `authorization_private`, `identity_private`, and `storage.objects` tables.
  - Anonymous and authenticated direct PostgREST REST/RPC probes confirming default-deny on private schemas/tables and rejection on unauthorized/applicant/cross-parish RPC calls.
  - Service-role isolation and Vault/KMS custody checks (boolean existence/structure/length only — never reading decrypted secrets): `cyon-approval-eligibility-hmac-key`, `cyon-technical-director-bootstrap-v1`, `membership_photo_cleanup_hmac_secret`, `membership_photo_cleanup_url`, plus production/non-production KMS provider configuration (`dob-key-provider.ts` fails closed if `APP_ENV` is `staging`/`production` without `installManagedDobKeyProvider`).
  - Hosted migration history (`supabase_migrations.schema_migrations`) reconciled against all 26 local migration files.

### R4 — Direct-RPC Denial Telemetry

- **Status:** `DEFERRED` (blocks operational activation and full audit-policy acceptance; do not select or implement in Stage 3.9)
- **Inspected evidence:**
  - `public.decide_membership_application`, `public.record_membership_application_screening`, and `public.recuse_from_membership_application` (`20261127110000`, `20261126130000`) are granted `EXECUTE` to `authenticated`.
  - On any authorization, self-review, recusal, state, or eligibility failure, those functions execute `RAISE EXCEPTION`.
  - The HTTP routes (`app/api/membership-review/[reference]/decisions/route.ts` and `modules/membership-review/composition.ts`) invoke `recordReviewFailure(...)` -> `appendReviewFailureAudit(...)` (`service_role` RPC `public.record_membership_review_failure`) *after* the failed RPC returns. Notice also:
    - `recordReviewFailure` catches all errors silently (best-effort).
    - `decisions/route.ts` does not call `recordReviewFailure` when `resolveMembershipApplicationDecisionTarget` returns `conflict` or `unavailable`, or when `decideMembershipApplication` returns `unavailable`.
    - `record_membership_review_failure` enforces `security_audit_review_failure_operation_idx` on `(correlation_id, action)` where `outcome in ('denied', 'failed')`.
- **Why an `INSERT` followed by `RAISE EXCEPTION` in the same transaction rolls back:**
  - In PostgreSQL, all DML statements inside a PL/pgSQL function execute within the caller's active transaction (or an implicit savepoint/subtransaction if enclosed in a `BEGIN ... EXCEPTION` block). When `RAISE EXCEPTION` propagates out of the function to abort the call, PostgreSQL rolls back the entire transaction (or subtransaction), discarding any `INSERT INTO membership_private.security_audit_events` performed before the `RAISE`. Note that `pg_net.http_post` also enqueues rows into a transactional table (`net.http_request_queue`), so `pg_net` writes inside the aborted transaction likewise roll back.
- **Candidate Design Options & Trade-Off Evaluation (For Project Owner / ADR Decision — NOT Selected Here):**

| Criterion | Option A: Sentinel-return RPC (commit audit row, return structured denial instead of `RAISE`) | Option B: Revoke direct `authenticated` `EXECUTE` on mutation RPCs; enforce server-gateway (BFF / Edge) + out-of-band `service_role` audit | Option C: Native PostgreSQL `RAISE LOG` / `pgaudit` platform log shipping + BFF audit | Option D: Hybrid — Gateway-enforced RPC (server-signed request token or `service_role` hop) + bounded PostgreSQL `RAISE LOG` fallback + reliable BFF queue |
| --- | --- | --- | --- | --- |
| **Authenticated actor identity** | Preserved (`auth.uid()`). | Preserved via server `auth.getUser()` passed or asserted via server token. | Preserved (`auth.uid()` in log metadata). | Preserved (`auth.uid()` + server verification). |
| **Permission denial** | Must be mapped carefully; PostgREST returns HTTP 200 unless response GUC is set. | Denied at PostgreSQL ACL (`42501`) before RPC body; HTTP route enforces auth & denies 404/403. | RPC still denies (`42501`); log emitted before `RAISE`. | Denied at both HTTP route and DB boundary. |
| **Self-review & recusal** | Same DB checks, but no exception abort unless subtransaction rollback is managed carefully. | Unchanged inside DB/server checks. | Unchanged inside DB (`RAISE EXCEPTION`). | Unchanged inside DB. |
| **Duplicate event prevention** | Requires `ON CONFLICT DO NOTHING` on `(correlation_id, action)` so duplicate keys don't throw 23505. | Handled in `record_membership_review_failure` unique index. | Log-based; deduplication must occur in log consumer/SIEM. | Handled via unique index in `security_audit_events` + correlation ID in log. |
| **Rate limiting** | **Weak:** Direct PostgREST callers bypass Next.js rate limits. | **Strong:** All mutations traverse controlled HTTP/edge layer where rate limits apply. | Weak for direct PostgREST callers. | **Strong** if direct PostgREST path is gated or rate-limited at API gateway. |
| **Audit flooding** | **High risk:** An unauthorized user calling the RPC with random UUIDs commits unbounded `security_audit_events` rows. | Mitigated at HTTP/edge rate limiter; revoked direct RPC writes 0 rows to `security_audit_events`. | Zero DB table bloat (goes to platform logs), but log volume can spike. | Mitigated at HTTP/edge rate limiter; DB table protected from direct-RPC spam. |
| **Privacy** | Must exclude PII/rationale from committed denial row. | Uses bounded `failure_category` only. | Must never log applicant/reviewer PII or tokens in `RAISE LOG`. | Bounded `failure_category` + UUIDs only; zero PII. |
| **Transaction rollback** | **Risky:** Must guarantee *zero* business/member/history mutations precede the denial return, or manually subtransaction-wrap them. | **Clean:** Mutation transaction rolls back 100%; audit commits in separate transaction. | **Clean:** Mutation rolls back 100%; `RAISE LOG` survives rollback. | **Clean:** Mutation rolls back 100%; audit commits separately. |
| **RPC contract compatibility** | **Breaking:** Changes return type and PostgREST error semantics across repo & tests. | **Breaking for direct `authenticated` RPC callers** (must route via Next.js/BFF). | **Fully compatible** with existing RPC signature and exception behavior. | Compatible if using short-lived server request token or `RAISE LOG`; breaks direct client RPC if revoked. |
| **Service-role isolation** | No `service_role` needed for audit insert. | Moves mutation execution to `service_role` (increases confused-deputy surface unless paired with `auth.uid()` or server-signed token). | Keeps `authenticated` execution for DB mutations; `service_role` stays only on failure recorder. | Keeps `authenticated` execution if server-signed request token is required + `service_role` failure recorder. |
| **Failure behavior** | Audit write failure aborts the RPC (fail-closed or ignored). | Best-effort unless backed by durable outbox/retry; if audit transport fails, alert/fallback log needed. | Platform log delivery depends on managed Supabase log retention/sink. | Dual-layered: durable HTTP audit + Postgres `RAISE LOG` fallback. |

- **Recommendation (for ADR / Project Owner decision):** Prefer **Option D** (or **Option B** with an explicit server-signed context check so `service_role` cannot spoof an arbitrary actor without a verified session) over Option A. Option A introduces high audit-flooding/storage-exhaustion risk on `security_audit_events` and risks partial-mutation bugs if business checks are ever reordered, while `pg_net` cannot survive `RAISE EXCEPTION` rollback. Adding structured, PII-free `RAISE LOG` telemetry + closing the missing `recordReviewFailure` branches in `decisions/route.ts` / `screening` + gating direct PostgREST RPC exposure (or requiring a server-issued short-lived request token) provides defense-in-depth without weakening rollback guarantees.

### R5 — Online Dependency Advisory Freshness

- **Status:** `NOT VERIFIED`
- **Inspected evidence:**
  - `package.json` defines `dependencies` (`@supabase/ssr`, `@supabase/supabase-js`, `next ^15.5.0`, `react ^19.0.0`, `react-dom ^19.0.0`, `sharp ^0.35.5`, `server-only`, `zod`) and `devDependencies` (`@electric-sql/pglite ^0.5.8`, `supabase ^2.120.0`, `vitest ^3.0.0`, `eslint ^9.0.0`, `eslint-config-next ^15.5.0`, `typescript ^5.6.0`, etc.). No custom `npm audit` script exists in `package.json`.
  - `package-lock.json` is present.
  - Node `v24.11.0`, npm `11.6.1`.
  - `.github/workflows/ci.yml` defines `dependency-audit` (`npm audit --omit=dev --audit-level=high`) with `continue-on-error: true`.
  - `docs/planning/OPEN_DECISIONS.md` (TD-4, dated `2026-10-08`) previously recorded 10 vulnerabilities (`next@15.5.27`/`postcss` moderate+high; dev-only `vitest`/`tinypool` and `eslint-config-next` chains), demonstrating that Stage 3.7A's offline audit (`0` vulnerabilities from local cache) cannot be relied upon as fresh.
  - Current sandbox blocks network (`npm ping` -> `E403` / `ENOTFOUND`); Stage 3.8 outside-sandbox `npm audit --json` failed TLS certificate validation and `--use-system-ca` timed out after ~90s.
- **Prerequisite:** Trusted TLS root/proxy certificate path and outbound HTTPS access to `https://registry.npmjs.org` (without disabling `strict-ssl` / `NODE_TLS_REJECT_UNAUTHORIZED`), or execution of the CI `dependency-audit` workflow on `ubuntu-latest` / `windows-latest`.

### R6 — Browser Accessibility and Responsive Verification

- **Status:** `NOT VERIFIED`
- **Inspected evidence:**
  - `package.json` has **no** browser automation or DOM/accessibility testing dependencies (`playwright`, `cypress`, `puppeteer`, `jsdom`, `@testing-library/*`, `axe-core` are all absent).
  - **Staff review interface inspected:**
    - `app/membership-review/page.tsx` & `modules/membership-review/presentation/review-queue.tsx`: `aria-busy`, `role="alert"` on error with Retry button, `role="status"` when loading, labeled search (`aria-label`) & status `<select>`, `min-h-11` / `min-h-10` touch targets, `sm:grid-cols-[1fr_12rem_auto]` responsive filter grid, pagination `nav` with `aria-current="page"`.
    - `app/membership-review/[reference]/page.tsx` & `review-application-detail.tsx` & `review-decision-panel.tsx`: native `<form>`, `<select>`, `<textarea required maxLength={2000}>`, `aria-required`, `aria-invalid`, `aria-describedby`, `role="alert"` inline validation errors, `role={messageIsError ? "alert" : "status"}` / `aria-live`, `window.confirm(...)` native confirmation naming `applicationReference`, `min-h-11` buttons, `sm:grid-cols-2` / `sm:grid-cols-3` layouts.
    - *Potential interactive concerns requiring browser verification:* `window.confirm()` blocks main thread and behaves differently across mobile/assistive tech; after `router.refresh()` on save, focus position and live-region persistence when `ReviewDecisionPanel` returns `null` (`completed === true`) must be observed in a real browser; `ReviewQueue` hides list rows while `busy === true`, requiring screen-reader focus verification when paginating (`Previous`/`Next` click moves focus or stays on disabled button!).
  - **Applicant-facing & TD routes inspected:**
    - `app/page.tsx`, `app/applicant/page.tsx`, `app/applicant/register/page.tsx`, `app/applicant/sign-in/page.tsx`, `app/applicant/registration-confirmed/page.tsx`, `app/applicant/form/page.tsx`, `app/auth/reset-password/page.tsx`, `app/auth/continue/page.tsx`, `app/technical-director/page.tsx`, `app/technical-director/activate/page.tsx`.
    - `modules/applicant-auth/presentation/auth-forms.tsx` uses `aria-busy`, `aria-live="polite"`, `role="status"`, `aria-describedby`.
- **Verification plan:** Complete the structured manual + automated (where authorized in a browser-enabled environment) checklist in `SPRINT_3_RELEASE_VERIFICATION_PLAN.md` across 375px mobile, 768px tablet, and 1280px+ desktop viewports, keyboard-only navigation, focus management, native `confirm` / error states, and screen-reader announcements.

### R7 — Existing Lint Warnings

- **Status:** `CONFIRMED` (harmless test-double parameters; non-blocking)
- **Inspected evidence (`npm run lint` executed 3 December 2026 & `tests/membership-application/photo-cleanup.test.ts` lines 29–42):**
  - `npm run lint` reported **0 errors** and **11 warnings**, all `@typescript-eslint/no-unused-vars` in `tests/membership-application/photo-cleanup.test.ts`:
    - Line 29: `_limit` (`claim` mock signature)
    - Line 30: `_photoId`, `_claimToken`, `_signal` (`complete` mock signature)
    - Lines 33–37: `_photoId`, `_claimToken`, `_category`, `_permanent`, `_signal` (`fail` mock signature)
    - Line 41: `_path`, `_signal` (`storageRemove` mock signature)
  - All 11 are underscore-prefixed positional signature parameters on `vi.fn(...)` test doubles inside `fixture(...)` used only to preserve TypeScript call-signature compatibility for `expect(fn.mock.calls[0]?.[...])`. They represent zero runtime or security defect.

---

## 4. Verification of Existing Workspace Changes (Section 6)

Inspection confirms that the Technical Director activation and workspace-routing artifacts remain present and intact in the local repository without any modification or re-execution:

- **Migrations present:** `20261201090000_non_member_executive_identity.sql`, `20261201100000_owner_authorized_td_activation.sql`, `20261202100000_bind_applicant_overview_to_auth_session.sql`, `20261202110000_technical_director_workspace_context.sql`.
- **Application & presentation files present:** `shared/technical-director-permissions.ts`, `modules/td-activation/*`, `modules/td-workspace/*`, `app/auth/continue/{page,loading}.tsx`, `app/technical-director/{page,loading}.tsx`, `app/technical-director/activate/page.tsx`, `app/api/technical-director/activation/**`, `components/technical-director/technical-director-workspace.tsx`, `middleware.ts` matcher including `/technical-director/:path*`.
- **Authority boundaries preserved:**
  - `get_current_technical_director_workspace_context()` enforces `auth.role() = 'authenticated'`, non-null `auth.uid()`, confirmed email, `account_type = 'non_member_executive'`, `member_id IS NULL`, `account_status = 'active'`, unrevoked parish-scoped `technical_director` appointment, and ceiling-bounded live grants (and is `SECURITY DEFINER`, `set search_path = ''`, owned by `postgres`, granted only to `authenticated`).
  - Technical Director workspace does not grant membership review authority (`app/technical-director/page.tsx` checks `canReadMembershipReviewQueue()` independently), does not link to `public.members`, and remains distinct from applicant identity and executive appointment.
  - Note: `20261202100000` and `20261202110000` are **not yet deployed** to hosted `cyon-connect-security-test` per `TECHNICAL_DIRECTOR_WORKSPACE_AND_ROUTING_REPORT.md` and `SPRINT_3_STAGE_3_4C_11_POST_MIGRATION_VERIFICATION_INVESTIGATION_REPORT.md`.

---

## 5. Separated Future-Functionality Backlog (Not Sprint 3 Release-Verification Blockers)

| Backlog Item | Existing Implementation Evidence | Existing Design / ADR Evidence | Outstanding Decision | Dependency | Classification |
| --- | --- | --- | --- | --- | --- |
| **Safeguarding interface** | Permission `membership_application.safeguarding.read` seeded & included in TD/President ceilings (`20261126100000`). No UI, API route, or safeguarding table exists. | `MEMBERSHIP_REVIEW_AUTHORIZATION_POLICY.md`, `PARISH_SCOPED_AUTHORIZATION_ARCHITECTURE.md`, `REQUIREMENTS_TRACEABILITY.md` (Stage 3.4A). | Safeguarding data model, evidence retention, workflow & authorized viewer UI scope. | Safeguarding procedure approval; TD/President identity provisioning. | **Future implementation stage** (do not promote to Sprint 3 blocker). |
| **Consent evidence interface** | `public.read_application_guidance_consent_evidence(uuid)` and `membership_private.application_guidance_consent_evidence_refs` exist in DB (`20261126100000`); tested in `executive-authorization-consent.test.ts`. No web API route or UI exists. | Stage 3.4A policy (TD, President, Secretary access); `SPRINT_3_STAGE_3_4C_IMPLEMENTATION_REPORT.md`. | Staff UI workflow for viewing/recording consent evidence refs & masking/audit rules. | Consent evidence method/provider decision; Secretary authorization route. | **Future implementation stage** (blocks 16–17 minor operational intake, not Sprint 3 backend closure). |
| **Consent evidence method / provider** | `verify_application_guidance_consent` stores free-text `evidence_reference` + decision (`20261126100000`). No external provider/artifact upload exists. | `OPEN_DECISIONS.md` (Stage 3.1A, 25 Nov 2026: provider authority, verification method & evidence format open). | Confirm authoritative CYON/parish safeguarding consent-provider authority, verification method & format. | CYON/parish safeguarding policy sign-off. | **Future implementation / policy closure**. |
| **Secretary authorization route** | `public.verify_application_guidance_consent` RPC exists (`20261126100000`); no Next.js API route or UI form invokes it yet. | Stage 3.4C report & `SPRINT_ROADMAP.md`. | Expose authenticated Secretary API/UI route for minor guidance-consent verification. | Consent evidence method/provider decision + R3/R1 verification. | **Future implementation stage**. |
| **Reviewer assignment** | `application_review_recusals` exists (`20261126130000`); `assign_cyon_executive_role` / `grant_cyon_executive_permission` RPCs exist (`20261126100000`, `20261201090000`). No case-level reviewer assignment or replacement-reviewer routing UI/API exists. | `20261126130000` comment ("does not assign a replacement reviewer"); `OPEN_DECISIONS.md` (S3D-05). | Case-assignment / reassignment workflow & escalation UX between Secretary and President. | TD activation & executive provisioning UI/CLI. | **Future implementation stage**. |
| **Audit interface** | `public.read_membership_application_review_audit(uuid)` RPC exists (`20261127110000`), restricted to TD/President; no API route or UI exists. | `SPRINT_3_STAGE_3_5_IMPLEMENTATION_REPORT.md` ("no audit UI is implemented here"); `OPEN_DECISIONS.md` (S3D-09). | Audit UI design, pagination, retention/masking policy, and review ownership. | R4 denial telemetry decision & audit retention schedule. | **Future implementation stage**. |
| **Operational application intake** | `APPLICANT_REGISTRATION_ENABLED` & `MEMBERSHIP_APPLICATION_SUBMISSION_ENABLED` both default `"false"` and require `APP_ENV=development` (`infrastructure/config/schema.ts`, `modules/applicant-auth/composition.ts`). | `OPEN_DECISIONS.md`, `STAGE_3_OWNER_APPROVED_REQUIREMENTS.md`, `REQUIREMENTS_TRACEABILITY.md`. | Production/operational go-live approval, hosted Auth signup restriction (`disable_signup`), KMS, retention/DPIA artifacts. | R1–R6 clearance + managed KMS + consent workflow + owner go-live sign-off. | **Release/operational gate & future activation**, not Sprint 3 code verification. |
| **One-person / one-member uniqueness** | `public.members` has no name/email/phone uniqueness (`20261008090000`). Human duplicate screening gate exists (`20261126120000`). | `OPEN_DECISIONS.md` (#3, S3D-06/07), `REQUIREMENTS_TRACEABILITY.md` (`FR-MEM-002`, `FR-SEC-003`). | Duplicate-member merge / identity-repair policy & cross-application matching evidence procedures. | Stakeholder policy decision #3 & member profile fields (`ID-2`). | **Future implementation stage** (policy open). |
| **Member profile fields (`ID-2`)** | `public.members` stores `id`, `org_unit_id`, `org_unit_type`, `membership_status`, timestamps only (`20261008090000`). Application PII stays in `membership_private.application_data`. | `OPEN_DECISIONS.md` (`ID-2` OPEN), `REQUIREMENTS_TRACEABILITY.md` (`FR-MEM-006`, `FR-MEM-012` DEFERRED). | Technical design of member-profile PII tables and field-level access/self-service editing (`FR-MEM-007/008`). | Engineering + Secretary design for `ID-2`. | **Future implementation stage** (Sprint 2/later profile increment). |
| **Membership identifier format (`ID-1` / `ID-2`)** | `public.members.id` UUID primary key implemented (`20261008090000`). | `OPEN_DECISIONS.md`: **`ID-1` CLOSED** (Stage 3.4C.4: opaque UUID, no separate display number); **`ID-2` OPEN** (PII representation). | No action on `ID-1` unless Project Owner requests a separate human-readable display ID; `ID-2` remains open. | `ID-2` profile design. | **`ID-1` closed; `ID-2` future implementation stage**. |

---

## 6. Local Environment & Resource Assessment

| Resource / Tool | Observed State (3 December 2026) | Impact on Verification |
| --- | --- | --- |
| **Operating System** | Windows 11 x64 (`win32`, release `10.0.26200`) | Windows path/CRLF/process-spawn constraints apply. |
| **Node.js / npm** | `v24.11.0` / `npm 11.6.1` | Meets `engines.node >= 20.9.0`. |
| **CPU / Memory** | `8` logical CPUs; **`7.77 GB` total RAM**, **`~0.71 GB` free physical RAM** | **Primary cause of R2 PGlite OOM.** Insufficient free RAM for parallel or high-instantiation PGlite runs locally. |
| **Repository Size** | `~3.43 MB` (excluding `node_modules`, `.git`, `.next`) | Lightweight source tree; memory pressure comes from PGlite WASM + Vite/Vitest transforms. |
| **Test Runner** | Vitest `3.0.0` (`vitest.config.ts`: `environment: "node"`, 120s timeouts, 74 test files) | Requires `--pool=threads --maxWorkers=1 --minWorkers=1` and per-file isolation locally. |
| **PostgreSQL** | TCP `127.0.0.1:5432` listening (`Test-NetConnection` = `True`); `psql` not on `PATH`; no test credentials configured/inspected | Cannot run R1 without an explicitly authorized isolated test database URL/credentials or Docker/CI Postgres service. |
| **Docker** | CLI `Docker version 29.1.2` installed; daemon pipe `//./pipe/docker_engine` unavailable / stopped | Local `supabase start` or containerized Postgres unavailable until Docker Desktop is started by the user. |
| **Supabase CLI** | Installed as devDependency (`supabase ^2.120.0`); sandboxed `npx supabase` blocked creating `C:\Users\DELL\.supabase` (`EPERM`); Stage 3.4C.11 noted external API network error | Hosted read-only diagnostics must run either via authenticated Supabase Dashboard SQL Editor or authorized non-sandboxed CLI with valid access token. |
| **Browser Tooling** | None installed (no Playwright, Cypress, Puppeteer, jsdom, Testing Library, axe-core) | R6 requires manual browser/screen-reader execution or running an external/separately approved browser harness against a local/staging server. |
| **npm Registry Connectivity** | Sandbox blocks outbound network (`npm ping` -> `E403` / `ENOTFOUND`); Stage 3.8 unsandboxed run hit TLS validation error and 90s timeout | R5 requires trusted network/TLS CA path or GitHub Actions CI `dependency-audit` run. |

**Least disruptive safe verification environment:**
1. **R2 (Full regression):** GitHub Actions (`ubuntu-latest` / `windows-latest`, 7–16 GB RAM) or a clean local session with non-essential apps closed, executing isolated single-file Vitest processes (`--pool=threads --maxWorkers=1 --minWorkers=1`), partitioning `membership-application.test.ts` if needed.
2. **R1 (Independent PostgreSQL concurrency):** Ephemeral, isolated non-production PostgreSQL 17 instance (matching `supabase/config.toml` `major_version = 17` and Supabase `pgcrypto` + `supabase-stub.sql` + all 26 migrations) — either local Docker PostgreSQL (`docker run` / `supabase start` once user starts Docker) or CI Postgres service container — using synthetic fixtures only.
3. **R3 (Managed Supabase verification):** Read-only SQL diagnostics + non-production API probes strictly against `cyon-connect-security-test` (`crfcglxcsnmeovnipnko`) **after** Project Owner authorizes pushing `20261202100000` and `20261202110000` (or verifying pre-push state separately). Production (`bpooqfgadtbyeduapwyi`) remains strictly untouched.
4. **R5 (Dependency audit):** Trusted network / CA environment or GitHub Actions `ubuntu-latest` running `npm audit --json` and `npm audit --omit=dev --audit-level=high`.
5. **R6 (Accessibility & responsive UI):** Local `next start` / `next dev` (or non-production preview URL) tested with real desktop/mobile browsers + keyboard + NVDA/VoiceOver + browser DevTools/Axe extension (without installing dependencies into `package.json` unless separately approved).

---

## 7. KILL-CRITIC Threat & Release-Readiness Review

Findings strictly distinguish **confirmed defects**, **unverified security properties**, **verification infrastructure limitations**, **documented design limitations**, and **future functionality**.

| # | Question / Threat Scenario | Severity | Classification | Evidence & Finding |
| --- | --- | --- | --- | --- |
| 1 | Concurrent review decisions creating inconsistent outcomes | **HIGH** | **Unverified security property** | `decide_membership_application` uses `FOR UPDATE` on `applications` and `unique (application_id)` on decisions/associations, plus `FOR UPDATE` on `existing_member`. Single-connection PGlite cannot test true parallel transaction locking, `READ COMMITTED` re-reads, or `operation_id`/`nonce` races across independent sessions (R1). |
| 2 | Revoked reviewer completing a decision | **HIGH** | **Unverified security property** | `20261127110000` fixes replay-before-auth and acquires `lock_executive_permission` (`FOR SHARE OF ap, g`) before internal execution. However, the HTTP approval flow checks permissions across multiple transactions (`resolve` -> `preflight` -> `read_application_eligibility_material` -> `decide_membership_application`), and concurrent `FOR SHARE` vs `revoke_*` `UPDATE` locking across independent sessions is unverified (R1). |
| 3 | Same application producing multiple members | **MEDIUM** | **Unverified security property** (per application) / **Future functionality** (per person) | Schema enforces `unique (application_id)` on `application_member_decisions` and `application_member_associations`. Independent-session race behavior is unverified (R1). Cross-application / cross-account person uniqueness (`FR-MEM-002`) is a documented design limitation / future functionality. |
| 4 | Denied direct RPC avoiding intended audit trail | **MEDIUM** | **Confirmed design limitation** | `decide_membership_application`, `record_membership_application_screening`, and `recuse_from_membership_application` are granted to `authenticated` and `RAISE EXCEPTION` on denial, rolling back any transaction-local audit insert. Direct PostgREST callers bypass Next.js `recordReviewFailure`. Even in HTTP routes, failure logging is best-effort and omitted on `target.kind === "conflict"` / `"unavailable"` and `outcome.kind === "unavailable"` in `decisions/route.ts` (R4). |
| 5 | Applicant accessing protected reviewer data | **HIGH** | **Unverified security property** (hosted) | Locally verified in PGlite (`membership-review-access.test.ts`), with `applicant_auth_id <> v_actor`, private-schema revokes, and allowlisted projections. Managed Supabase PostgREST exposure, grants, and real JWT handling remain unverified (R3). |
| 6 | Reviewer accessing another parish's application | **HIGH** | **Unverified security property** (hosted) | Locally verified in PGlite and pinned to exact persisted parish UUID (`3f1937e0-5f82-44d9-b919-7189649763b2`) and `org_unit_type = 'parish'`. Hosted data/grants/RLS remain unverified (R3). |
| 7 | Service-role privileges used from client context | **HIGH** | **Unverified security property** (hosted runtime/Vault/KMS) | Client-bundle scan (53 files in TD report) and `arch:check` pass locally, and privileged adapters import `server-only`. However, hosted environment variable separation, Vault secret ACLs, and production KMS provider injection (`dob-key-provider.ts` throws `dob_kms_provider_unavailable` if `APP_ENV` is `staging`/`production` without `installManagedDobKeyProvider`) are unverified (R3). |
| 8 | Managed Supabase behavior differing from local test assumptions | **HIGH** | **Unverified security property** | `supabase-stub.sql` mocks `vault.decrypted_secrets` as a plain table, stubs `pg_cron`/`pg_net`, omits GoTrue Auth (where hosted `disable_signup=false` previously diverged from `supabase/config.toml`'s `false`), and omits `authenticator`/`supabase_admin`/Storage policies. Also migrations `20261202100000` and `20261202110000` are undeployed (R3). |
| 9 | Test suite appearing green while DB tests remain unexecuted | **HIGH** | **Confirmed verification infrastructure limitation** | Vitest discovers 74 files (17 DB), but low free RAM (0.71 GB of 7.77 GB) + 19 `freshDb()` calls in `membership-application.test.ts` cause V8 Zone OOM. Neither Stage 3.7A nor TD workspace verification completed all 17 DB files in one verified baseline pass (R2). |
| 10 | Successful build concealing inaccessible or broken interactive UI | **MEDIUM** | **Unverified security/quality property** | `next build` and SSR tests do not verify DOM focus management, `window.confirm` behavior, disabled-button focus loss on queue pagination, live-region announcements on panel disappearance, or mobile/tablet layouts across `/membership-review*`, `/applicant*`, `/auth/continue`, and `/technical-director*` (R6). |
| 11 | Stale dependency audit reporting zero vulnerabilities | **MEDIUM** | **Confirmed verification infrastructure limitation** | Stage 3.7A offline cache reported 0 vulnerabilities while Stage 3.8 online audit failed TLS validation and timed out; historical `OPEN_DECISIONS.md` TD-4 showed 10 advisories; CI treats `dependency-audit` as `continue-on-error: true` (R5). |
| 12 | Loss of existing uncommitted work during verification | **HIGH** | **Confirmed operational/worktree risk** | Working tree has 43 modified files and 126 untracked files (including Sprint 3 implementation and user-owned `SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md`), plus `development` is `[ahead 1]` of `origin/development`. Any destructive git/Supabase reset command would cause data loss. |

---

## 8. Open Decisions Requiring Project Owner Approval

1. **R4 Architecture / ADR Decision:** Select one durable, rate-bounded direct-RPC denial telemetry design (Option B, Option C, Option D, or Option A with anti-flooding controls) and authorize a formal ADR + implementation stage before operational activation.
2. **R1/R3 Verification Environment Authorization:** Authorize (a) starting local Docker / spinning up an isolated local PostgreSQL 17 test container (or CI Postgres runner) for R1, and (b) deploying pending migrations `20261202100000` & `20261202110000` to `cyon-connect-security-test` (`crfcglxcsnmeovnipnko`) and running read-only R3 diagnostics (plus resolving the Stage 3.4C.11 TD activation state).
3. **R2/R5 Execution Venue:** Approve running the full 74-file regression suite and online `npm audit` on a clean higher-memory runner or GitHub Actions CI if local TLS/memory remains constrained.
4. **Repository Hygiene / Commit Strategy:** Decide when and how to checkpoint/commit the preserved 43 modified + 126 untracked files on `development` (excluding `SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md` if intended to stay local) so Sprint 3 work is not exposed to accidental loss.
5. **Production KMS & Operational Intake Preconditions:** Confirm whether a managed KMS adapter (`installManagedDobKeyProvider`) is scoped for a dedicated Stage 3.10+ / release-hardening stage before any `staging`/`production` deployment (`APP_ENV=development` local keyring only).

---

**KILL-CRITIC: PASS — READY FOR RELEASE-VERIFICATION EXECUTION PLANNING**  
*(All baseline facts, implementation behavior, R1–R7 gaps, environment limits, and threats are reconciled without altering code, migrations, tests, dependencies, or hosted state.)*
