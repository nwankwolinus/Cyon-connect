# Attendance Database ERD

This diagram reflects the physical tables implemented in `attendance_private` alongside their foreign-key links to `public` and `authorization_private`. Verified against PostgreSQL catalog by `tests/database/attendance-erd.test.ts`.

```mermaid
erDiagram
  org_units ||--o{ attendance_sessions : "scopes parish sessions"
  auth_users ||--o{ attendance_sessions : "created/opened/closed/cancelled by"
  executive_appointments ||--o{ attendance_sessions : "created under appointment"
  attendance_sessions ||--o{ attendance_session_history : "append-only session lifecycle"
  attendance_sessions ||--o{ attendance_location_attestation_attempts : "records blocked QR attempts"
  attendance_sessions ||--o{ attendance_qr_tokens : "issues session-scoped QR tokens"
  attendance_sessions ||--o{ attendance_session_roster_snapshots : "snapshots active parish roster at close"
  attendance_sessions ||--o{ attendance_records : "contains member records"
  members ||--o{ attendance_session_roster_snapshots : "snapshotted eligible member"
  members ||--o{ attendance_records : "attendance belongs to member"
  members ||--o{ attendance_location_attestation_attempts : "attempting member"
  auth_users ||--o{ attendance_location_attestation_attempts : "authenticated attempt actor"
  attendance_qr_tokens ||--o{ attendance_records : "optional QR source"
  executive_appointments ||--o{ attendance_records : "optional executive marking appointment"
  attendance_records ||--o{ attendance_record_history : "append-only mark and correction history"

  attendance_sessions {
    uuid id PK
    uuid public_reference UK
    uuid org_unit_id FK
    text org_unit_type FK
    text meeting_title
    text meeting_category
    text meeting_reference
    timestamptz scheduled_starts_at
    timestamptz scheduled_ends_at
    text status
    timestamptz window_opens_at
    timestamptz late_after_at
    timestamptz window_closes_at
    timestamptz opened_at
    uuid opened_by_auth_user_id FK
    timestamptz closed_at
    uuid closed_by_auth_user_id FK
    timestamptz cancelled_at
    uuid cancelled_by_auth_user_id FK
    text cancellation_reason
    boolean paper_fallback_enabled
    text paper_fallback_note
    boolean location_verification_required
    uuid created_by_auth_user_id FK
    uuid created_by_appointment_id FK
    timestamptz created_at
    timestamptz updated_at
  }

  attendance_session_history {
    uuid id PK
    uuid session_id FK
    uuid org_unit_id FK
    text previous_status
    text resulting_status
    text action
    uuid actor_auth_user_id FK
    uuid actor_appointment_id FK
    text reason
    timestamptz occurred_at
  }

  attendance_location_attestation_attempts {
    uuid id PK
    uuid session_id FK
    uuid member_id FK
    uuid actor_auth_user_id FK
    text outcome
    timestamptz attempted_at
  }

  attendance_qr_tokens {
    uuid id PK
    uuid session_id FK
    uuid org_unit_id FK
    text org_unit_type FK
    integer token_sequence
    bytea token_digest UK
    uuid issued_by_auth_user_id FK
    uuid issued_by_appointment_id FK
    timestamptz issued_at
    timestamptz expires_at
    timestamptz revoked_at
    uuid revoked_by_auth_user_id FK
    text revocation_reason
  }

  attendance_session_roster_snapshots {
    uuid session_id FK
    uuid member_id FK
    uuid org_unit_id FK
    timestamptz snapshotted_at
  }

  attendance_records {
    uuid id PK
    uuid session_id FK
    uuid member_id FK
    uuid org_unit_id FK
    text org_unit_type FK
    text attendance_status
    text source_kind
    uuid qr_token_id FK
    timestamptz recorded_at
    uuid recorded_by_auth_user_id FK
    uuid recorded_by_appointment_id FK
    text reason
    text evidence_reference
    timestamptz updated_at
  }

  attendance_record_history {
    uuid id PK
    uuid record_id FK
    uuid session_id FK
    uuid member_id FK
    uuid org_unit_id FK
    text previous_status
    text resulting_status
    text source_kind
    uuid actor_auth_user_id FK
    uuid actor_appointment_id FK
    text reason
    text evidence_reference
    timestamptz occurred_at
  }

  attendance_security_audit {
    uuid id PK
    text actor_kind
    uuid actor_auth_user_id FK
    uuid actor_appointment_id FK
    uuid org_unit_id FK
    uuid target_session_id FK
    uuid target_member_id FK
    text action_code
    text outcome
    text failure_category
    timestamptz occurred_at
  }
```
