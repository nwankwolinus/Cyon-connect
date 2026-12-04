# CYON Connect — Attendance API Documentation (Sprint 4)

All attendance routes run server-side (`dynamic = "force-dynamic"`), return `cache-control: no-store` and `vary: cookie`, enforce trusted same-origin checks (`hasTrustedAppOrigin`) and bounded payloads (`<= 16 KiB` / `8 KiB`) on mutations, and delegate exclusively to PostgreSQL caller-authenticated RPCs (`createServerSupabaseClient()`). Client-supplied member IDs, parish IDs, timestamps, or permission claims are ignored or rejected.

---

## Endpoints

### 1. `GET /api/attendance/sessions`
- **Auth / Permission:** `attendance.session.read` or `attendance.report.read` (parish-scoped)
- **Query Params:** `status` (`draft | open | closed | cancelled`, optional), `limit` (`1..100`, default `50`)
- **Responses:** `200` array of `AttendanceSessionSummary`, `400` invalid filter, `401` unauthenticated, `403` denied.

### 2. `POST /api/attendance/sessions`
- **Auth / Permission:** `attendance.session.create` (parish-scoped)
- **Body:** `{ meetingTitle, meetingCategory, meetingReference?, scheduledStartsAt, scheduledEndsAt, windowOpensAt, lateAfterAt, windowClosesAt, paperFallbackEnabled?, paperFallbackNote? }`
- **Responses:** `201` `{ sessionReference, status: "draft", createdAt }`, `400` validation error, `401` unauthenticated, `403` denied / untrusted origin.

### 3. `POST /api/attendance/sessions/[reference]/status`
- **Auth / Permission:** `attendance.session.create`
- **Body:** `{ targetStatus: "open" | "closed" | "cancelled", reason?, paperFallbackEnabled?, paperFallbackNote? }` (`reason` mandatory when `cancelled`)
- **Behavior:** Transition state machine (`draft -> open | cancelled`, `open -> closed | cancelled`). Closing revokes active QR tokens and snapshots active parish members for post-close `absent` derivation.
- **Responses:** `200` transition summary, `409` invalid transition / elapsed window.

### 4. `POST /api/attendance/sessions/[reference]/qr` & `DELETE /api/attendance/sessions/[reference]/qr`
- **Auth / Permission:** `attendance.qr.manage`
- **POST Body:** `{ ttlSeconds? }` (`60..3600`, default `900`, capped by `windowClosesAt`)
- **Behavior:** `POST` rotates any prior active session QR tokens and returns the newly issued raw token once (database stores SHA-256 digest only). `DELETE` revokes active tokens.
- **Responses:** `201` `{ sessionReference, rawToken, tokenSequence, issuedAt, expiresAt }` (`DELETE` -> `200` revoked count).

### 5. `POST /api/attendance/qr-check-in`
- **Auth / Eligibility:** Verified session (`auth.uid()`), `account_status = 'active'`, `account_type = 'member'`, `membership_status = 'active'`, matching parish.
- **Body:** `{ sessionReference, token }`
- **Behavior:** Server clock validates `[windowOpensAt, windowClosesAt]`, QR token association + unrevoked + expiry, and `(session_id, member_id)` uniqueness. Marks `present` (`now <= lateAfterAt`) or `late` (`now > lateAfterAt`).
- **Responses:** `201` `{ recordId, sessionReference, attendanceStatus, recordedAt }`, `401` unauthenticated, `403` ineligible / cross-parish, `409` duplicate check-in / session not open, `422` invalid / expired / revoked QR token.

### 6. `POST /api/attendance/sessions/[reference]/marks` & `PATCH /api/attendance/sessions/[reference]/marks`
- **POST (Manual Mark / Paper Reconciliation):** Requires `attendance.record.manual_mark`. Body `{ targetMemberId, attendanceStatus: "present" | "late" | "excused", sourceKind: "manual_executive" | "paper_reconciliation", reason?, evidenceReference? }`. Never permits `'absent'` or silent overwrite (`409` if record already exists).
- **PATCH (Audited Correction):** Requires `attendance.record.correct`. Body `{ targetMemberId, newStatus: "present" | "late" | "excused" | "absent", reason, evidenceReference? }`. Appends prior->resulting state into `attendance_record_history` + `attendance_security_audit`.

### 7. `GET /api/attendance/sessions/[reference]/report`
- **Auth / Permission:** `attendance.report.read`
- **Responses:** `200` `AttendanceSessionReport` (roster entries with derived `absent` strictly only when session is `closed` or past `windowClosesAt`).

### 8. `GET /api/attendance/my-history`
- **Auth / Eligibility:** Active member account (`account_type = 'member'`, `membership_status = 'active'`)
- **Query Params:** `limit` (`1..100`, default `50`)
- **Responses:** `200` caller's own parish `MemberAttendanceHistoryItem[]`.
