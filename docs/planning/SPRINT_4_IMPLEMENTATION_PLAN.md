# CYON Connect — Sprint 4 Implementation Plan
## Attendance Sessions, QR and Manual Attendance

**Project:** CYON Connect  
**Sprint:** 4  
**Branch:** `development`  
**Status:** LOCAL REMEDIATION COMPLETE — HOSTED/STAGING VERIFICATION BLOCKED
**Requirements Baseline:** CYON-FRS-001 v1.0 (`docs/planning/REQUIREMENTS_TRACEABILITY.md`)

---

## 1. Sprint 4 Objective & Increment

Deliver the parish-scoped attendance foundation and end-to-end attendance workflow:

```text
Authorised Attendance Session (Meeting-Linked)
      ↓
Session-Specific Time-Limited QR Attendance (Member Self Check-In)
      ↓
Administrative Manual Marking & Paper Reconciliation (Present / Late / Excused)
      ↓
Post-Window Derived Absence, Audited Corrections, Member History & Executive Reports
```

Out of scope (explicitly excluded per BR-CC-017): monthly dues/financial allocation (Sprint 5), financial ledger/reconciliation (Sprint 6), Events & RSVP modules (Sprint 7), announcements/social community/messaging/notifications/faith formation/welfare (Sprints 7–10), mobile app (Later), and unapproved executive/RBAC expansion.

---

## 2. Requirements Mapping (`CYON-FRS-001 v1.0`)

| FRS ID | Requirement Summary | Sprint 4 Artifact / Enforcement Boundary |
| :--- | :--- | :--- |
| `FR-ATT-001` | Authorised executives create attendance sessions associated with meetings. | `attendance_private.attendance_sessions` + `public.create_attendance_session` (`attendance.session.create`), parish-scoped. |
| `FR-ATT-002` | Session-specific QR attendance. | `attendance_private.attendance_qr_tokens` bound strictly to `session_id` + parish `org_unit_id`. |
| `FR-ATT-003` | Only authenticated members with valid status record QR attendance. | `public.record_qr_attendance` enforces verified `auth.uid()`, active `user_accounts` (`account_type = 'member'`), active `public.members`, and matching parish. |
| `FR-ATT-004` | QR attendance uses session association, limited validity, and timestamp checks. | Token digest match, session match, `status = 'open'`, unrevoked token, `[issued_at, expires_at]`, server `clock_timestamp()` within `[window_opens_at, window_closes_at]` (`<= late_after_at` = `present`, else `late`). |
| `FR-ATT-005` | Administrative manual attendance marking supported. | `public.record_manual_attendance` gated by `attendance.record.manual_mark` within exact parish scope. |
| `FR-ATT-006` | Attendance supports `Present`, `Late`, and `Excused`. | Explicit `attendance_status` constraint + QR/manual/reconciliation workflows. |
| `FR-ATT-007` | `Absent` derived after attendance window closes where no valid attendance exists. | Zero `absent` rows created while session is `draft`, `open` within window, or `cancelled`; derived at query/report time after `status = 'closed'` or `clock_timestamp() > window_closes_at` for eligible parish members active at window close. |
| `FR-ATT-008` | Members view own attendance history. | `public.list_my_attendance_history` (`authenticated`, active member account + matching member ID only). |
| `FR-ATT-009` | Authorised executives view attendance reports. | `public.get_attendance_session_report` & `public.list_parish_attendance_sessions` gated by `attendance.report.read` / `attendance.session.read`. |
| `FR-ATT-010` | Paper/manual fallback and authorised reconciliation supported. | Session `paper_fallback_enabled` flag + `paper_reconciliation` source kind in `record_manual_attendance` (works during `open` or `closed` non-cancelled sessions with mandatory evidence reference). |
| `FR-ATT-011` | Attendance corrections restricted and audited. | `public.correct_attendance_record` gated by `attendance.record.correct`, mandatory non-empty reason, no silent overwrite, append-only `attendance_record_history` + `attendance_security_audit`. |
| `FR-SEC-019` | QR attendance requires authenticated membership, session, validity, timestamp checks. | Enforced end-to-end in `record_qr_attendance` and HTTP route; QR never authenticates a caller. |
| `FR-SEC-001/002/008/009/010/011/024/026/027/029/030`, `FR-AUD-001–004`, `BR-CC-001/002/003/008/012–017` | Auth, RBAC ceiling+grant, backend authority, object/parish scope, immutability, attribution, append-only audit. | Reuses `authorization_private.has_executive_permission` / `lock_executive_permission`, `public.user_accounts`, `public.members`, `public.org_units`, and atomic history/audit triggers. |

---

## 3. Dependency Assessment (Sprint 1B.3 / 1B.4 & Existing Foundation)

- **Sprint 1B.3 (General API) & Sprint 1B.4 (General Frontend):** Unfinished stages; remain marked unfinished and are **not** declared complete by Sprint 4.
- **Boundary Compliance:** Per `.dependency-cruiser.cjs` (`no-cross-module-internals`), `modules/attendance` will remain a self-contained vertical slice (`domain` <- `application` <- `infrastructure` <- `presentation` + `composition.ts`) reusing global `infrastructure/supabase/*`, `shared/*`, and PostgreSQL database identity/authorization tables (`public.user_accounts`, `public.members`, `public.org_units`, `authorization_private.*`) without importing internals of `modules/identity` or `modules/membership-review`.
- **Minimal Prerequisite Required:**
  1. Register 6 attendance permission definitions in `authorization_private.executive_permission_definitions` and ceiling mappings in `authorization_private.executive_position_permission_ceiling` (`president`, `secretary`, `provost` for write+read permissions; `parish_priest`, `youth_chaplain` for read-only permissions; Technical Director ceiling remains untouched).
  2. Add dedicated Sprint 4 API routes (`/api/attendance/*`) and server-rendered pages (`/attendance`, `/attendance/scan`, `/attendance/manage`, `/attendance/manage/[reference]`), refreshing cookies in `middleware.ts`.
  3. Because Sprint 7 (`Events`) does not exist yet, associate each attendance session cleanly with explicit meeting metadata (`meeting_title`, `meeting_category`, `meeting_reference`, `scheduled_starts_at`, `scheduled_ends_at`) inside `attendance_private.attendance_sessions` without creating an `events` or `rsvp` module.

---

## 4. Stage Breakdown

- **Stage 4.1 — Database Architecture, SQL Migration & DB Regression Tests:**
  - `docs/architecture/DATABASE_ATTENDANCE.md`, `docs/architecture/ERD_ATTENDANCE.md`, `docs/security/ATTENDANCE_THREAT_MODEL.md`
  - `supabase/migrations/20261204090000_attendance_foundation.sql`
  - `tests/database/attendance-foundation.test.ts`, `tests/database/attendance-erd.test.ts`
- **Stage 4.2 — Attendance Domain & Application Services:**
  - `modules/attendance/domain/{contracts,session-lifecycle,attendance-rules}.ts`
  - `modules/attendance/application/{ports,session-services,qr-services,marking-services,report-services}.ts`
  - Domain & application unit tests under `tests/attendance/{domain,application}/`
- **Stage 4.3 — Infrastructure Adapters, Composition & API Routes:**
  - `modules/attendance/infrastructure/*`, `modules/attendance/composition.ts`
  - Thin routes under `app/api/attendance/**` and `middleware.ts` matcher addition
  - Infrastructure & route tests under `tests/attendance/{infrastructure,routes}/`
- **Stage 4.4 — Presentation & Frontend Pages:**
  - `modules/attendance/presentation/*` and `app/attendance/**`
  - Presentation/component tests under `tests/attendance/presentation/`
- **Stage 4.5 — KILL-CRITIC Review, Full Verification Gates & Closure:**
  - Execute full lint, typecheck, `arch:check`, non-DB Vitest suite, all DB regression tests (isolated per-file runs), production `build`, `security:bundle-scan`, `secrets:scan`, and update traceability/roadmap/API docs/`SPRINT_4_COMPLETION_REPORT.md`.
- **Stage 4.6 — Local KILL-CRITIC Remediation:**
  - Forward migration `20261211090000_attendance_integrity_remediation.sql` fixes post-close joiner correction and elapsed-window history continuity.
  - Exact session metadata RPC removes the 0-row report-list fallback and resolves `CYON_ACTIVE_PARISH_ID` explicitly.
  - In-process fixed-window throttling protects QR check-in and issuance routes; QR payloads move to URL fragments with sessionStorage handoff across sign-in.
  - Hosted concurrency, distributed rate limiting, live Supabase deployment, and browser camera scanning remain explicitly unverified.
