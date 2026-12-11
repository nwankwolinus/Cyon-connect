# CYON Connect — Sprint 4 KILL-CRITIC & Release-Readiness Audit

**Project:** CYON Connect
**Audit Scope:** Sprint 4 — Attendance Sessions, QR Check-In, Manual Marking, Reconciliation, Corrections & Reporting (`4c46ca7405713ae254a79b2cf5c7169d4f3f58ef`)
**Audit Mode:** Independent Read-Only Technical Audit & Local Non-Destructive Verification
**Audit Date:** 7–8 December 2026
**Overall Gate Verdict:** `CONDITIONALLY APPROVED — LOCAL REMEDIATION COMPLETE`
**Staging Deployment:** **NOT AUTHORISED** until R-5 hosted/staging verification passes
**Sprint 5 Authorization:** **BLOCKED — DO NOT START SPRINT 5** until R-5 is completed and re-audited

---

## 1. Executive Summary

Sprint 4 establishes a clean vertical architecture (`modules/attendance/`) and a default-deny private PostgreSQL schema (`attendance_private`) for parish-scoped attendance sessions, SHA-256-hashed QR check-in, manual marking, paper reconciliation, audited corrections, member history, and session reports. Under adversarial inspection, core identity/eligibility boundaries, `SECURITY DEFINER` search-path hygiene, cryptographic token hashing (`SHA-256` `bytea`), server-clock classification (`present` vs `late`), append-only history/audit triggers, and HTTP origin/payload checks hold up solidly at the SQL and domain layers.

However, **Sprint 4 is not ready for staging verification or Sprint 5 commencement without targeted remediation.** Independent code inspection and verification surfaced **5 High-priority defects/blockers** and **5 Medium-priority gaps**, including:

1. **Attendance Integrity & History Bugs in SQL (`20261204090000_attendance_foundation.sql`):**
   - `correct_attendance_record` allows executives to retroactively fabricate a `previous_status = 'absent'` correction record for a member approved **after** session closure (bypassing `attendance_session_roster_snapshots`).
   - `record_manual_attendance` logs `previous_status = NULL` instead of `'absent'` when `paper_reconciliation` runs on an elapsed unclosed `'open'` session, and blocks closed-session `paper_reconciliation` for snapshotted members whose status later became `'inactive'`/`'archived'`.
2. **Zero Rate Limiting / Brute-Force Protection & Audit Amplification (`app/api/attendance/**`, `TD-6`):** Zero throttling exists on `/api/attendance/qr-check-in` or any attendance endpoint; repeated failed requests invoke `record_attendance_failure_audit` via `service_role`, enabling unbounded `attendance_security_audit` growth.
3. **Bearer QR Secret in URL Query String & Broken Unauthenticated Scan Redirect (`executive-attendance-workspace.tsx`, `app/attendance/scan/page.tsx`):** The raw QR bearer token is embedded in `/attendance/scan?session=...&token=...` (server/proxy log, history, and SSR exposure), unauthenticated scans redirect to `/applicant/sign-in` dropping both parameters, and neither a QR image generator nor a camera scanner exists despite `Permissions-Policy: camera=(self)`.
4. **Zero-Row Report Fallback Flaws & Bypassed `CYON_ACTIVE_PARISH_ID` Config (`supabase-attendance-repository.ts`):** When `get_attendance_session_report` returns 0 rows, the adapter falls back to `listParishSessions({ limit: 100 })`, losing `closedAt` and `paperFallbackNote`, failing beyond 100 sessions, and returning HTTP `200` on `draft`/`cancelled` sessions; RPC calls also omit `p_parish_id` instead of validating `CYON_ACTIVE_PARISH_ID`.
5. **Unproven Multi-Session PostgreSQL Concurrency, Hosted Deployment, & Missing Coverage:** PGlite runs single-connection WASM queries sequentially even under `Promise.allSettled`; **3 of 12** `authenticated` RPCs, **4 of 7** API route files, **all 4** Next.js App Router pages, and **all** end-to-end failure-audit paths have zero database/runtime execution tests.

---

## 2. Audit Baseline & Integrity Verification

Verified locally via read-only Git inspection (`git remote -v`, `git status --short --branch`, `git log`, `git show --stat`) without modifying repository state:

| Baseline Property | Observed State |
| :--- | :--- |
| **Branch & Tracking** | `development...origin/development [ahead 1]` |
| **HEAD Commit** | `4c46ca7405713ae254a79b2cf5c7169d4f3f58ef` (`feat(attendance): implement sprint 4 sessions, QR check-in, manual marking, and reporting`) |
| **Upstream (`origin/development`)** | `eec03190de05a6f6159bbf4a722b8bb430c6e939` (`feat(identity): complete stage 1B.2 application foundation`) |
| **Sprint 4 Commit Footprint** | `42 files changed, 7136 insertions(+), 13 deletions(-)` |
| **Preserved Untracked Assets** | `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md`, `supabase/backups/` (both untouched) |
| **Prerequisite & Carry-Forward State** | Sprint 1B.3 (General API), Sprint 1B.4 (General App Shell/Auth), and Sprint 3 release blockers (hosted DB, independent Postgres concurrency, direct-RPC denial telemetry, browser accessibility, online `npm audit`) remain open (`docs/planning/SPRINT_ROADMAP.md` L14, `docs/planning/SPRINT_3_CLOSURE_REPORT.md` L86–94). |

---

## 3. Verification Provenance Matrix

| Check / Domain | Outcome | Scope & Evidence | Classification |
| :--- | :--- | :--- | :--- |
| Attendance non-DB & DB suites (`tests/attendance/**`, `attendance-foundation.test.ts`, `attendance-erd.test.ts`) | **7 files, 21 tests passed** (`129.51s`, `maxWorkers=1`) | Domain rules (4), services (3), repo adapter (2), routes (3), presentation (2), DB foundation (5), ERD parity (2) against in-memory PGlite. | `Verified locally` / `Verified through automated tests` (PGlite only) |
| Identity DB schema & RPC allowlist (`tests/database/identity.test.ts`) | **1 file, 38 tests passed** (`35.09s`, `maxWorkers=1`) | Verifies all 12 new `authenticated` attendance RPCs and `service_role`-only `record_attendance_failure_audit` in PostgreSQL catalog. | `Verified locally` / `Verified through automated tests` (PGlite only) |
| Complete non-database Vitest suite (`--exclude "tests/database/**/*.test.ts" --pool=threads --maxWorkers=1 --minWorkers=1`) | **65 files, 446 tests passed** (`341.06s`) | All module, boundary, secret, client, config, API route, and presentation unit suites across repository. | `Verified locally` / `Verified through automated tests` (mocked adapters) |
| Remaining 16 DB suites under `tests/database/*.test.ts` | **Not re-executed in this audit** | Claimed `19 files / 153 tests passed` in `SPRINT_4_COMPLETION_REPORT.md` L57; unverified in this audit session due to 7.77 GB host RAM serialization limits. | `Not re-verified locally` *(see provenance)* |
| `npm run lint` (`eslint .`) | **Exit 0** (`0` errors, `11` pre-existing warnings) | Pre-existing warnings remain only in `tests/membership-application/photo-cleanup.test.ts` L29–41. | `Verified locally` |
| `npm run typecheck` (`tsc --noEmit`) | **Exit 0** | Full workspace TypeScript strict check. | `Verified locally` |
| `npm run arch:check` (`depcruise`) | **Exit 0** (`188` modules, `531` dependencies, `0` violations) | Confirms inward clean-architecture boundaries and `no-cross-module-internals` across `modules/attendance/`. | `Verified locally` |
| `npm run build` (`next build`) | **Exit 0** (Next.js `15.5.27`) | All `/attendance/*` pages build as `ƒ` dynamic server routes; 42 app routes/pages traced cleanly. | `Verified locally` |
| `npm run security:bundle-scan` | **Exit 0** (`64` client files checked) | Zero `SUPABASE_SERVICE_ROLE_KEY` or `service_role` JWT leaks in clean `.next/static`. *(Note: Sprint 4 completion report L63 cited `217` files from an uncleaned incremental `.next` cache.)* | `Verified locally` |
| `npm run secrets:scan` & `git diff --check` | **Exit 0** (`325` files checked; diff whitespace clean) | No plaintext secrets or whitespace errors in tracked/untracked workspace files. | `Verified locally` |
| `npm audit --json` | **Failed (`403 Forbidden`)** | Blocked by sandbox network policy against `registry.npmjs.org`; online advisory freshness unverified (`TD-4` open). | `Requires staging verification` / CI network access |
| Multi-connection PostgreSQL concurrency, RLS under real GoTrue JWTs, Vault, KMS, `pgcrypto` schema resolution | **Not run** | `tests/support/db.ts` uses single-connection WASM PGlite + `supabase-stub.sql`. | `Requires staging verification` |
| Browser/mobile DOM, QR camera scanning, keyboard accessibility, proxy/edge cookie handling | **Not run** | No Playwright/jsdom harness in repo; manual browser testing not performed. | `Requires staging verification` & `Requires production operational verification` |

---

## 4. Detailed Audit Findings

### 4.1 High-Severity Findings (Release & Staging Blockers)

#### [H-1] Attendance Integrity & Audit History Defects in SQL Functions
- **Severity:** High | **Classification:** `Verified through static inspection`
- **Locations:**
  - `supabase/migrations/20261204090000_attendance_foundation.sql` (`correct_attendance_record` L1278–1294; `record_manual_attendance` L1125–1148)
  - Contrast with `attendance_private.attendance_session_roster_snapshots` (L727–735), `list_my_attendance_history` (L1384, L1401–1406), `get_attendance_session_report` (L1564–1595)
- **Root Cause & Impact:**
  1. **Fabricated Historical Absence for Post-Close Joiners (`correct_attendance_record` L1285–1290):** When no `attendance_records` row exists on a `closed` or elapsed session, `correct_attendance_record` rejects the member only if `v_member.membership_status <> 'active' and not exists (... attendance_session_roster_snapshots ...)`. Consequently, a member approved and created **after** the session closed (`membership_status = 'active'`, `v_member.created_at > v_session.window_closes_at`, and absent from `attendance_session_roster_snapshots`) passes this check. An executive can "correct" a post-close joiner from fabricated `previous_status = 'absent'` to `'present'`, creating retroactive attendance before membership existed and contradicting `FR-ATT-007` and `attendance-foundation.test.ts` L478–491.
  2. **Missing `'absent'` Previous Status on Elapsed Unclosed `'open'` Sessions (`record_manual_attendance` L1144–1148):** When reconciling paper sheets (`source_kind = 'paper_reconciliation'`) on an `'open'` session whose `window_closes_at` already elapsed (`v_now > v_session.window_closes_at`), both `list_my_attendance_history` (L1384) and `get_attendance_session_report` (L1592) derive `'absent'`. However, `record_manual_attendance` sets `cyon.attendance_correction_previous_status` to `'absent'` only `if v_session.status = 'closed'`, recording `previous_status = NULL` instead of `'absent'` in `attendance_record_history`.
  3. **Inconsistent Eligibility on Post-Close `paper_reconciliation` (`record_manual_attendance` L1130–1133):** Unlike `correct_attendance_record` (L1285–1288), `record_manual_attendance` rejects `v_member.membership_status <> 'active'` unconditionally, blocking reconciliation of a snapshotted parish member who attended on paper while active and later became `'inactive'` or `'archived'` before paper entry occurred.
- **Proposed Remediation:**
  - In `correct_attendance_record` empty-record branch: for `v_session.status = 'closed'`, require `exists (select 1 from attendance_private.attendance_session_roster_snapshots snap where snap.session_id = v_session.id and snap.member_id = v_member.id)`; for elapsed `'open'` sessions, require `v_member.membership_status = 'active' and v_member.created_at <= v_session.window_closes_at`.
  - In `record_manual_attendance`: set `'absent'` history attribution whenever `v_session.status = 'closed' or v_now > v_session.window_closes_at`, and permit closed-session `paper_reconciliation` for members present in `attendance_session_roster_snapshots`.
- **Proposed Verification Experiment (No Code Modified):** In a post-remediation PGlite spec, close a session, insert `lateJoinMember` after closure, invoke `correct_attendance_record` for `lateJoinMember`, and assert rejection (`42501` / `attendance_target_member_ineligible`); similarly verify `paper_reconciliation` on an elapsed unclosed session logs `previous_status = 'absent'`.

---

#### [H-2] Absent Rate Limiting / Brute-Force & Audit Log Amplification Controls
- **Severity:** High | **Classification:** `Verified through static inspection`
- **Locations:**
  - `app/api/attendance/qr-check-in/route.ts` (L13–46) and all routes under `app/api/attendance/**`
  - `modules/attendance/infrastructure/supabase-attendance-audit.ts` (L15–33)
  - `docs/planning/OPEN_DECISIONS.md` (`TD-6`, L47)
- **Root Cause & Impact:**
  - Repository-wide scan (`Select-String` on `app/`, `modules/`, `infrastructure/`) found **zero** rate-limiting, IP/user throttling, or backoff controls (`TD-6` remains open since Sprint 1B).
  - `/api/attendance/qr-check-in` validates every failed attempt against PostgreSQL (`record_qr_attendance`) and on failure triggers `deps.failureAudit.recordFailure` via the `service_role` client (`supabase-attendance-audit.ts` L25), inserting rows into `attendance_private.attendance_security_audit`. An authenticated account (or unauthenticated caller with valid trusted `Origin` header hitting pre-auth/RPC checks) can flood the endpoint to cause database connection contention and unbounded audit-table bloat.
- **Proposed Remediation:** Implement rate limiting on `/api/attendance/qr-check-in` and token-issuance endpoints per user/IP/session (closing `TD-6` for attendance routes) and bound/coalesce repetitive failure-audit writes per caller window.

---

#### [H-3] Bearer QR Token in URL Query String & Broken Unauthenticated Scan Workflow
- **Severity:** High | **Classification:** `Verified through static inspection`
- **Locations:**
  - `modules/attendance/presentation/executive-attendance-workspace.tsx` (L149–151)
  - `app/attendance/scan/page.tsx` (L10–57)
  - `modules/attendance/presentation/member-attendance-portal.tsx` (L25–79)
  - `app/applicant/sign-in/page.tsx` (L7–21), `next.config.ts` (L10–12)
- **Root Cause & Impact:**
  1. **Query-String Secret Exposure:** `ExecutiveAttendanceWorkspace` constructs `/attendance/scan?session=${activeQr.sessionReference}&token=${activeQr.rawToken}`. Carrying `rawToken` in a `GET` query string exposes the live session secret in server/CDN access logs, browser history, copy-shared URLs, and SSR HTML/RSC props (`app/attendance/scan/page.tsx` L55). Although `MemberAttendancePortal` clears React state `setToken("")` after check-in (L74), the browser URL bar continues holding `?session=...&token=...`.
  2. **Broken Unauthenticated Mobile Scan Flow:** `AttendanceScanPage` (`L18–20`) executes `return redirect("/applicant/sign-in")` when unauthenticated. `ApplicantSignInPage` accepts only `?status=...` and renders applicant wording (`"Applicant sign in"`), discarding `session` and `token`. A member scanning a QR code while logged out loses the QR payload and cannot complete check-in after signing in.
  3. **QR Hardware/Visual Capability Mismatch (`FR-ATT-002`, `FR-SEC-019`):** `next.config.ts` L12 grants `camera=(self)` specifically for QR attendance scanning, yet `ExecutiveAttendanceWorkspace` outputs only a text URL string (no scannable QR SVG/Canvas graphic) and `MemberAttendancePortal` accepts only text input (no camera scanner).
- **Proposed Remediation:** Encode QR scan payloads using URL fragment (`#session=...&token=...` so tokens never hit SSR/HTTP server logs) or short-lived QR code rendering read client-side; render an actual QR SVG/Canvas for executives; support an authenticated return redirect on sign-in (validated strictly against allowlisted relative paths); and scrub tokens from browser history immediately upon read.

---

#### [H-4] Zero-Row `getSessionReport` Fallback Defects & Bypassed `CYON_ACTIVE_PARISH_ID` Config
- **Severity:** High | **Classification:** `Verified through static inspection`
- **Locations:**
  - `modules/attendance/infrastructure/supabase-attendance-repository.ts` (L211, L234, L432, L473–496)
  - `infrastructure/organization/operational-parish.ts` (L39–76)
- **Root Cause & Impact:**
  1. **Silent Data Loss & Wrong HTTP Status in `getSessionReport` (`supabase-attendance-repository.ts` L473–496):** Because `get_attendance_session_report` returns one row per roster member, sessions with 0 eligible roster members (or `draft`/`cancelled` sessions where `roster` CTE returns 0 rows) fall back to `listParishSessions({ limit: 100 })`:
     - Hardcodes `closedAt: null` and `paperFallbackNote: null` (erasing persisted session metadata).
     - Fails with `"session_unavailable"` (`409`) whenever the session falls outside the newest 100 sessions.
     - Returns HTTP `200` with an empty roster for `draft` and `cancelled` sessions without distinguishing non-reportable/cancelled state.
  2. **Bypassed `CYON_ACTIVE_PARISH_ID` Resolution:** `supabase-attendance-repository.ts` calls `create_attendance_session`, `list_parish_attendance_sessions`, and `get_my_attendance_actor_capabilities` without passing `p_parish_id` (relying silently on SQL default `'3f1937e0-5f82-44d9-b919-7189649763b2'::uuid`) instead of resolving and validating `CYON_ACTIVE_PARISH_ID` via `infrastructure/organization/operational-parish.ts`. Although `20261126090000` pins that UUID as canonical for SS Joachim & Anne Parish in this migration stream, omitting explicit configuration passing risks silent environment mismatch if `CYON_ACTIVE_PARISH_ID` is configured differently in staging/multi-parish expansion (`FR-SEC-029`, ADR-007).
- **Proposed Remediation:** Expose a dedicated session-metadata query or header projection in `get_attendance_session_report` (or fetch session header explicitly inside the RPC when `roster` is empty), and resolve `CYON_ACTIVE_PARISH_ID` server-side via `resolveOperationalParish()` (passing explicit `p_parish_id` and failing closed on config mismatch).

---

#### [H-5] Unverified Real-PostgreSQL Concurrency, Hosted Environment, & Edge Semantics
- **Severity:** High (Verification / Release Blocker) | **Classification:** `Requires staging verification`
- **Locations:** `tests/support/db.ts` (L11–67), `tests/support/supabase-stub.sql` (L1–58), `tests/database/attendance-foundation.test.ts` (L362–375)
- **Root Cause & Impact:**
  - Every SQL/RLS/trigger test executed against single-instance in-memory WASM PGlite with stubbed `auth`, `vault`, `storage`, `cron`, and `pg_net`.
  - `attendance-foundation.test.ts` L362–375 attempts concurrent QR replay testing using `Promise.allSettled([as(db, ...), as(db, ...)])`. Because `db` is a single PGlite connection sharing session-level `set role` / `set_config` state in a single-threaded queue, queries execute sequentially—**not** concurrently across independent PostgreSQL connections under `READ COMMITTED` MVCC.
  - Real lock-order interactions (`attendance_sessions` `FOR UPDATE`/`FOR SHARE` -> `lock_actor_permission_appointment` `FOR SHARE of ua, ap, grant_row` -> `pg_advisory_xact_lock`), permission-revocation vs QR/manual/close races, GoTrue JWT claim propagation, Supabase `extensions` schema resolution for `pgcrypto`, and Edge middleware cookie behavior on Netlify/Vercel remain unverified.
- **Proposed Verification Experiment:** Before staging sign-off, execute a real PostgreSQL (or non-production staging Supabase) dual-connection test script issuing simultaneous transactions on two separate `pg.Client` connections for: (a) duplicate QR check-in by the same member, (b) simultaneous QR check-in vs `transition_attendance_session_status(..., 'closed')` / `revoke_attendance_qr_tokens`, and (c) simultaneous `revoke_cyon_executive_permission` vs `record_manual_attendance` / `correct_attendance_record`.

---

### 4.2 Medium-Severity Findings

#### [M-1] Missing Self-Marking & Self-Correction Exclusion for Executives
- **Severity:** Medium | **Classification:** `Verified through static inspection`
- **Location:** `supabase/migrations/20261204090000_attendance_foundation.sql` (`record_manual_attendance` L1125–1160; `correct_attendance_record` L1245–1305)
- **Detail:** Unlike Sprint 3's strict self-review prohibition, `record_manual_attendance` and `correct_attendance_record` do not prohibit an executive (`president`, `secretary`, `provost`) from targeting their own `member_id`. An executive can mark themselves `'present'` manually after the QR window closes or alter their own `'late'`/`'absent'` entry to `'present'` (logged with `actor_auth_user_id`, but not prevented or escalated to another executive).

#### [M-2] Significant Unexecuted Code Paths Across DB, API Routes, & App Router Pages
- **Severity:** Medium | **Classification:** `Verified through automated tests` / `Verified through static inspection`
- **Locations:** `tests/database/attendance-foundation.test.ts`, `tests/attendance/routes/attendance-routes.test.ts`, `tests/attendance/presentation/attendance-pages.test.ts`, `tests/attendance/application/attendance-services.test.ts`
- **Detail:**
  1. **3 of 12 `authenticated` SQL RPCs have zero database test execution:** `Select-String` across `attendance-foundation.test.ts` confirmed `0` calls to `revoke_attendance_qr_tokens`, `list_parish_attendance_sessions`, and `get_my_attendance_actor_capabilities`.
  2. **End-to-end failure audit path unverified:** `record_attendance_failure_audit` is tested only via direct `service_role` SQL in `attendance-foundation.test.ts` L685–698; route tests mock `createAttendanceServiceRoot` and service tests mock `failureAudit`, so `createSupabaseAttendanceFailureAuditLogger` has never been exercised end-to-end against PostgreSQL (and raw direct-RPC denials still roll back without telemetry, matching Sprint 3's deferred risk).
  3. **4 of 7 API route endpoints untested in route tests:** `attendance-routes.test.ts` covers only `GET/POST /sessions`, `POST /qr-check-in`, `POST/PATCH /marks`, and `GET /my-history`; `POST /sessions/[reference]/status`, `POST /sessions/[reference]/qr`, `DELETE /sessions/[reference]/qr`, and `GET /sessions/[reference]/report` have zero automated route tests.
  4. **All 4 Next.js App Router pages untested:** `attendance-pages.test.ts` renders components directly with `renderToStaticMarkup`, leaving `app/attendance/{page,scan/page,manage/page,manage/[reference]/page}.tsx` unauthenticated redirects, error fallbacks, and capability checks untested.

#### [M-3] Unreachable UI Navigation & Incomplete Executive/Report Controls
- **Severity:** Medium | **Classification:** `Verified through static inspection`
- **Locations:** `components/applicant/applicant-dashboard.tsx` L42–60; `app/applicant/page.tsx`; `modules/attendance/presentation/executive-attendance-workspace.tsx` L292–330; `modules/attendance/presentation/session-report-panel.tsx` L23, L73
- **Detail:**
  - `Select-String` across `app/`, `components/`, and `modules/` confirmed zero links from `/`, `/applicant`, `/membership-review`, or `/technical-director` to `/attendance` or `/attendance/manage` (expected while Sprint 1B.4 remains incomplete, but blocks realistic staging UAT without manual URL entry).
  - `ExecutiveAttendanceWorkspace` omits UI controls for **Revoke QR** (`DELETE /api/attendance/sessions/[reference]/qr`) and **Cancel Session** (`targetStatus: "cancelled"`).
  - `SessionReportAndMarkingPanel` stores `history` in static `useState(initialHistory)` (`L23`) and never refreshes record audit history after marking or corrections (`refreshReport` L33–38 updates only `report`, and no `/api/attendance/sessions/[reference]/history` endpoint exists).

#### [M-4] Query Scalability (`list_parish_attendance_sessions` & Full-Roster Reports)
- **Severity:** Medium | **Classification:** `Verified through static inspection`
- **Location:** `supabase/migrations/20261204090000_attendance_foundation.sql` (`list_parish_attendance_sessions` L1473–1499; `get_attendance_session_report` L1558–1605)
- **Detail:** `list_parish_attendance_sessions` executes 4 correlated subqueries per session row (up to 400 subqueries per call on `limit = 100`), plus an unindexed `left join` against `public.members` on elapsed unclosed open sessions. `get_attendance_session_report` returns the entire parish roster unpaginated in one payload, which will degrade as parish membership grows and encourages executive workflows to close open sessions promptly only via manual action.

#### [M-5] Blocked Online Dependency Vulnerability Audit & Pre-Existing Advisory Posture
- **Severity:** Medium | **Classification:** `Requires staging verification`
- **Locations:** `package.json` (`next: ^15.5.0`, lockfile resolved `15.5.27`), `.github/workflows/ci.yml` L58–69, `docs/planning/OPEN_DECISIONS.md` (`TD-4`)
- **Detail:** `npm audit --json` failed with `403 Forbidden` due to sandbox registry policy, preventing live advisory verification. `TD-4` already records open moderate/high advisories on `next@15.5.27` / dev dependencies, and `.github/workflows/ci.yml` L61 configures `continue-on-error: true` on `dependency-audit`.

---

### 4.3 Low / Informational Observations

- **[L-1] Pre-Close `attendance_sessions` Timestamp Mutability:** `guard_attendance_session_update()` (`20261204090000_attendance_foundation.sql` L332–368) guards status transitions but does not block mutating `window_opens_at`, `late_after_at`, or `window_closes_at` after a session becomes `open`/`closed`. Currently mitigated because direct table privileges are revoked and no RPC updates window timestamps, though tightening `guard_attendance_session_update()` would provide defense-in-depth.
- **[L-2] `v_now := clock_timestamp()` Captured at `DECLARE` Time:** In `record_qr_attendance` (`L954`), `v_now` is captured before `FOR SHARE` and `pg_advisory_xact_lock` waits, causing minor millisecond skew near exact `late_after_at`/`window_closes_at` cutoffs under lock contention.
- **[L-3] Non-Transactional Failure Audit & Telemetry Gaps:** `attendance-services.ts` L106 swallows `deps.failureAudit.recordFailure` errors without fallback logging, matching best-effort design but omitting telemetry failure observability (`TD-8` open).
- **[L-4] Pre-Existing Lint Warnings & Missing Formatting Gate Enforcement:** `npm run lint` passes with `0` errors and `11` pre-existing `@typescript-eslint/no-unused-vars` warnings in `tests/membership-application/photo-cleanup.test.ts` L29–41; `format:check` is not part of `ci.yml` or `npm run check`.

---

## 5. Mandatory Pre-Staging Remediation Gate

Staging deployment and Sprint 5 remain **blocked** until all five items below are completed and independently re-verified:

| ID | Mandatory Remediation Item | Target Verification |
| :--- | :--- | :--- |
| **R-1** | Fix `correct_attendance_record` post-close joiner fabrication (`attendance_session_roster_snapshots` + `created_at <= window_closes_at` checks) and align `record_manual_attendance` (`previous_status = 'absent'` on elapsed unclosed sessions; allow `paper_reconciliation` on snapshotted closed-session members; optionally enforce self-marking/self-correction policy decision). | **CLOSED LOCALLY:** forward migration and PGlite tests prove rejection and history continuity. |
| **R-2** | Fix `getSessionReport` 0-row fallback in `supabase-attendance-repository.ts` (preserve `closedAt`, `paperFallbackNote`, handle >100 sessions, reject/handle `draft`/`cancelled` properly) and wire `CYON_ACTIVE_PARISH_ID` via `resolveOperationalParish()` explicitly. | **CLOSED LOCALLY:** exact header RPC, repository unit tests, and configured-parish calls verified. |
| **R-3** | Add rate limiting (`429`) on `/api/attendance/qr-check-in` and QR issuance routes (closing `TD-6` for attendance) and move QR token transport out of URL query strings (use fragment/short-lived token handling, scrub browser history, preserve scan context across sign-in, and render an actual QR graphic or remove `camera=(self)` mismatch until implemented). | **CLOSED LOCALLY:** route tests verify `429`; fragment handoff, history scrub, QR SVG, and camera-policy removal verified in build/type tests. Distributed controls remain R-5. |
| **R-4** | Expand test coverage to all 12 SQL RPCs (`revoke_attendance_qr_tokens`, `list_parish_attendance_sessions`, `get_my_attendance_actor_capabilities`), all 7 API route files, all 4 App Router pages, and end-to-end `createSupabaseAttendanceFailureAuditLogger` failure-audit integration. | **CLOSED LOCALLY:** the three missing RPCs, 8 route files, 4 pages, and failure-audit adapter are exercised; hosted execution remains R-5. |
| **R-5** | Execute real PostgreSQL dual-connection concurrency verification (QR duplicate, QR vs close/revoke, executive permission revocation races) and complete full 19-file DB regression + live online `npm audit` against non-production staging infrastructure. | **OPEN:** requires authorized non-production staging infrastructure. |

---

## 6. Final Release Decision

- **Release Gate Verdict:** **`CONDITIONALLY APPROVED — LOCAL REMEDIATION COMPLETE`**
- **Authorization Summary:**
  - **Production / Hosted Supabase (`bpooqfgadtbyeduapwyi`):** Strictly **PROHIBITED** (Sprint 3 blockers + Sprint 4 findings R-1..R-5 unresolved).
  - **Staging Verification Deployment:** **NOT AUTHORISED** until R-1 through R-4 are remediated locally and R-5 staging concurrency/environment verification is formally authorized.
  - **Sprint 5 Commencement:** **NOT AUTHORISED / BLOCKED** until Sprint 4 remediation is completed, re-audited, and closed without High defects.
