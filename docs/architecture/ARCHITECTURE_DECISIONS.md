# Architecture Decisions

Status key: **RECOMMENDED** (proposal), **PROVISIONAL** (stated by project documents, subject to validation), **OPEN**. Nothing here is stakeholder-approved.

## Selected technologies

| Choice                                       | Status                                        | Rationale / trade-off                                                                                     |
| -------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Next.js (App Router) + React + TypeScript    | PROVISIONAL (Charter §11, Project Definition) | One codebase for UI and server logic; trade-off: framework coupling, so business rules live in `domain/`. |
| Tailwind CSS                                 | PROVISIONAL                                   | Fast UI; v4 via PostCSS.                                                                                  |
| Supabase (Postgres, Auth, Storage, Realtime) | PROVISIONAL                                   | Fits RLS-based authorisation and low ops for a small team; trade-off: vendor coupling, RLS complexity.    |
| zod validation                               | RECOMMENDED                                   | Shared validation for web and future mobile.                                                              |
| Vitest                                       | RECOMMENDED                                   | Light, TypeScript-friendly.                                                                               |
| npm                                          | RECOMMENDED                                   | Already available; pnpm was not installed in the sandbox.                                                 |
| Vercel + GitHub Actions                      | PROVISIONAL                                   | Per project documents; CI only runs checks.                                                               |

## Alternatives considered

Separate Node API (NestJS/Express): rejected for now as unneeded complexity for ~300 members; revisit if mobile needs logic that cannot sit behind Next route handlers. Prisma/Drizzle ORM: deferred; not introduced in Sprint 0 (no unnecessary technologies).

## Services (existing-service discovery)

| Service                   | Evidence in repo                                         | Status                                                              |
| ------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------- |
| GitHub                    | None (new local repo, no remote)                         | UNVERIFIED; human action: create/confirm remote                     |
| Vercel                    | No `vercel.json`, no `.vercel`                           | UNVERIFIED; human action: link project                              |
| Supabase                  | No `supabase/config.toml`, no env file                   | UNVERIFIED; human action: confirm project, provide URL/keys via env |
| Database / Auth / Storage | Part of Supabase                                         | UNVERIFIED                                                          |
| CI/CD                     | `.github/workflows/ci.yml` added (not yet run on GitHub) | NOT RUN remotely                                                    |

## Unresolved technical decisions

Mobile repo layout; ORM/query layer and type generation; handling of Supabase Auth lockout/throttling (FR-SEC-022); account activation flow details; offline QR behaviour (Charter risk); email provider for recovery.

## Requiring stakeholder approval

FRS baseline sign-off (FRS §28); the four open business decisions (OPEN_DECISIONS.md); hosting cost limits; any move of Phase 2 items into MVP (FR-CC-006).

---

# Sprint 1A decisions (all RECOMMENDED; none stakeholder-approved)

Note: the earlier "Services" table above is still accurate: GitHub, Vercel and the Supabase project remain **unverified**. `lib/`, `domain/`, `services/` and `types/` referred to in Sprint 0 documents no longer exist (see ARCHITECTURE.md section 11).

## ADR-001 Module-first architecture

Business modules, not technical layers, are the primary boundary (`modules/<name>/{domain,application,infrastructure,presentation}`). Trade-off: more directories per feature and a composition root per module, in return for locality of change and a clean path to extract or reuse logic for mobile. Rejected: global layer-first folders (they encourage cross-feature coupling); `src/` relocation (churn without benefit).

## ADR-002 Supabase as infrastructure behind ports

Domain/application never import Supabase; adapters live in module `infrastructure/`. Three clients (browser, server-as-user, admin). Trade-off: extra indirection; benefit: testable rules and the option to change data access. Accepted risk: RLS and application code both encode access rules and must be kept consistent (tests required per module).

## ADR-003 Boundary enforcement with dependency-cruiser

Chosen over ESLint-only because it can express "not another module's internals" with capture groups and detect cycles. ESLint rules are kept for editor feedback. Rules are verified by fixture tests. Residual limit: dependency-cruiser sees imports, not runtime behaviour.

## ADR-004 Environment identity and destructive-operation safety

`APP_ENV` (development/test/staging/production) is the explicit deployment identity because `NODE_ENV` is `production` for every Vercel build. Destructive scripts fail closed. Remote-database override exists for disposable projects only and never overrides production.

## ADR-005 Liveness vs readiness

Two endpoints with different contracts (see ARCHITECTURE.md section 6). Readiness uses the service role only to call a no-data function; it exposes no detail.

## ADR-006 Realtime messaging boundary (design only)

Supabase Realtime is an infrastructure adapter behind a messaging application port. Channel authorization must be RLS-backed and private by default; executives do not get message-content access (FR-SEC-017). Open: Broadcast vs Postgres Changes, presence, message retention.

## ADR-007 Organisation scope model (PROPOSED; only a common subset implemented in Sprint 1B.1)

Requirement: FR-SEC-029 (scope enforceable across Parish, Deanery, Archdiocese) and FR-GEN-006.
Analysis: a single `parish_id` column is **not** sufficient, because (a) an executive assignment's authority may apply to one unit **or** to a unit and its descendants (e.g. a Deanery executive over its parishes), (b) a member may transfer between parishes while history must stay attributable, (c) reports and RLS need "is X within scope Y" checks.
Proposal: an `org_units` table (type: parish | deanery | archdiocese, nullable `parent_id`) now with a single parish row; records carry `org_unit_id`; assignments carry a scope unit and an explicit `includes_descendants` flag; add a closure/path structure only when a second level is actually used. Alternatives: `ltree` (compact, Postgres-specific), closure table (flexible, more writes), per-tenant databases (rejected: operational cost for ~300 members).
Not decided: deanery/archdiocese reality for CYON in this area, member transfer rules, cross-parish reporting rules. Nothing in this ADR is implemented.

**Sprint 1B.1 gate outcome (ADR-007).** Still not approved by stakeholders. A minimal subset that is valid under every option was implemented: typed `org_units` with an optional parent and `members.org_unit_id` restricted to a parish. Not implemented and still blocked on approval: executive scope assignments, `includes_descendants`, closure/path structure, transfer rules, cross-unit RLS. If stakeholders choose a model incompatible with the subset (for example deanery-level direct members), the fix is a small migration that relaxes one constraint.

**Stage 3.3 design clarification (PROPOSED; not an ADR approval).** For the initial membership-review increment, use exact parish UUID/type equality and do not implement `includes_descendants` or inherited Deanery/Archdiocese access. This narrows the first increment while preserving the existing hierarchy for later approved expansion. It does not settle the broader FR-SEC-029 organizational-scope policy or approve ADR-007. Any wider scope, transfer semantics, or cross-unit access remains subject to the existing owner/stakeholder approval gate. See `docs/architecture/PARISH_SCOPED_AUTHORIZATION_ARCHITECTURE.md`.

**Stage 3.4A scope status clarification.** The Project Owner has now approved the initial parish-scoped membership-review and executive permission policy. This approves exact parish association for the initial CYON review model only; it does not approve descendant inheritance, multi-parish or Deanery/Archdiocese authorization, transfer rules, or the broader future organization model. ADR-007 remains **PROPOSED / NOT APPROVED** for those broader questions. The current policy is recorded in `docs/planning/SPRINT_3_STAGE_3_4A_OWNER_APPROVED_AUTHORIZATION_POLICY.md`; no schema or hosted scope has been changed.

## ADR-009 — Owner-authenticated Technical Director activation

**Status: OWNER-AUTHORIZED for the fixed initial TD operation.** A signed-in fixed owner may confirm one non-member TD activation from the development application. The server validates the exact Auth UID, email, confirmation/block state, explicit `APP_ENV=development` and fixed project reference. A service-role-only transaction reuses the existing provisioning, activation and HMAC/Vault bootstrap functions and verifies a parish-scoped grant set before the UI reports success. The owner designation is migration-controlled in the private fixed bootstrap-subject row, and the eight-permission ceiling is frozen by a trigger. This does not transfer Supabase project ownership or grant `PLATFORM_ADMIN`. See [the full ADR](ADR-TECHNICAL-DIRECTOR-OWNER-ACTIVATION.md). Hosted deployment and account activation remain unverified and were not performed by the implementation stage.

## ADR-008 Identity data model (RECOMMENDED; implemented in Sprint 1B.1)

1. **Identity branches (extended by Sprint 3.4C.2):** member accounts follow `auth.users` → `user_accounts` → `members` → `org_units`; explicitly classified non-member executive accounts follow `auth.users` → `user_accounts` → executive appointment. The latter have `member_id IS NULL` and are not CYON members. Credentials remain only in Supabase Auth.
2. **No `persons` table**; the member record is the person's stable CYON identity. A submitted application remains independent until approval. Person-level duplicate prevention is a human, authorized reconciliation workflow; no email, phone, name, or date-of-birth uniqueness constraint can safely prove one natural person per member.
3. **Stable UUID membership identifier**: `public.members.id` is the canonical, globally unique membership identifier. PostgreSQL generates it with `gen_random_uuid()`, the primary key enforces uniqueness, an immutable-identity trigger prevents changes, and member rows cannot be physically deleted/reused. Do not add a second human-readable number without an approved use case and allocation/privacy policy. It is an opaque identifier; it does not encode parish or personal data.
4. **Separate lifecycles**: `membership_status` and `account_status` are independent; no role, permission or executive state in identity tables.
5. **FK ON DELETE RESTRICT** towards `auth.users` instead of cascade or SET NULL: no sync triggers, no accidental loss of history. Cost: removing an auth identity requires deactivating the account and a (future) controlled erasure procedure.
6. **No physical deletes** (trigger + no grants) instead of a generic `deleted_at`; status values carry the lifecycle.
7. **Personal data will live in a separate profile table** so identity rows can have simpler policies than PII.
8. **Declarative organisation checks**: composite foreign keys with a type column instead of triggers.
9. **Default-deny RLS** with own-row reads gated on an active account; writes only through the server-side service role after application authorization.
10. **Generated TypeScript types deferred** until the Supabase CLI path is verified (TD-5).
    Rejected: a `users.role` column (conflicts with BR-CC-002/003); unique email as identity; cascade deletes; broad authenticated read policies; an oversized generic audit framework in this stage.

**Sprint 3.4C.2 identity extension:** migration `20261201090000_non_member_executive_identity.sql` adds the constrained `account_type` discriminator and a null member link only for `non_member_executive`. Existing rows backfill to `member`. This is a narrow exception to the member-account chain, not a change to member identity or membership lifecycle. The fixed-target TD bootstrap requires the active non-member account plus an explicit appointment and fixed permission grants; account classification alone authorizes nothing. The TD does not receive review queue/detail permissions through bootstrap. The migration and bootstrap remain local repository artifacts; hosted application, identity and activation are not asserted.
