# Attendance Database Design

**Schema:** `attendance_private` (default-deny; zero direct table access for `anon`, `authenticated`, or ordinary `service_role`)  
**Migrations:** `supabase/migrations/20261204090000_attendance_foundation.sql`, `supabase/migrations/20261211090000_attendance_integrity_remediation.sql`, `supabase/migrations/20261229100000_consolidated_attendance_permission.sql`, `supabase/migrations/20261230100000_attendance_location_verification.sql`
**ERD:** [ERD_ATTENDANCE.md](ERD_ATTENDANCE.md)

## 1. Core Architectural Principles

1. **Reuse Existing Identity & Authorization Authorities:**
   - References `public.org_units(id, unit_type)` (`org_unit_type = 'parish'`) for strict single-parish scope isolation.
   - References `public.members(id)` for eligible active member attendance records.
   - Enforces executive actions exclusively via `authorization_private.has_executive_permission` and `authorization_private.lock_executive_permission` with active `user_accounts`, active `members` (for `member` accounts), active `executive_appointments`, and unexpired/unrevoked `executive_permission_grants`.
   - Keeps `non_member_executive` (such as Technical Director) ineligible for self-service member QR attendance (`account_type = 'member'` with valid `member_id` required).
2. **Consolidated Permission:**
   - `attendance.manage` is the sole explicit grant required for session creation and viewing, QR management, manual marking, record correction, and reports.
   - Its grant ceiling is limited to `president`, `vice_president`, and `secretary`; the grant guard further restricts it to SS Joachim and Anne Catholic Church, Ijegun.
   - Retired individual permission definitions and historical grants remain for audit continuity, but the old codes are removed from the grant ceiling and cannot authorize attendance.
3. **Zero Plaintext Secret Storage for QR Tokens:**
   - `attendance_qr_tokens` stores only `token_digest bytea unique` (SHA-256 hash of 256-bit random URL-safe token), never raw token bytes.
   - Tokens bind strictly to one `session_id` and `org_unit_id`, cap `expires_at <= window_closes_at`, and support immediate revocation (including automatic rotation revocation when a newer QR token is issued).
4. **No Premature Absence Rows & Deterministic Post-Close Derivation (`FR-ATT-007`):**
   - `attendance_records` only inserts `'present'`, `'late'`, or `'excused'` initially; `'absent'` is never inserted during initial QR/manual marking and is derived only after `status = 'closed'` OR (`status = 'open'` and `clock_timestamp() > window_closes_at`).
   - Closing a session captures `attendance_session_roster_snapshots` (parish members with `membership_status = 'active'` at closure time) so future newly admitted members are not falsely shown absent for historical meetings, and existing members who later become `inactive`/`archived` retain historical continuity (`FR-GEN-004`, `BR-CC-016`).
   - If a closed session receives a post-close paper reconciliation mark (`FR-ATT-010`) or correction (`FR-ATT-011`), explicit `attendance_records` state takes precedence, and `attendance_record_history` captures any transition including from derived `'absent'`.
5. **Immutability & Append-Only Audit (`FR-AUD-001–004`, `BR-CC-016`):**
   - Physical `DELETE` is blocked by `public.prevent_delete()` triggers on all `attendance_private` tables.
   - `attendance_session_history`, `attendance_record_history`, and `attendance_security_audit` reject both `UPDATE` and `DELETE`.
   - `record_attendance_failure_audit` (`service_role` only) provides bounded best-effort denial telemetry when HTTP handlers catch rolled-back RPC exceptions.
   - `attendance_location_attestation_attempts` is private and append-only. It records session/member/actor references, `location_attestation_unavailable`, and timestamp only; browser coordinates are never requested, accepted, or retained.
6. **Fail-Closed Location-Required QR Policy:**
   - New sessions require location verification by default. Existing sessions are migrated as location-exempt; executives may explicitly disable the location requirement for new sessions.
   - `record_qr_attendance` validates the active member, parish, open window, current QR token, and duplicate status. It then rejects every location-required session with the stable `location_attestation_unavailable` result, regardless of caller input, recording private append-only attempt evidence and a denied security-audit event. It accepts no coordinate arguments. Sessions without location verification continue through normal QR check-in.
   - A manual executive mark for a location-required session requires a reason in both the application contract and a database trigger; the explicit `attendance.manage` authorisation, parish scope, and append-only attendance history remain enforced.
7. **Historical Correction Integrity (`FR-ATT-007`, `FR-ATT-010`, `FR-ATT-011`):**
   - `correct_attendance_record` may fabricate a derived absent transition only for a closed-session roster snapshot or an active member created at or before the elapsed window close.
   - `record_manual_attendance` records `'absent'` as previous state for elapsed unclosed sessions and permits closed-session paper reconciliation only for snapshotted members, even if membership status changed after closure.
   - `get_attendance_session_header` returns exact session metadata for a configured parish, so zero-row reports do not fall back to a bounded session list.
