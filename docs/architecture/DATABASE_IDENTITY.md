# Database: Identity Foundation (Sprint 1B.1)

Migration: `supabase/migrations/20261008090000_identity_foundation.sql`. ERD: `ERD_IDENTITY.md`. Security: `DATABASE_SECURITY.md`. Tests and seed strategy: `docs/engineering/DATABASE_TESTING.md`. Decisions: ADR-007 (gate) and ADR-008 in `ARCHITECTURE_DECISIONS.md`.

## 1. Scope

Implemented: `org_units`, `members`, `user_accounts`, their constraints, indexes, triggers, grants and RLS. Framework-independent identity vocabulary and reference contracts are now defined in `modules/identity/domain/contracts.ts` (Sprint 1B.2A). Not implemented: generated persistence types, lifecycle/domain rules, application services, API, UI, member profile data, roles/permissions/executive assignments, audit tables, or any other business module.

## 2. ADR-007 gate outcome

ADR-007 (organisation scope) is **PROPOSED, not approved**. Rather than invent the final model, only the subset common to every ADR-007 option was built: typed organisation units with an optional parent, and a member's single home parish. Deferred until ADR-007 is approved: executive scope assignments and "includes descendants" semantics, closure/path structures, member transfer history, cross-unit access rules and any RLS beyond own-row. The two interim rules that go slightly beyond the bare minimum (members belong to a **parish**; hierarchy order Archdiocese → Deanery → Parish) come directly from the project's stated hierarchy and are reversible by a migration that drops a CHECK/constraint.

## 3. Design decisions

**No separate `persons` table.** FR-MEM-002/FR-SEC-003 define one member record per person; a persons table 1:1 with members would only duplicate the key. The real-world "person" is the member record itself. The database cannot prove two rows are the same human (duplicate detection and merge are workflow decisions, FR-MEM-011, open decision #3), so person-level uniqueness is **not** enforced by constraint and must not be faked with email/phone/name uniqueness.

**`members` holds no personal data.** FR-MEM-006 fields (name, DOB, email, phone, ...) will go in a separate profile table so field-level protection (FR-MEM-012, FR-PRI-003) can be applied without exposing identity rows. Rule for later migrations: never add PII columns to `members` or `user_accounts` (the `authenticated` role has table-wide SELECT on its own rows).

**Identity branches (Sprint 3.4C.2):** member accounts follow `auth.users` → `user_accounts` → `members` → `org_units`. A tightly classified `non_member_executive` account follows `auth.users` → `user_accounts` → an explicitly granted executive appointment; `member_id` is null. It is not CYON membership and grants no permission by itself. Authentication stays in Supabase Auth; no credentials, hashes or tokens exist in `public`.

**Two ids on purpose:** `user_accounts.id` (application account id, used later for audit actor references and decoupled from the auth provider) and `user_accounts.auth_user_id` (provider identity).

**Stage 3.4C.4 membership identifier clarification:** `members.id` is the canonical membership identifier for FR-MEM-003. It is a database-generated opaque UUID, globally unique by primary key, immutable by the existing trigger, and not reusable because physical member deletion is denied. No second display number is introduced; no approved operational requirement justifies its format or allocation lifecycle. `members` remains the person identity in CYON, but the current schema cannot prove that two records represent different/same natural persons. Name, email, phone and DOB are not unique person keys. Existing-member selection remains an explicit authorized human decision; uncertain identity blocks association.

**Stage 3.4C.6 owner activation:** `20261201100000_owner_authorized_td_activation.sql` extends the private fixed bootstrap subject with an immutable owner UID and adds a service-role-only orchestration function. The application server authenticates the owner with `auth.getUser()`, checks explicit development environment and exact project, then calls the transaction. The transaction reuses the existing non-member provisioning, activation and HMAC/Vault bootstrap functions and returns only after verifying the exact parish-scoped eight-permission TD result. A second service-role-only RPC provides safe independent read-back. Ordinary browser clients cannot execute either function; member identity, membership status and member records are unchanged.

## 4. Tables

### org_units

| Column                     | Notes                                                                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `id` uuid PK               | `gen_random_uuid()`, immutable                                                                                                               |
| `unit_type`                | archdiocese / deanery / parish, immutable                                                                                                    |
| `name`                     | non-blank; unique among siblings of the same type (case/space-insensitive)                                                                   |
| `parent_id`, `parent_type` | optional parent; both null or both set; composite FK `(parent_id, parent_type)` → `org_units(id, unit_type)` verifies the parent's real type |
| `created_at`, `updated_at` | timestamptz, UTC semantics                                                                                                                   |

Hierarchy CHECK: archdiocese has no parent; deanery's parent (if any) is an archdiocese; parish's parent (if any) is a deanery. Parents are optional because the units above the initial parish are not yet defined. Types strictly descend, so cycles are impossible. One parish row is inserted by the migration (reference data, not personal data).

### members

| Column                         | Notes                                                                                                                                              |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id` uuid PK                   | stable member identity, immutable; never derived from name/email/phone/DOB                                                                         |
| `org_unit_id`, `org_unit_type` | home unit; composite FK to `org_units(id, unit_type)` with `org_unit_type = 'parish'`, so a member's home unit must be a parish (interim, ADR-007) |
| `membership_status`            | pending, active, inactive, suspended, archived (FR-MEM-009), default pending                                                                       |
| timestamps                     | as above                                                                                                                                           |

### user_accounts

| Column           | Notes                                                                          |
| ---------------- | ------------------------------------------------------------------------------ |
| `id` uuid PK     | application account id, immutable                                              |
| `auth_user_id`   | NOT NULL, UNIQUE, FK `auth.users(id)` **ON DELETE RESTRICT**, immutable        |
| `member_id`      | NOT NULL, UNIQUE, FK `members(id)` ON DELETE RESTRICT, immutable               |
| `account_status` | pending_activation, active, suspended, deactivated; default pending_activation |
| timestamps       | as above                                                                       |

### Non-member executive account extension

Forward migration `20261201090000_non_member_executive_identity.sql` adds `account_type` (`member` or `non_member_executive`) and allows nullable `member_id` only for the latter. Existing rows are backfilled to `member`. CHECK constraints enforce `member` + non-null member link or `non_member_executive` + null member link; existing Auth uniqueness, member uniqueness, and foreign keys remain. Account status is independent of membership status. Normal member identity lookup rejects a non-member executive account; executive authorization requires an active account, active scoped appointment, explicit live grant, and the position ceiling. Classification alone grants nothing.

Service-role-only non-member provisioning/activation RPCs are fixed-target to the TD subject guard, project and parish. Provisioning creates a pending account and append-only operation record only; activation changes account status only. The distinct TD bootstrap uses manifest v2, binds the non-member account and fixed target, and retains HMAC/Vault verification, one-time state, transaction, audit/history, and the fixed permission ceiling. No member, membership status, Auth user or hosted record is created by these local migration definitions.

## 5. Invariants enforced by the database

- One account per member and one account per auth identity (two UNIQUE constraints): **Person → Member → Account** cannot fan out. A member may exist without an account (pending applicant, FR-MEM-005 flow).
- Every account has an existing Auth user. Member accounts have exactly one existing member; non-member executive accounts have no member link. An account-type CHECK enforces the distinction.
- Statuses are limited to the defined values; membership and account status are separate columns with no coupling.
- Identifiers and linkage columns (`id`, `unit_type`, `auth_user_id`, `member_id`, `created_at`) cannot be changed (`reject_column_change` trigger).
- No physical deletes on any identity table (`prevent_delete` trigger, plus no DELETE grant to any role). History is kept by changing status (BR-CC-016, FR-MEMA-005, FR-MEMA-006, FR-SEC-027). No generic `deleted_at` column: `inactive`, `archived`, `deactivated` already express the lifecycle.
- Foreign keys use RESTRICT, so a referenced parent cannot disappear.

## 6. Auth linkage lifecycle

No sync trigger exists on `auth.users`. The server-side flow (Stage 1B.2+) creates the member and account rows explicitly after the auth identity exists. Deleting an auth identity that has an account fails by design (RESTRICT); use `account_status = 'deactivated'`. The `NOT NULL` choice is stricter than necessary and can be relaxed if pre-created accounts are ever required. A controlled erasure/re-link procedure is deferred (open decision ID-3).

## 7. Indexes

| Index                                                          | Purpose                                                                  |
| -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `user_accounts_auth_user_key` (unique)                         | account by auth user id (every request)                                  |
| `user_accounts_member_key` (unique)                            | account by member id                                                     |
| `members_org_unit_status_idx (org_unit_id, membership_status)` | members in an organisation, active members; also serves org-only filters |
| `org_units_sibling_name_key` (unique)                          | sibling name uniqueness                                                  |
| `org_units_parent_id_idx` (partial)                            | children of a unit                                                       |
| primary keys and `org_units_id_type_key`                       | member-by-id lookups; composite FK targets                               |

## 8. Audit considerations (not implemented)

Changes to `membership_status` and `account_status`, account creation/linking, and any org-unit change must be attributable to the authenticated actor (FR-MEMA-004, FR-SEC-030, FR-AUD). Account ids are stable and non-deleted, so audit rows can reference them forever. Because rows cannot be deleted and identifiers are immutable, audit references can never dangle. `updated_at` is only a convenience, not an audit trail.

## 9. Generated database types

Deliberately **not** generated in this stage. Generation needs the Supabase CLI (`supabase gen types typescript --local`) against a running local stack, which has not been verified in this repository (TD-5), and no TypeScript code consumes the schema yet. Hand-writing "generated" types would violate the rule against manual maintenance. Stage 1B.2 should add the script and committed output once the CLI path is verified.

## 10. Requirement coverage (database foundation only)

FR-SEC-003, BR-CC-001, FR-MEM-002, FR-MEM-009, BR-CC-002, FR-SEC-004, FR-SEC-027, FR-MEMA-005/006, BR-CC-016, FR-SEC-029 and FR-GEN-006 are **partially established**. Nothing is complete: workflows, domain rules, authorization and audit come later. **Deferred implementation:** FR-MEM-003 (membership identifier, format undecided), FR-MEM-006/012 (member-profile storage and field-level access; initial application classifications are recorded in owner-approved MLD-16), FR-MEM-011 (duplicate detection), BR-CC-003/015 (permissions, assignments).

## 11. Known limitations

- Duplicate persons cannot be prevented by the schema (see section 3).
- Member transfer between parishes is neither modelled nor blocked at the database level (only unreachable for non-service roles); needs ADR-007.
- Table owners/superusers can still TRUNCATE; protection relies on grants and migration review.
- Verified on PostgreSQL via PGlite with a stub of Supabase's auth schema, not on the Supabase CLI stack.

## 12. Identity domain contracts (Sprint 1B.2A)

`modules/identity/domain/contracts.ts` defines the migration's current organisation-unit, membership-status, and account-status vocabularies, plus domain-facing references for a member's home parish and its linked account identity. These contracts are not generated database types or persistence-row replicas; persistence integration remains deferred until the Supabase type-generation route is verified.

The contracts do not define status transitions, authorization, or whether inactive, suspended, or archived memberships restrict access. Account recovery and the account-status vocabulary require confirmation (ID-6); membership access semantics remain open (ID-4); organisation scope, member transfers, and the interim parish-only membership constraint remain subject to ADR-007 / ID-5 / ID-7. Duplicate-member resolution (open decision #3), compromised-auth identity handling, and controlled auth identity erasure or relinking (ID-3) also remain unresolved. No behavior depending on those decisions is implemented here.

## 13. Application contract: Get My Identity (Sprint 1B.2C)

The project owner approved FRS v1.0 and Stakeholder Requirements v1.0 as the working development baseline, subject to later formal sign-off. For this read-only use case, normal identity-context retrieval is permitted only for an active account with active membership. Other account or membership statuses are denied. This policy does not change database RLS, persisted records, or lifecycle state; administrative exceptions and recovery are not defined. See `docs/planning/OPEN_DECISIONS.md` for the recorded decision and scope.

`modules/identity/application/get-my-identity.ts` uses a trusted authenticated-user context and an application-owned `IdentityContextReader` port. It returns only account/member identifiers and active statuses plus the home organization identifier/type. Missing or inconsistent links fail closed; a lookup whose auth-user or account/member relationship does not match the trusted caller also fails closed. Denial and unavailable results do not expose identity details.

No Supabase adapter, persistence type, query, authentication flow, API, RLS change, or write operation is included. Database RLS still permits the authenticated user to read their own account row regardless of account status, and its member policy does not check membership status. The application use case applies the narrower approved normal-access policy; this increment does not claim that database access behavior has changed. Recovery, activation, status transitions, relinking, transfers, administrative exceptions, and duplicate resolution remain deferred.

## 14. One-time initial identity provisioning

Migration `20261014080000_initial_identity_provisioning.sql` adds a database-owner-only operation for provisioning the first identity in the CYON Connect development project. It explicitly binds to the existing Auth UUID and a reviewed parish UUID/type/name, creates distinct account/member UUIDs with active statuses, records an audit event, and closes the one-time operation atomically. It never assigns a platform role. Direct `service_role` INSERT/UPDATE on `members` and `user_accounts` is revoked until separately approved write workflows exist; server-side identity reads remain available. The schema cannot deduplicate humans from member rows, so the operation rejects any pre-existing member or account rather than guessing. See `docs/runbooks/INITIAL_IDENTITY_PROVISIONING.md` for the owner-run manual procedure. The Dashboard's human operator record remains a separate audit control; the database records only its caller role and supplied evidence reference.

## 15. Existing Auth linkage and activation (Sprint 3.4C.2)

Migration `20261126110000_existing_auth_identity_linking_and_td_target_guard.sql` supersedes the legacy first-identity operation for the development path. It provides two SECURITY DEFINER RPCs, owned by `postgres` and executable only by `service_role`: `link_existing_auth_user_to_member` and `activate_existing_auth_application_account`. Both are restricted to project `crfcglxcsnmeovnipnko` and parish `3f1937e0-5f82-44d9-b919-7189649763b2`. The link operation requires a confirmed existing Auth identity, a matching caller-supplied expected email, and an already-existing active member in the exact canonical parish. It creates only a `pending_activation` application account; it does not create a member, change membership status, or grant executive authority. Unique Auth/member constraints, transaction-scoped advisory locks, explicit operation IDs and append-only provenance prevent duplicate/replayed linking. Activation is a separate explicit operation and changes only account status after evidence references are supplied.

The provisioning-operation ledger stores operation type, identity/account/member/scope references, status snapshots, fixed development project reference, operator JWT role (`service_role`), approval and identity-verification references, and database timestamp. It stores no email or credential. Direct table access is revoked, RLS is enabled, and history is append-only. Existing `authenticated` access to `user_accounts` remains limited to the caller's own row by the existing policy; that is a status read, not linkage or activation authority.

The migration also binds the one-time Technical Director bootstrap to the owner-confirmed development Auth UID/email and canonical parish. It does not create or link the account, prove the hosted identity, or execute bootstrap. A local test fixture uses those identifiers only to exercise the target guard; it is not hosted evidence.

The real development Auth identity was confirmed to exist and the read-only linkage query found no matching `user_accounts` row. No member UUID or evidence reference authorizing a member association was supplied. Therefore no account link, member creation, or activation has been run. The later operator procedure requires a verified existing member UUID and attributable approval/identity-verification references, an explicitly enabled development environment, the exact development endpoint/parish, a dedicated operation manifest, server-side credentials from the parent environment, and an explicit `--execute` flag. The interface is `npm run identity:provision -- --execute <manifest.json>`; it has not been run in this task. It does not load credentials from local env files and prints neither credentials nor provider error details.
