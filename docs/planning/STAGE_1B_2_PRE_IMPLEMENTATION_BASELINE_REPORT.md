# CYON Connect — Stage 1B.2 Pre-Implementation Baseline Inspection Report

**Project:** CYON Connect  
**Stage:** Stage 1B.2 — Types, Domain and Application Services (Pre-Implementation Baseline Inspection)  
**Mode:** Read-only inspection (NO source, migration, test, dependency, or hosted changes)  
**Date:** 3 December 2026  
**Final Status:** `CONDITIONAL — SPECIFIC BLOCKERS REQUIRE OWNER DECISION`  

---

## 1. Current Repository Baseline

| Property | Observed Value |
| --- | --- |
| Current branch | `development` |
| Current `HEAD` | `7ff7ea381ea7e1082043dcebaa2e023dddf0d1dc` (`docs: diagnose TD post-migration verification state`) |
| `origin/development` | `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7` (`## development...origin/development [ahead 1]`) |
| Staged files | `0` (clean index) |
| Modified tracked files | `43` |
| Untracked non-ignored files | `130` prior to this report (`131` including this report; `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md` preserved) |
| WP-0 Checkpoint | Verified intact outside repo (`C:\Users\DELL\Desktop\CYON_Connect\cyon-connect-backups\sprint-3-checkpoint-20261203-101351`) |
| WP-1 Regression Baseline | Passed locally (`74/74` test files, `550/550` tests in deterministic batches; `typecheck`, `lint` [0 errors, 11 warnings], `arch:check` [158 modules / 416 deps], `build`, `security:bundle-scan`, `secrets:scan`, `git diff --check` passed; `npm run format:check` failed on 41 files) |

---

## 2. Relevant Database Artifacts & Actual Paths

All database artifacts below exist **locally** in `supabase/migrations/` (validated against PGlite + `tests/support/supabase-stub.sql` in WP-1; **not** all verified or deployed on hosted Supabase):

| Artifact | Purpose / Scope | Local / Hosted Status |
| --- | --- | --- |
| `supabase/migrations/20261007090000_platform_baseline.sql` | Schema/default-deny baseline & `platform_ping()` | Local verified (`migrations.test.ts` 5/5); part of earlier 24-migration hosted push |
| `supabase/migrations/20261008090000_identity_foundation.sql` | Core `public.org_units`, `public.members`, `public.user_accounts`, immutability triggers, `prevent_delete`, RLS | Local verified (`identity.test.ts` 38/38, `erd.test.ts` 3/3) |
| `supabase/migrations/20261008090001_org_units_own_account_rls.sql` | Explicit join policy `org_units_select_own_unit` replacing nested RLS | Local verified (`org-units-policy-correction.test.ts` 2/2) |
| `supabase/migrations/20261014080000_initial_identity_provisioning.sql` & `20261014080001_dev_disable_initial_identity_provisioning.sql` | Initial provisioning RPC & fail-closed hardening | Local verified (`initial-identity-provisioning.test.ts` 4/4) |
| `supabase/migrations/20261126090000_canonical_ijegun_parish_identity.sql` | Pins canonical parish UUID `3f1937e0-5f82-44d9-b919-7189649763b2` (`SS Joachim and Anne Catholic Church, Ijegun`) | Local verified (`canonical-parish-identity.test.ts` 1/1) |
| `supabase/migrations/20261126120000_membership_approval_member_lifecycle.sql` | Transactional approval creating/associating `public.members` without creating Auth/accounts | Local verified (`membership-approval-member-lifecycle.test.ts` 16/16) |
| `supabase/migrations/20261201090000_non_member_executive_identity.sql` | Adds `account_type` (`member` \| `non_member_executive`), nullable `member_id` for non-member executives, immutable `account_type` | Local verified |
| `supabase/migrations/20261201100000_owner_authorized_td_activation.sql` | Owner-authorized non-member TD provisioning/activation/bootstrap RPCs | Local verified (`td-owner-activation.test.ts` 3/3) |
| `supabase/migrations/20261202100000_bind_applicant_overview_to_auth_session.sql` & `20261202110000_technical_director_workspace_context.sql` | Applicant overview auth binding & TD workspace context RPC | Local verified; **NOT deployed to hosted Supabase** |

Supporting schema documentation:
- `docs/architecture/DATABASE_IDENTITY.md`
- `docs/architecture/ERD_IDENTITY.md`
- `docs/architecture/ARCHITECTURE_DECISIONS.md` (`ADR-007`, `ADR-008`, `ADR-009`)
- `docs/architecture/ORGANIZATIONAL_SCOPE_ARCHITECTURE.md` & `docs/architecture/PARISH_SCOPED_AUTHORIZATION_ARCHITECTURE.md`

---

## 3. Identity Schema Implementation Status

Inspection of `20261008090000`, `20261008090001`, `20261126090000`, `20261201090000`, `DATABASE_IDENTITY.md`, and `ERD_IDENTITY.md` confirms:

1. **Database model & documentation consistency:** `org_units`, `members`, and `user_accounts` are implemented and match `ERD_IDENTITY.md` (`tests/database/erd.test.ts` passed 3/3).
2. **Person → Member → Account relationship:**
   - Per `ADR-008`, there is deliberately **no `persons` table**; `public.members` is the stable CYON identity (`public.members.id` UUID PK, closed under `ID-1`), while person-level uniqueness (`FR-MEM-002`) cannot be proven by schema keys alone and remains an authorized human review responsibility (`Open Decision #3`).
   - `public.user_accounts` enforces `UNIQUE (auth_user_id)` and `UNIQUE (member_id)` with `ON DELETE RESTRICT` toward both `auth.users(id)` and `public.members(id)`.
   - `20261201090000` adds `account_type IN ('member', 'non_member_executive')` with a CHECK constraint requiring `member_id IS NOT NULL` for `member` and `member_id IS NULL` for `non_member_executive`.
3. **Supabase Auth as authentication authority:** No passwords, hashes, or tokens exist in `public` or `identity_private` tables; `user_accounts.auth_user_id` links directly to `auth.users(id)`.
4. **Separate status lifecycles:** `members.membership_status` (`pending`, `active`, `inactive`, `suspended`, `archived`) and `user_accounts.account_status` (`pending_activation`, `active`, `suspended`, `deactivated`) are independent columns with independent CHECK constraints and no coupling triggers.
5. **Organisation scope:** `org_units` models `archdiocese` → `deanery` → `parish` via `(id, unit_type)` and `(parent_id, parent_type)` composite FKs, seeded with the single operational parish (`SS Joachim and Anne Catholic Church, Ijegun`, UUID `3f1937e0-5f82-44d9-b919-7189649763b2`). `members` is constrained to `org_unit_type = 'parish'`.
6. **RLS & immutability foundations:** RLS is enabled on `org_units`, `members`, and `user_accounts`; `authenticated` has `SELECT`-only access gated on own `auth.uid()` (and `account_status = 'active'` for `members` and `org_units`); `prevent_delete` and `reject_column_change` triggers enforce non-deletion and immutable IDs/linkages.
7. **Generated Supabase database types:** **None present** in the repository (`ADR-008` §10 / `DATABASE_IDENTITY.md` §9 / `OPEN_DECISIONS.md` `TD-5`: deferred until the Supabase CLI local stack path is verified; Docker is currently stopped). Infrastructure adapters currently use explicit Zod projections.

---

## 4. ADR-007 Status

- **Status:** **`PROPOSED — NOT APPROVED`** for full organizational scope (`docs/architecture/ARCHITECTURE_DECISIONS.md` lines 69–80; `docs/planning/OPEN_DECISIONS.md` `TD-2`).
- **Implemented / approved subset:**
  - Typed `org_units` (`archdiocese | deanery | parish`) with optional parent and `members.org_unit_id` constrained to `parish` (Sprint 1B.1 common subset).
  - Exact persisted parish UUID/type equality for single-parish CYON membership review and executive permissions (`Stage 3.3` / `Stage 3.4A` owner-approved policy).
- **Blocked / unapproved under ADR-007:** `includes_descendants` semantics, Deanery/Archdiocese executive authorization, closure/path tables, member transfers between parishes (`ID-5`), and cross-unit RLS.

---

## 5. Existing Domain / Application Architecture

The repository already defines and enforces the target hexagonal architecture via `.dependency-cruiser.cjs` and `docs/architecture/MODULE_GUIDE.md` (`npm run arch:check`: 158 modules, 416 dependencies, 0 violations):

- **Layer flow:** `presentation → application → domain ← (ports) ← infrastructure`, wired only in `composition.ts`.
- **Hard isolation rules:** `domain` and `application` cannot import Next.js, React, `@supabase/*`, `server-only`, `infrastructure/`, `app/`, `components/`, or `process.env`. Cross-module internal imports are forbidden (`no-cross-module-internals`).
- **Existing `modules/identity/` implementation (Sprint 1B.2A / 1B.2C / 1B.3 / 1B.4 already partially present!):**
  - `modules/identity/domain/contracts.ts`: `ORG_UNIT_TYPES`, `MEMBERSHIP_STATUSES`, `ACCOUNT_STATUSES`, `OrgUnitReference`, `ParishReference`, `MemberIdentityReference`, `UserAccountIdentityReference`.
  - `modules/identity/application/ports.ts`: `TrustedAuthenticatedUser`, `IdentityContextLookup`, `IdentityContextReader`.
  - `modules/identity/application/get-my-identity.ts`: `MyIdentityContext`, `GetMyIdentityResult`, `createGetMyIdentity` (enforcing `active` account + `active` member + caller-bound `authUserId` match).
  - `modules/identity/infrastructure/supabase-identity-context-reader.ts` & `supabase-trusted-authenticated-user.ts`: Zod-validated PostgREST reader (returning `access_denied` for `non_member_executive` and non-active accounts) and `auth.getUser()` adapter.
  - `modules/identity/composition.ts`, `modules/identity/presentation/*`, and `app/api/identity/me/route.ts`.
  - Existing tests: `tests/identity/domain-contracts.test.ts`, `tests/identity/application/get-my-identity.test.ts`, `tests/identity/infrastructure/supabase-identity-adapters.test.ts`, `tests/identity/presentation/identity-experience.test.ts`, `tests/identity/api/get-my-identity-route.test.ts`.
- **Shared kernel (`shared/`):** Pure primitives exist (`result.ts`, `app-error.ts`, `membership-age-eligibility.ts`, `technical-director-permissions.ts`, `logging/logger.ts`, `http/*`).

---

## 6. Requirements Traceability (Identity & Membership)

From `docs/planning/REQUIREMENTS_TRACEABILITY.md` and `docs/planning/OPEN_DECISIONS.md`:

| Requirement / ID | Current Recorded Status | Notes |
| --- | --- | --- |
| `FR-GEN-006`, `FR-SEC-029` | `IN PROGRESS` | Typed `org_units` subset only; broader `ADR-007` unapproved. |
| `FR-MEM-002`, `FR-SEC-003`, `BR-CC-001` | `IN PROGRESS` | `UNIQUE (auth_user_id)` & `UNIQUE (member_id)` enforced; person uniqueness is human screening (`Open Decision #3`). |
| `FR-MEM-003` (`ID-1`) | `IMPLEMENTED` / `CLOSED` | `public.members.id` opaque UUID PK (Stage 3.4C.4 clarification). |
| `FR-MEM-006`, `FR-MEM-012` (`ID-2`) | `PLANNED` / `NOT YET IMPLEMENTED` (`OPEN`) | No member-profile PII table or field-level profile access exists. |
| `FR-MEM-005`, `FR-SEC-004` (`ID-6`) | `IN PROGRESS` (schema) / `PLANNED` (workflow) | Status columns exist; account activation, expiry, retries, and recovery workflows undefined (`OPEN`). |
| `FR-MEM-007`, `FR-MEM-008`, `FR-MEM-009`, `FR-MEM-010`, `FR-MEMA-005`, `FR-MEMA-006` | `PLANNED` / `IN PROGRESS` | Storage & non-deletion triggers exist; status transitions, self-service profile editing, member search, and returning-member flows unimplemented. |
| `FR-SEC-027` (`ID-3`), `ID-4`, `ID-5`, `ID-7`, `ID-8` | `IN PROGRESS` / `OPEN` | `ID-4` resolved ONLY for `GetMyIdentity`; `ID-3` (auth erasure/relink), `ID-5` (transfers), `ID-7`, `ID-8` remain `OPEN`. |
| `FR-PRI-003`, `FR-PRI-004`, `BR-CC-002`, `BR-CC-014`, `BR-CC-016` | `IN PROGRESS` | Own-row RLS, separated account/membership statuses, default-deny schema, and no-delete triggers implemented locally. |

---

## 7. Outstanding Sprint 3 Risks Carried Forward

Sprint 3 remains **conditionally closed** (`SPRINT_3_CLOSURE_REPORT.md`, `SPRINT_3_WP1_DATABASE_REGRESSION_REPORT.md`). The following Sprint 3 risks remain unresolved and **must not** be represented as cleared:

1. **R1 (HIGH verification risk):** Independent multi-session PostgreSQL concurrency (`approve/approve`, `reject/reject`, `approve/reject`, rollback+retry, permission revocation races) is `NOT VERIFIED` (WP-2 pending).
2. **R3 (HIGH operational risk):** Managed Supabase roles, function ownership/ACLs, RLS, PostgREST exposure, Vault/KMS secret custody (`dob-key-provider.ts` fails closed in `staging`/`production` without managed KMS), Auth `disable_signup`, and undeployed migrations `20261202100000` & `20261202110000` are `NOT VERIFIED` on `cyon-connect-security-test` (WP-7 pending).
3. **R4 (MEDIUM design limitation):** Direct authenticated RPC denials roll back transaction-local audit writes; bounded denial telemetry ADR/remediation is `DEFERRED` (WP-6 pending).
4. **R5 (MEDIUM):** Online `npm audit` advisory freshness is `NOT VERIFIED` (WP-3 pending).
5. **R6 (MEDIUM):** Browser accessibility & responsive UI behavior is `NOT VERIFIED` (WP-4 pending).
6. **WP-1 Conditions:** Local test suite requires isolated per-file DB runs due to `~0.88 GB` free RAM (unbatched `npm test` not run), `npm run format:check` fails on 41 files, and 11 lint warnings remain in `photo-cleanup.test.ts` (`R7` / WP-5).

---

## 8. Stage 1B.2 Readiness Assessment

- **Database & architectural foundation:** **SUFFICIENT for single-parish, read/contract-scoped Stage 1B.2 work** — tables, constraints, triggers, RLS, `non_member_executive` support, `.dependency-cruiser.cjs` boundaries, and the initial `modules/identity/` slice (`contracts.ts`, `ports.ts`, `get-my-identity.ts`) are already present and locally verified.
- **Why status is `CONDITIONAL` rather than unconditional `READY`:**
  1. `modules/identity/` already implements Sprint 1B.2A (`contracts.ts`) and Sprint 1B.2C (`get-my-identity.ts`); therefore, any **additional** Stage 1B.2 Types, Domain, and Application Services scope must be explicitly defined by the Project Owner rather than guessing which lifecycle workflows are now authorized.
  2. Several open owner decisions (`ADR-007` multi-parish/transfers, `ID-2` member profiles, `ID-3` auth erasure/relink, `ID-4` general membership-status access gating, `ID-5` transfers, `ID-6` account recovery/activation states, `FR-MEM-005` activation workflow rules, and `TD-5` generated Supabase types) directly gate specific domain/application services if included in Stage 1B.2.

---

## 9. Specific Blockers Requiring Project Owner Decision

1. **Scope definition of the next Stage 1B.2 increment:** Confirm which exact use cases beyond the already-implemented `GetMyIdentity` slice (`modules/identity/application/get-my-identity.ts`) are in scope for Stage 1B.2 (e.g., member/account lifecycle validation rules, non-member executive domain contracts, or account-activation domain orchestration).
2. **Account activation & recovery policy (`FR-MEM-005`, `FR-SEC-004`, `ID-6`):** If Stage 1B.2 includes account-activation domain/application services, the owner must specify activation states, identity/verification prerequisites, expiry, retries, failure handling, and recovery semantics (currently open in `OPEN_DECISIONS.md`).
3. **General membership-status access policy (`ID-4`):** Confirm whether `inactive`, `suspended`, and `archived` membership statuses deny all protected domain operations beyond `GetMyIdentity`.
4. **ADR-007 & member transfers (`TD-2`, `ID-5`, `ID-7`):** Confirm that Stage 1B.2 must remain strictly single-parish (`ParishReference`) with no descendant inheritance, Deanery/Archdiocese scope, or parish transfer domain services.
5. **Generated Supabase database types (`TD-5`, `ADR-008` §10):** Decide whether generated types (`supabase gen types typescript --local`) are deferred further (continuing Zod-validated infrastructure projections) or whether Docker/local Supabase CLI stack verification is prioritized first.
6. **Member profile PII (`ID-2`, `FR-MEM-006`, `FR-MEM-012`):** Confirm member profile domain models remain excluded from Stage 1B.2 until `ID-2` schema & field-level access design is approved.

---

## 10. Recommended Stage 1B.2 Implementation Boundaries

If authorized to proceed after resolving the scope/policy questions above:

1. **Preserve strict dependency direction:**
   - `modules/<name>/domain/` → pure TypeScript types, invariants, state-transition guards (`shared/` only; zero Supabase/Next.js/React/env imports).
   - `modules/<name>/application/` → use cases and port interfaces (`domain/` + `shared/` only; zero infrastructure/framework imports).
   - `modules/<name>/infrastructure/` → Supabase adapters implementing ports (`server.ts` / `admin.ts`, Zod projections unless `TD-5` typegen is unblocked).
   - `modules/<name>/composition.ts` → wiring only.
2. **Extend `modules/identity/` cleanly without duplicating existing `1B.2A`/`1B.2C` contracts:** Reuse `ORG_UNIT_TYPES`, `MEMBERSHIP_STATUSES`, `ACCOUNT_STATUSES`, `ParishReference`, `MemberIdentityReference`, `UserAccountIdentityReference`, and explicitly model `account_type` (`member` vs `non_member_executive`) where relevant.
3. **Hard exclusions inside Stage 1B.2:**
   - Do **not** implement multi-parish scope, `includes_descendants`, or member transfers (`ADR-007` unapproved).
   - Do **not** add PII fields to `members` or `user_accounts` (`ID-2` / `DATABASE_IDENTITY.md` §3).
   - Do **not** couple `account_status` and `membership_status` or auto-activate accounts on membership approval (`BR-CC-002`, `FR-MEM-005`).
   - Do **not** start API routes (1B.3), frontend UI (1B.4), or Sprint 4, and do **not** bypass Sprint 3's open release blockers (`R1`, `R3`–`R6`) before any deployment.

---

**HARD STOP:** Stage 1B.2 pre-implementation inspection is complete. No source code, migration, test, dependency, or hosted resource was modified. Awaiting Project Owner review and explicit decisions on §9 before creating an implementation plan or writing Stage 1B.2 code.
