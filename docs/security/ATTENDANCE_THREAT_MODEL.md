# Attendance Security & Privacy Threat Model

**Module:** `modules/attendance` / `attendance_private`  
**Scope:** Sprint 4 — Attendance Sessions, QR Self Check-In, Manual Marking, Reconciliation, Corrections & Reporting

## 1. Trust Boundaries

1. **Unauthenticated / Public Callers:** Zero access to any session, QR token, check-in, manual mark, history, or report. Scanning a QR code URL never logs in or authorizes a user (`FR-ATT-003`, `FR-SEC-019`).
2. **Authenticated Non-Active Accounts (`pending_activation`, `suspended`, `deactivated`) & `non_member_executive` Accounts:**
   - Denied self-service QR check-in and member attendance history (`account_type = 'member'`, `account_status = 'active'`, `membership_status = 'active'` required).
3. **Members (`active` Account + `active` Member):**
   - Self-service QR check-in strictly binds `member_id` from `auth.uid()` server-side; impossible to forge another `member_id`, `org_unit_id`, or `recorded_at`.
   - Own attendance history exposes only sessions in the caller's parish where the member attended or became eligible before window close.
4. **Authorised Parish Executives:**
   - Every executive RPC calls `authorization_private.lock_executive_permission(..., session.org_unit_id)` inside the same transaction so role/grant revocations or expiries take effect immediately under lock.
   - `technical_director`, `financial_secretary`, `treasurer`, `welfare`, `socials`, `other_executive`, and `PLATFORM_ADMIN` have zero implicit attendance grants.

## 2. Mitigated Threats

| Threat Vector | Mitigation |
| :--- | :--- |
| **Forged / Cross-Parish / Cross-Session QR Check-In** | Server validates `SHA-256(raw_token)` match + explicit `session_reference` equality + `token.org_unit_id = session.org_unit_id = member.org_unit_id` (`unit_type = 'parish'`). |
| **Expired, Rotated, or Replayed QR Token** | Enforces `revoked_at is null`, `now <= least(token.expires_at, session.window_closes_at)`, and `unique (session_id, member_id)` on `attendance_records`. Issuing a new token rotates prior active tokens for that session. |
| **Client-Forged Timestamp (`present` vs `late`)** | Server/PostgreSQL `clock_timestamp()` alone decides `present` (`<= late_after_at`) vs `late` (`> late_after_at` and `<= window_closes_at`). Client timestamps are never accepted. |
| **Marking Another Member via QR Path** | `record_qr_attendance` takes zero `member_id` parameter; target member is derived strictly from `auth.uid() -> user_accounts -> members`. |
| **Premature Absence Marking (`FR-ATT-007`)** | DB constraint blocks `absent` on initial QR or manual insert; derived `absent` appears only when `status = 'closed'` or `clock_timestamp() > window_closes_at`, and only for members active at window close (`roster_snapshots` / `m.created_at <= window_closes_at`). |
| **Silent Attendance Overwrite (`FR-ATT-011`)** | `record_manual_attendance` cannot overwrite an existing row; changes require `correct_attendance_record` (`attendance.record.correct`), mandatory reason, and append-only `attendance_record_history` + `attendance_security_audit`. |
| **Concurrent Race Conditions** | `attendance_sessions` row locked `FOR SHARE`/`FOR UPDATE`; `executive_appointments` & `executive_permission_grants` locked `FOR SHARE`; `unique (session_id, member_id)` + `serializable`/`for update` prevents double-check-in or revoke races. |
| **Direct Table / Secret / PII Leakage** | `attendance_private` tables have RLS enabled and all `anon`/`authenticated`/`service_role` privileges revoked; QR tokens stored hashed (`bytea`); failures return non-disclosing public categories. |
| **QR Secret Exposure in HTTP Logs / History** | Executive QR URLs carry `session` and `token` in a URL fragment. The browser stores the fragment payload in sessionStorage only for sign-in handoff, scrubs history, and removes it after hydration. |
| **QR Check-In / Issuance Flooding** | QR check-in and issuance routes apply fixed-window throttling (`10 requests / 60 seconds`) per client IP/session and return `429` with `Retry-After`. This is process-local and must be replaced or supplemented by distributed ingress controls for multi-instance deployment. |
