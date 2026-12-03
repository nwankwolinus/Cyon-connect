# Membership Approval-to-Member Lifecycle

## Status and scope

This document describes the local database implementation introduced by `supabase/migrations/20261126120000_membership_approval_member_lifecycle.sql`, with later Stage 3.4C.5 eligibility protection and Stage 3.5 decision integration recorded in the addenda below. No hosted migration or operation is claimed.

The Project Owner's supplied existing application is not a test fixture and this migration/test suite does not address its identifiers. Automated tests use generated synthetic identities and applications only.

## Separate identity and lifecycle concepts

`auth.users` remains the authentication identity. `membership_private.applications` remains the submitted business record and contains the protected applicant data through `membership_private.application_data`. A CYON person identity is represented by `public.members`, with no personal fields. `membership_private.application_member_associations` links a successfully approved application to a member. `public.user_accounts` separately links an Auth identity to an existing member and has its own activation status. Executive appointment and permission grant records remain in `authorization_private` and are not written by membership decisions.

No `persons` table or PII copy was introduced. The database cannot establish one-member-per-human from the current identity attributes; no name/email/phone matcher is used. A human reviewer must record the screening disposition and rationale/evidence reference. If identity cannot be established from approved evidence, the case must remain unresolved and must not be approved.

## Lifecycle operations

1. Submission creates an application with status `submitted`; it creates no member or application account.
2. An authenticated reviewer with parish-scoped `membership_application.details.read` and an approval or rejection permission may call `public.record_membership_application_screening`. The operation row-locks the application, rejects self-review and non-reviewable states, appends an attributed screening record and application history, updates the current screening outcome, and writes security audit in one transaction. Operation retries are bound to actor and canonical request digest.
3. `public.decide_membership_application` accepts approval or rejection with a non-empty rationale. It locks the application and the effective detail/action permission grants, rejects self-review/recusal, checks the current state, and rejects a second outcome. Before approval, the server-only approval repository decrypts the protected DOB and signs a short-lived assertion; the RPC verifies its signature and binding while the approval transaction is open. A status trigger rejects missing/invalid assertions, under-16 applicants, and minors without authoritative verified consent. Approval also requires `not_duplicate` screening for a new member or `confirmed_duplicate` screening for explicit existing-member association.
4. For a new identity, approval creates one `active` membership row and an application association. For an existing identity, the caller must identify an already-active member in the exact same parish; no membership/account status or identity link is changed. A non-active or cross-parish member is rejected.
5. The application outcome, member creation or association, append-only decision, application history, and successful security audit commit together. A constraint, trigger, audit, or FK failure rolls back all writes.
6. Rejection records the reason and changes only application status. It creates no member/account. Resubmission remains a new application linked to its rejected predecessor through the established submission workflow.
7. Account linking remains a separate Stage 3.4C.2 operation and requires an existing active member. Its result is pending activation. Account activation is separate. Neither operation is called by approval. Executive roles and permission grants remain separate.

The operation accepts applications in `submitted`, `under_review`, or `on_hold`; it does not invent an intermediate state. Screening can be recorded while held, and approval can proceed only after a current non-duplicate disposition. A terminal decision is one-time; correction/reversal is not implemented here.

## Database controls

- Screening, decision, and application-member association tables are in `membership_private`, RLS-enabled, and have no grants to API roles.
- Public RPCs are `SECURITY DEFINER`, fixed to an empty search path, fully qualify referenced objects, are owned by `postgres`, and are executable only by `authenticated` (not `PUBLIC`, `anon`, or `service_role`). They derive the actor from `auth.uid()`.
- Permission checks use the existing executive authorization evaluator, exact parish scope, active member/account, active appointment, active grant, and the position permission ceiling. Relevant grants are locked to serialize against revocation.
- Each application has at most one terminal decision and at most one current association. A member can be linked to multiple historical applications, as required for resubmission/history. Existing-member resolution requires active status and exact parish match.
- Decision and association evidence is append-only. No client table DML, account update, membership status update, Auth mutation, or executive grant is exposed.
- Idempotency operation IDs are unique and bind actor plus payload digest; reuse with a different actor or request fails.
- The seven-argument approval function was renamed to a non-executable internal function; the only public approval entry point requires the eligibility assertion parameter. Preflight is an early denial only; transaction-time checks remain authoritative.
- The private, append-only `application_eligibility_assertions` ledger binds the exact envelope digest, key version, consent snapshot, reviewer, operation, expiry, parish-local date, nonce and transaction ID. The approval trigger requires a matching ledger row in the same transaction.
- New submissions persist an authenticated AES-256-GCM DOB envelope. A local keyring is development/test only; production uses an injected KMS provider and fails closed when unavailable. See [DOB encryption and eligibility](DOB_ENVELOPE_ENCRYPTION_AND_ELIGIBILITY.md).

## ERD

```mermaid
erDiagram
  auth_users ||--o{ applications : applicant
  org_units ||--o{ applications : parish_scope
  applications ||--o| application_data : stores_submission
  applications ||--o{ application_history : business_history
  applications ||--o{ security_audit_events : audit_target
  applications ||--o{ screening_history : screened
  applications ||--o{ review_recusals : recused
  applications ||--o| member_decisions : decided
  applications ||--o{ eligibility_assertions : eligibility_checked
  auth_users ||--o{ screening_history : reviewer
  auth_users ||--o{ review_recusals : reviewer
  auth_users ||--o{ member_decisions : reviewer
  auth_users ||--o{ eligibility_assertions : reviewer
  applications ||--o| application_member_associations : resolves_to
  members ||--o{ application_member_associations : associated_member
  member_decisions ||--o| application_member_associations : authorizes
  auth_users ||--o| user_accounts : authenticates
  members ||--o| user_accounts : account_for

  auth_users {
    uuid id PK
  }
  org_units {
    uuid id PK
    text unit_type
    text name
  }

  applications {
    uuid id PK
    uuid public_reference UK
    uuid applicant_auth_id FK
    uuid org_unit_id FK
    text status
    text screening_outcome
    uuid resubmitted_from_id FK
    boolean guidance_consent_required
    timestamptz submitted_at
    timestamptz created_at
    timestamptz updated_at
  }
  application_data {
    uuid application_id PK, FK
    jsonb applicant_payload
    bytea dob_envelope
    text kms_key_version
    timestamptz created_at
  }
  application_history {
    uuid id PK
    uuid application_id FK
    uuid actor_auth_id FK
    text action
    text previous_status
    text resulting_status
    text rationale
    text evidence_reference
    timestamptz occurred_at
    uuid correlation_id
  }
  security_audit_events {
    uuid id PK
    text actor_kind
    uuid actor_auth_id FK
    uuid target_application_id FK
    uuid target_org_unit_id FK
    text action
    text outcome
    text failure_category
    uuid correlation_id
    timestamptz occurred_at
  }
  screening_history {
    uuid id PK
    uuid application_id FK
    text outcome
    uuid reviewer_auth_id FK
    uuid org_unit_id FK
    text rationale
    text evidence_reference
    uuid operation_id UK
    bytea payload_digest
    timestamptz occurred_at
  }
  review_recusals {
    uuid id PK
    uuid application_id FK
    uuid reviewer_auth_id FK
    uuid org_unit_id FK
    text rationale
    uuid operation_id UK
    bytea payload_digest
    timestamptz occurred_at
  }
  member_decisions {
    uuid id PK
    uuid application_id FK, UK
    uuid reviewer_auth_id FK
    text decision
    text member_resolution
    uuid member_id FK
    text rationale
    text evidence_reference
    uuid operation_id UK
    bytea payload_digest
    timestamptz occurred_at
  }
  eligibility_assertions {
    uuid id PK
    uuid application_id FK
    uuid reviewer_auth_id FK
    uuid operation_id UK
    text nonce UK
    text token_sha256
    text dob_sha256
    text key_version
    text consent_sha256
    text age_band
    date evaluated_on
    timestamptz expires_at
    bigint transaction_id
    timestamptz recorded_at
  }
  application_member_associations {
    uuid id PK
    uuid application_id FK, UK
    uuid member_id FK
    uuid decision_id FK, UK
    text resolution
    uuid associated_by_auth_id FK
    timestamptz associated_at
  }
  members {
    uuid id PK
    uuid org_unit_id FK
    text membership_status
  }
  user_accounts {
    uuid id PK
    uuid auth_user_id FK, UK
    uuid member_id FK, UK
    text account_status
  }
```

The diagram is a lifecycle view of the relationships added/used by this migration; the complete `public` identity-table catalog remains validated by `tests/database/erd.test.ts` and the `ERD_IDENTITY.md` diagram.

## Limits and dependencies

- `FR-MEM-003` display membership identifier remains open under decision ID-1; `members.id` UUID remains the stable database key. This increment does not invent an identifier format.
- `FR-MEM-006/012` member-profile schema and field-level access remain open under ID-2. Application payloads are not copied into a member profile.
- The database enforces one decision/link per application but cannot enforce one member per human. Screening is an explicit human determination, not proof from the database; approved evidence sources/procedure remain a dependency.
- The existing encrypted DOB is not decrypted by this operation. Minimum-age eligibility remains enforced at submission; the approval function independently enforces required verified consent. KMS-backed age revalidation at approval is not implemented.
- Conflict-of-interest handling beyond self-review, reassignment, appeal/reversal, and recording denied attempts durably outside rolled-back business transactions remain future policy/implementation work.
- Local PGlite tests do not demonstrate Supabase-hosted grants, Auth integration, advisory/row-lock behavior under true concurrent connections, or managed-platform RLS behavior. Hosted verification remains separate and unrun.
- Intake, cleanup/retention activation, photo deletion, reconciliation scheduling, account activation, and production deployment remain disabled/out of scope.

## Stage 3.4C.4 integrity clarification

`public.members.id` is the canonical membership identifier: a globally unique, database-generated UUID primary key, protected by the existing immutable-ID trigger and the no-physical-delete rule. It is opaque and does not encode parish or personal data. No human-readable member number is currently required or implemented. The member row is the CYON person identity; the database has no authoritative natural-person key and therefore cannot enforce one row per human. Do not add uniqueness on names, email, telephone, or DOB. Human screening and explicit same-parish active-member selection remain required; ambiguity must not be auto-merged.

Migration `20261126130000_membership_review_recusal.sql` adds a private append-only recusal declaration with actor, application, exact parish scope, rationale, timestamp, and payload-bound operation id. A recused actor cannot later insert a decision for that application; another already-authorized reviewer may act under the existing permissions. This records a declaration only: it does not determine conflict criteria, assign a reviewer, or establish a fallback authority. Decision correction/reversal remains unavailable; terminal decisions remain immutable until a separately approved correction authority and workflow exist.

**Historical snapshot:** the Stage 3.4C.4 age-revalidation paragraph above records the state at that point and is superseded by the Stage 3.4C.5 and Stage 3.5 addenda below. It is retained as an accurate historical record.

## Stage 3.4C.5 — protected DOB approval eligibility (local)

Migration `20261126140000_protected_dob_approval_eligibility.sql` wraps the approval RPC with a signed, short-lived assertion bound to the protected DOB envelope, KMS key version, consent snapshot, reviewer, operation and evaluation date. The application server decrypts DOB using the configured provider, applies the shared exact-birthday rule, and refuses to continue if DOB/KMS material is unavailable. The database independently consumes the assertion in the same approval transaction and checks under-16 and verified-consent conditions. The live approval path does not return DOB or age to the browser. Managed KMS/Vault provisioning and hosted verification remain unverified.

## Stage 3.5 — decision integration and audit (local)

Migration `20261127110000_membership_review_decision_authorization.sql` strengthens screening and decision idempotency replays: current detail/action permission, persisted parish scope, self-review and recusal checks run before returning a prior result. A revoked reviewer cannot use a replay to retrieve a prior member identifier. The forward migration adds a service-only resolver from public application reference to internal ID; the user-facing HTTP response and client component never receive that internal ID. The resolver checks the server-verified Auth identity against a current active account, member, appointment, explicit grant and permission ceiling; the final authenticated screening/decision RPC independently checks current grants again.

The protected detail experience now includes human screening and decision controls. Screening outcomes are append-only and remain explicit human judgments; the system does not infer an identity match. Approval/rejection go through the existing server-only approval repository and transaction. Approval uses the existing DOB/consent assertion, screening-to-resolution rule, same-parish active-member rule and atomic member/history/audit transaction. Rejection requires a rationale and creates no member/account. The routes enforce trusted origin, bounded request bodies, no-store responses and safe messages. A minimal client projection contains only public application reference, status and screening outcome; applicant detail is not serialized into the action component.

Business history remains `membership_private.application_history`; security audit remains `membership_private.security_audit_events`. Success events are committed atomically with screening/decision writes. The migration adds derived parish scope to application audit rows and a service-only failure recorder for authenticated failures, with a bounded category and no sensitive payload. Audit reading remains separately permissioned to the Technical Director and President; Stage 3.5 adds no audit UI. Failure logging is a separate server operation after a failed database transaction and is best-effort if the audit transport itself is unavailable. Hosted Supabase behavior is not verified.
