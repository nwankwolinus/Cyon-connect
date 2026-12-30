# CYON Connect — Attendance API Documentation (Sprint 4)

All attendance routes run server-side (`dynamic = "force-dynamic"`), return `cache-control: no-store` and `vary: cookie`, enforce trusted same-origin checks (`hasTrustedAppOrigin`) and bounded payloads (`<= 16 KiB` / `8 KiB`) on mutations, and delegate exclusively to PostgreSQL caller-authenticated RPCs (`createServerSupabaseClient()`). Client-supplied member IDs, parish IDs, timestamps, or permission claims are ignored or rejected. QR check-in and issuance routes apply a fixed-window in-process limiter (`10 requests / 60 seconds` per client IP/session) and return `429` with `Retry-After`.

---

## Endpoints

### 1. `GET /api/attendance/sessions`

- **Auth / Permission:** `attendance.manage` (explicit, parish-scoped President, Vice President, or Secretary grant)
- **Query Params:** `status` (`draft | open | closed | cancelled`, optional), `limit` (`1..100`, default `50`)
- **Responses:** `200` array of `AttendanceSessionSummary`, `400` invalid filter, `401` unauthenticated, `403` denied.

### 2. `POST /api/attendance/sessions`

- **Auth / Permission:** `attendance.manage` (explicit, parish-scoped President, Vice President, or Secretary grant)
- **Body:** `{ meetingTitle, meetingCategory, meetingReference?, scheduledStartsAt, scheduledEndsAt, windowOpensAt, lateAfterAt, windowClosesAt, paperFallbackEnabled?, paperFallbackNote?, locationVerificationRequired? }`. Timestamps must be ISO-8601 values with a timezone offset. `meetingReference` may be omitted or `null`; `paperFallbackEnabled` defaults to `false`. `locationVerificationRequired` defaults to `true`; this disables member QR check-in until trusted location attestation is available.
- **Validation:** `scheduledEndsAt` must be after `scheduledStartsAt`; `windowOpensAt <= lateAfterAt <= windowClosesAt`.
- **Responses:** `201` `{ sessionReference, status: "draft", createdAt }`, `400` `{ message, errors: [{ field, message }] }` for schema failures (up to five field-specific errors), `401` unauthenticated, `403` denied / untrusted origin.

### 3. `POST /api/attendance/sessions/[reference]/status`

- **Auth / Permission:** `attendance.manage`
- **Body:** `{ targetStatus: "open" | "closed" | "cancelled", reason?, paperFallbackEnabled?, paperFallbackNote? }` (`reason` mandatory when `cancelled`)
- **Behavior:** Transition state machine (`draft -> open | cancelled`, `open -> closed | cancelled`). Closing revokes active QR tokens and snapshots active parish members for post-close `absent` derivation.
- **Responses:** `200` transition summary, `409` invalid transition / elapsed window.

### 4. `POST /api/attendance/sessions/[reference]/qr` & `DELETE /api/attendance/sessions/[reference]/qr`

- **Auth / Permission:** `attendance.manage`
- **POST Body:** `{ ttlSeconds? }` (`60..3600`, default `900`, capped by `windowClosesAt`)
- **Behavior:** `POST` rotates any prior active session QR tokens and returns the newly issued raw token once (database stores SHA-256 digest only). `DELETE` revokes active tokens. The executive workspace renders a client-side QR SVG whose scan URL carries `session` and `token` in the URL fragment, never in server query parameters.
- **Responses:** `201` `{ sessionReference, rawToken, tokenSequence, issuedAt, expiresAt }` (`DELETE` -> `200` revoked count).

### 5. `POST /api/attendance/qr-check-in`

- **Auth / Eligibility:** Verified session (`auth.uid()`), `account_status = 'active'`, `account_type = 'member'`, `membership_status = 'active'`, matching parish.
- **Body:** `{ sessionReference, token }`. Coordinate or other browser-supplied location evidence is not accepted.
- **Behavior:** Server clock validates `[windowOpensAt, windowClosesAt]`, QR token association + unrevoked + expiry, and `(session_id, member_id)` uniqueness. PostgreSQL rejects QR check-in for every session with `locationVerificationRequired = true`, regardless of caller-supplied data, with `location_attestation_unavailable`; it appends a private attempt record and denial audit event without inserting attendance. For sessions where location verification is disabled, QR check-in marks `present` (`now <= lateAfterAt`) or `late` (`now > lateAfterAt`) under the same server-side checks.
- **Responses:** `201` `{ recordId, sessionReference, attendanceStatus, recordedAt }`, `401` unauthenticated, `403` ineligible / cross-parish, `409` duplicate check-in / session not open, `422` invalid / expired / revoked QR token or `location_attestation_unavailable`.
- **Member experience:** The attendance portal can scan the existing same-origin `/attendance/scan#session=<uuid>&token=<token>` QR with an explicitly started rear-camera scanner. It does not request GPS. For location-required sessions, it explains that QR check-in is disabled and an authorised attendance executive must record attendance manually. The manual session-reference/token form remains available, and active open-session summaries are loaded from the caller's authenticated parish without exposing tokens or executive counts.
- **Location privacy:** Browser coordinates are neither requested nor collected. The private append-only `attendance_location_attestation_attempts` table records only the session/member/actor references, stable denial outcome, and timestamp; ordinary members cannot read it.

### 6. `POST /api/attendance/sessions/[reference]/marks` & `PATCH /api/attendance/sessions/[reference]/marks`

- **Auth / Permission:** Both operations require `attendance.manage`.
- **POST (Manual Mark / Paper Reconciliation):** Body `{ targetMemberId, attendanceStatus: "present" | "late" | "excused", sourceKind: "manual_executive" | "paper_reconciliation", reason, evidenceReference? }`. A reason is required for manual executive marks; paper reconciliation also requires an evidence reference. Never permits `'absent'` or silent overwrite (`409` if record already exists). For location-required sessions, the database independently rejects manual executive inserts without a reason.
- **PATCH (Audited Correction):** Body `{ targetMemberId, newStatus: "present" | "late" | "excused" | "absent", reason, evidenceReference? }`. Appends prior->resulting state into `attendance_record_history` + `attendance_security_audit`.

### 7. `GET /api/attendance/sessions/[reference]/report`

- **Auth / Permission:** `attendance.manage`
- **Responses:** `200` `AttendanceSessionReport` (roster entries with derived `absent` strictly only when session is `closed` or past `windowClosesAt`). Zero-row reports use an exact session-header RPC, preserving `closedAt` and `paperFallbackNote` without a bounded session-list fallback.

### 8. `GET /api/attendance/my-history`

- **Auth / Eligibility:** Active member account (`account_type = 'member'`, `membership_status = 'active'`)
- **Query Params:** `limit` (`1..100`, default `50`)
- **Responses:** `200` caller's own parish `MemberAttendanceHistoryItem[]`.

### 9. `GET /api/attendance/sessions/[reference]/history`

- **Auth / Permission:** `attendance.manage`
- **Behavior:** Returns append-only attendance change history for the session, optionally filtered by the repository's target-member parameter when supplied by the application service.
- **Responses:** `200` `AttendanceRecordHistoryEntry[]`, `401` unauthenticated, `403` denied, `409` unavailable session.
