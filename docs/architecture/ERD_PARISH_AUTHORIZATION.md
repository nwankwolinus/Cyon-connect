# Proposed Parish Authorization ERD

**Status:** Conceptual design only. All entities marked **PROPOSED** do not exist in the current database unless explicitly identified as existing below.

Existing evidence: `auth.users` is Supabase Auth identity; `public.user_accounts` links Auth identity to a member; `public.members` is a person/member record; `public.org_units` stores the typed organization hierarchy. Do not interpret this conceptual diagram as a migration or verified hosted schema.

```mermaid
erDiagram
  AUTH_USER ||--o| USER_ACCOUNT : "existing unique Auth link"
  PERSON ||--o| MEMBER : "existing identity model"
  MEMBER ||--o| USER_ACCOUNT : "existing account association"
  ORG_UNIT ||--o{ MEMBER : "existing home parish"
  ORG_UNIT ||--o{ APPLICATION : "existing persisted application scope"

  USER_ACCOUNT ||--o{ EXECUTIVE_APPOINTMENT : "PROPOSED subject"
  EXECUTIVE_ROLE ||--o{ EXECUTIVE_APPOINTMENT : "PROPOSED appointment"
  ORG_UNIT ||--o{ EXECUTIVE_APPOINTMENT : "PROPOSED exact scope"
  EXECUTIVE_APPOINTMENT ||--o{ PERMISSION_GRANT : "PROPOSED authority subject"
  PERMISSION ||--o{ PERMISSION_GRANT : "PROPOSED action"
  ORG_UNIT ||--o{ PERMISSION_GRANT : "PROPOSED grant scope"
  USER_ACCOUNT ||--o{ PERMISSION_GRANT : "PROPOSED grantor"
  EXECUTIVE_APPOINTMENT ||--o{ ROLE_HISTORY : "PROPOSED append-only history"
  PERMISSION_GRANT ||--o{ GRANT_HISTORY : "PROPOSED append-only history"
  USER_ACCOUNT ||--o{ SECURITY_AUDIT : "PROPOSED attributed actor"
  APPLICATION ||--o{ BUSINESS_REVIEW_HISTORY : "PROPOSED separate business history"

  AUTH_USER { uuid id }
  USER_ACCOUNT { uuid id uuid auth_user_id uuid member_id text account_status }
  PERSON { uuid id }
  MEMBER { uuid id uuid org_unit_id text org_unit_type text membership_status }
  ORG_UNIT { uuid id text unit_type uuid parent_id text parent_type text name }
  APPLICATION { uuid id uuid org_unit_id text org_unit_type text status }
  EXECUTIVE_APPOINTMENT { uuid id uuid user_account_id text role_code uuid org_unit_id text org_unit_type text appointment_reference timestamptz starts_at timestamptz ends_at }
  EXECUTIVE_ROLE { text role_code text canonical_title }
  PERMISSION { text permission_code text action_semantics }
  PERMISSION_GRANT { uuid id uuid appointment_id text permission_code uuid org_unit_id text org_unit_type uuid granted_by_account_id timestamptz starts_at timestamptz expires_at timestamptz revoked_at }
  ROLE_HISTORY { uuid id uuid appointment_id text event_type uuid actor_account_id timestamptz occurred_at text source_reference }
  GRANT_HISTORY { uuid id uuid grant_id text event_type uuid actor_account_id timestamptz occurred_at text reason_reference }
  SECURITY_AUDIT { uuid id uuid actor_account_id text action text outcome text scope_reference timestamptz occurred_at }
  BUSINESS_REVIEW_HISTORY { uuid id uuid application_id uuid reviewer_account_id text decision text rationale_reference timestamptz occurred_at }
```

`PERSON` is a conceptual boundary, not a claim that a table with that exact name exists. Existing members are not identical to Auth accounts; applicant identities may exist before member/account association. Proposed appointment evidence should refer to a verified organizational appointment but must not duplicate its sensitive source material. Role/grant history, security audit, and business review history remain separate access domains. Exact physical tables, keys, RLS, and retention are implementation decisions for later approved stages.

## Stage 3.4A policy expansion — proposed schema only

The following adds owner-approved policy dimensions to the conceptual model. Every new entity remains proposed. It is not a migration inventory and none of these entities is implemented.

```mermaid
erDiagram
  USER_ACCOUNT ||--o{ EXECUTIVE_APPOINTMENT : "verified subject"
  EXECUTIVE_ROLE ||--o{ EXECUTIVE_APPOINTMENT : "position assignment"
  ORG_UNIT ||--o{ EXECUTIVE_APPOINTMENT : "parish appointment scope"
  EXECUTIVE_APPOINTMENT ||--o{ PERMISSION_GRANT : "explicit scoped rights"
  PERMISSION ||--o{ PERMISSION_GRANT : "action"
  USER_ACCOUNT ||--o{ PERMISSION_GRANT : "granting actor"
  PERMISSION_GRANT ||--o{ PERMISSION_GRANT_HISTORY : "append-only changes"
  EXECUTIVE_APPOINTMENT ||--o{ EXECUTIVE_ROLE_HISTORY : "append-only changes"
  USER_ACCOUNT ||--o{ CONTINGENCY_DELEGATION : "PLATFORM_ADMIN target"
  USER_ACCOUNT ||--o{ CONTINGENCY_DELEGATION : "TD activator"
  CONTINGENCY_DELEGATION ||--o{ CONTINGENCY_EVENT : "activation expiry renewal revoke"
  USER_ACCOUNT ||--o{ BOOTSTRAP_EVENT : "verified subject / operator"
  USER_ACCOUNT ||--o{ REVIEW_DECISION : "reviewer"
  APPLICATION ||--o{ REVIEW_DECISION : "immutable outcomes"
  ORG_UNIT ||--o{ REVIEW_DECISION : "decision scope"
  APPLICATION ||--o{ CONSENT_EVIDENCE : "separate protected evidence"
  APPLICATION ||--o{ SAFEGUARDING_RECORD : "separate restricted record"
  USER_ACCOUNT ||--o{ SECURITY_AUDIT : "authorized actor"

  EXECUTIVE_APPOINTMENT {
    uuid id PK
    uuid user_account_id FK
    text role_code
    uuid org_unit_id FK
    text org_unit_type
    text youth_chaplain_list_reference
    timestamptz verified_at
    uuid verified_by
    timestamptz revoked_at
  }
  PERMISSION_GRANT {
    uuid id PK
    uuid appointment_id FK
    text permission_code FK
    uuid org_unit_id FK
    text org_unit_type
    uuid granted_by_account_id FK
    timestamptz starts_at
    timestamptz expires_at
    timestamptz revoked_at
  }
  PERMISSION_GRANT_HISTORY {
    uuid id PK
    uuid grant_id FK
    text action
    uuid actor_account_id FK
    timestamptz occurred_at
    text reason_reference
  }
  CONTINGENCY_DELEGATION {
    uuid id PK
    uuid platform_admin_account_id FK
    uuid activated_by_account_id FK
    uuid org_unit_id FK
    text org_unit_type
    text allowed_permission_set
    timestamptz starts_at
    timestamptz expires_at
    timestamptz revoked_at
  }
  CONTINGENCY_EVENT {
    uuid id PK
    uuid delegation_id FK
    text event_type
    uuid actor_account_id FK
    timestamptz occurred_at
    text evidence_reference
  }
  BOOTSTRAP_EVENT {
    uuid id PK
    uuid subject_account_id FK
    uuid operator_account_id FK
    uuid org_unit_id FK
    text org_unit_type
    text event_type
    timestamptz occurred_at
    text evidence_reference
  }
  REVIEW_DECISION {
    uuid id PK
    uuid application_id FK
    text decision
    uuid reviewer_account_id FK
    uuid org_unit_id FK
    text org_unit_type
    text rejection_reason
    text optional_comment
    timestamptz decided_at
  }
  CONSENT_EVIDENCE {
    uuid id PK
    uuid application_id FK
    text protected_reference
    timestamptz recorded_at
  }
  SAFEGUARDING_RECORD {
    uuid id PK
    uuid application_id FK
    text protected_reference
    timestamptz recorded_at
  }
  EXECUTIVE_ROLE_HISTORY {
    uuid id PK
    uuid appointment_id FK
    text action
    uuid actor_account_id FK
    timestamptz occurred_at
    text evidence_reference
  }
```

The `allowed_permission_set` is conceptual; physical storage must be normalized or validated and never accepted as executable client input. Decision events must be append-only, and rejection reason must be constrained non-empty. Consent evidence and safeguarding records require distinct access policies. Bootstrap may require a dedicated append-only event. Supabase ownership is platform-level and not an application permission. No parish UUID is hard-coded because the seed uses `gen_random_uuid()`.
