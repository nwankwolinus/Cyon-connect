# Sprint 3 Stage 3.4B — Authorization Prerequisite Verification & Closure

**Date:** 25 November 2026  
**Branch / baseline:** `development` / `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`  
**Scope:** Local repository inspection and documentation only. No hosted Supabase access, credentials, database operations, Auth creation, role/permission provisioning, bootstrap, source changes, schema changes, or tests against a database.

## Executive result

Stage 3.4B is **CONDITIONAL**. The source confirms a structurally sound Auth-to-account foreign-key chain, but does not identify or link the Project Owner's Technical Director identity. There is no TD-specific executive role/grant schema or bootstrap function. A separate legacy first-identity provisioning function is hard-bound to the production project reference and must not be reused; it creates a member/account and grants no TD role. No bootstrap was attempted.

The Ijegun parish name and `unit_type = 'parish'` are present in migration seed evidence, but the UUID is generated at insertion. The local Docker database was unavailable, so no persisted local row could be queried. The actual parish UUID remains unresolved.

Stage 3.4A policy can be represented in documentation consistently, with historical conflicting statements retained and explicitly superseded. The current application schema has no guardian-consent evidence or gate-status representation, and the submission route rejects ages 16–17 pending the approved consent process. This report defines a proposed minimal PRO projection (`clear` / `blocked`) but cannot verify it against an authoritative consent record. No implementation is claimed.

## Repository baseline and preservation

- Current branch: `development`.
- HEAD: `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7` (expected baseline).
- Tracking: `development...origin/development`.
- Working tree already contained uncommitted and untracked planning/documentation work. It was preserved; in particular, `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md` was not changed, staged, or reformatted.
- Index was empty before this stage. No Git operation changed the branch or history.

## Technical Director identity and bootstrap

| Concern                                      | Result                              | Evidence / limitation                                                                                                                                                                                    |
| -------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity model                               | VERIFIED LOCALLY                    | `20261008090000_identity_foundation.sql` defines `auth.users → public.user_accounts → public.members`; `user_accounts.auth_user_id` is unique and references `auth.users(id)`.                           |
| TD identity existence                        | NOT VERIFIED                        | No email, Auth UUID, or account identifier is present in repository evidence. No hosted query is permitted.                                                                                              |
| TD account linkage                           | NOT VERIFIED                        | No matching account row can be checked; local database is unavailable. Structural FK compatibility is not proof of an actual link.                                                                       |
| Executive assignment storage                 | NOT PRESENT IN INSPECTED MIGRATIONS | Identity foundation explicitly excludes executive assignments/permissions. Existing `authorization_private` platform roles are distinct from CYON executive review authority.                            |
| TD bootstrap architecture                    | VERIFIED WITH LIMITATIONS           | The Stage 3.4A Option A design is documented, but no TD-specific implementation exists. Its identity, scope, grant representation, and read-back prerequisites are unmet.                                |
| Bootstrap readiness                          | BLOCKED                             | Do not execute until identity and account are independently verified, a TD-specific single-use mechanism exists, exact parish scope is verified, and the legacy production-bound function is reconciled. |
| Bootstrap execution / authority provisioning | NOT PERFORMED                       | No Auth, SQL, dashboard, or credential operation occurred.                                                                                                                                               |

`public.provision_initial_identity(...)` in `supabase/migrations/20261014080000_initial_identity_provisioning.sql` historically creates a first active member/account and has literal project-reference guard `bpooqfgadtbyeduapwyi`; it grants no TD authority and is not a TD bootstrap. The immediately following development-only migration `20261014080001_dev_disable_initial_identity_provisioning.sql` replaces it with an unconditional failure. Thus the effective local development function is disabled; this report does not claim hosted migration state. Do not call or reuse this legacy function. `public.bootstrap_initial_platform_admin(...)` is a distinct Platform Admin mechanism, not CYON executive authority and not an identity substitute.

No secret values were inspected or reported. No hosted project was contacted.

## Parish scope

| Field                 | Verified local evidence                                                    | Status                         |
| --------------------- | -------------------------------------------------------------------------- | ------------------------------ |
| Parish                | `SS Joachim and Anne Catholic Church, Ijegun` seed row                     | Verified from migration source |
| Unit type             | `parish`                                                                   | Verified from migration source |
| UUID                  | `org_units.id` defaults to `gen_random_uuid()`; seed inserts no literal ID | Unresolved                     |
| Persisted local value | No query performed because Docker API/daemon was unavailable               | Not verified                   |

The migration source is authoritative for the intended name/type, not for the generated runtime UUID. The exact UUID must be read from the authorized target environment in a separately permitted stage; do not use a guessed or test-only value.

## PRO consent-gate projection

The approved policy permits PRO to see only a minimum consent-gate status if needed, never consent evidence or protected sacramental/sensitive fields. The schema in `20261109100000_membership_application_foundation.sql` stores application metadata and an applicant payload but has no consent record/status. The 16–17 submission path currently returns a consent-required failure; the owner-approved requirements identify the method/evidence as unresolved and fail closed.

Proposed status-only contract, not implemented or verified:

| Projection | Meaning to PRO                                                                    | Data withheld                                                                                                                           |
| ---------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `clear`    | No consent gate applies, or the restricted verifier has verified required consent | Age/DOB, applicability reason, evidence presence/type, provider identity, documents, signatures, links, filenames, timestamps, metadata |
| `blocked`  | Required consent is missing, invalid, or not verifiable                           | Underlying reason and all consent evidence                                                                                              |

The future value must be derived server-side from the approved eligibility rule and an application-linked authoritative verification record. Missing/ambiguous inputs fail closed to `blocked`. This display value must never authorize approval: the protected decision operation must independently enforce the authoritative gate. Restrict it to the exact parish review purpose and audit access; confirm privacy assessment/notice coverage before launch. No field name, database object, endpoint, policy, or validation logic was added.

## Authorization policy consistency

The reviewed Stage 3.4A owner policy, architecture, bootstrap, contingency, threat-model, open-decision, traceability, and roadmap documents consistently separate executive assignment, permission provisioning, review access, sensitive-data access, and platform administration. The policy grants queue/detail/independent decision access to Secretary, President, and PRO; PRO remains excluded from DOB, consent evidence, safeguarding, audit, and sacramental/sensitive fields. President provisioning remains subordinate to Technical Director authority. Audit is read-only for Technical Director/President; safeguarding is limited to those two; consent evidence is limited to Technical Director/President/Secretary. Parish inheritance is not inferred. PLATFORM_ADMIN contingency remains activation-, scope-, and time-bounded, with no data access or self-activation/renewal. Handover has no automatic successor and requires predecessor authority revocation before successor provisioning.

Historical pre-Stage 3.4A policy statements remain visible as historical snapshots. The Stage 3.4A record marks the superseding decisions. The Stage 3.4A documentation's previous “resolve PRO consent-gate projection” open item is now addressed as a design contract here, while the missing source data/verification record remains an implementation blocker. No runtime authorization behavior is claimed.

## Open dependencies

- Independently verify the Project Owner's Auth identity and active `user_accounts` linkage in the authorized environment; do not invent identifiers.
- Verify project ownership/target and exact parish UUID in the separately authorized environment.
- Reconcile the production-bound legacy initial-identity function before any invocation; do not run it.
- Implement a TD-specific controlled bootstrap and CYON executive role/grant representation only under separate authorization.
- Establish approved consent evidence capture/verification and its privacy-reviewed data source before any `clear` status can be authoritative.
- Implement and test a PRO-only status projection, server-side approval gate, and field-level exclusions in a later authorized implementation stage.
- No Stage 3.4 or Stage 3.5 implementation authorization is implied by this report.

## Artifacts

Created:

- `docs/planning/SPRINT_3_STAGE_3_4B_PREREQUISITE_VERIFICATION_REPORT.md`

Updated:

- `docs/architecture/TECHNICAL_DIRECTOR_IDENTITY_BOOTSTRAP.md` — local evidence, status classification, and production-bound legacy-function warning.
- `docs/architecture/MEMBERSHIP_REVIEW_AUTHORIZATION_POLICY.md` — status-only PRO projection contract and implementation limits.
- `docs/planning/OPEN_DECISIONS.md` — current verification outcomes and remaining blockers.
- `docs/planning/REQUIREMENTS_TRACEABILITY.md` — Stage 3.4B evidence and downstream verification mapping.
- `docs/planning/SPRINT_ROADMAP.md` — Stage 3.4B conditional result and stop boundary.

No source, tests, migrations, schema, API, UI, Auth identities, hosted resources, or user-owned RBAC plan were changed.

## Verification

- `git diff --check`: passed after documentation edits (only line-ending warnings from pre-existing modified Markdown files).
- Targeted Prettier checks: passed for the new report, the two intentionally updated architecture documents, and the Stage 3.4B append ranges in Open Decisions, Requirements Traceability, and Sprint Roadmap. A whole-file Prettier check on the three long planning documents reported style differences; only the new Stage 3.4B ranges were formatted to preserve prior user edits.
- Local database availability: unavailable; `docker ps` could not connect to the Docker Desktop Linux engine. No database query or migration was run.
- Hosted verification: not performed by design.
- Application/database tests: not run; this stage is local architecture/documentation verification and the local database is unavailable.

## KILL-CRITIC

The identity chain alone could be mistaken for verified TD identity; this report explicitly separates structural compatibility from identity existence/linkage. The production-bound legacy provisioning function could be confused with a development or TD bootstrap; it is explicitly prohibited from reuse pending separately authorized correction. The parish seed could be mistaken for a fixed UUID; the generated identifier remains unresolved. The proposed PRO status could leak age/evidence information or be trusted for approval; the two-state coarse projection suppresses cause/evidence, and the decision operation must independently fail closed. These are documented blockers rather than passes.

**KILL-CRITIC: CONDITIONAL PASS — Technical Director identity/bootstrap, persisted parish UUID, and authoritative consent source remain unverified**

Stage 3.4B does not authorize Stage 3.4 implementation or Stage 3.5. Stop pending explicit Project Owner authorization.
