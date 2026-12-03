# Sprint 3.4C.3B — Approval-to-Member Lifecycle Implementation Report

## Status

**SPRINT 3.4C.3B — CONDITIONAL PASS.** The local lifecycle operation and verification are implemented. Hosted behavior is not tested, and this does not authorize or perform any hosted action.

The Project Owner's real application was not queried, approved, rejected, altered, linked, or used in tests. The supplied identifiers are intentionally omitted from this engineering report. All automated fixtures use synthetic identities and applications.

## Scope and baseline

Inspected the existing membership application, identity, consent, executive authorization, and identity-linking migrations, their PGlite tests, the lifecycle decision record, member identity ADR, and traceability. Implementation is additive and follows the existing `membership_private`, `authorization_private`, and Supabase migration conventions. No historical migration was edited. No Auth identity, account, executive appointment, permission grant, or hosted resource was changed.

## Implemented behavior

Migration `20261126120000_membership_approval_member_lifecycle.sql` adds:

- Append-only, operation-idempotent human screening history for `confirmed_duplicate`, `not_duplicate`, or `inconclusive` with authenticated reviewer, parish scope, rationale, optional evidence reference, timestamp and payload digest.
- Authenticated `public.record_membership_application_screening(...)`, which requires current detail access and an applicable approval/rejection permission in the application's exact parish, rejects self-review and non-reviewable state, and writes screening history, current outcome, application history, and successful security audit transactionally.
- Append-only `application_member_decisions` and `application_member_associations` with one final decision and one association per application.
- Authenticated `public.decide_membership_application(...)` for approval or rejection. It requires a reason, action-specific permission and parish-scoped detail permission; serializes on the application row; binds operation retries to actor and payload; and rejects second decisions.
- Approval gates: latest human screening must be `not_duplicate` for new-member creation or `confirmed_duplicate` for explicit existing-member association; the existing consent approval trigger remains authoritative; existing-member association requires an already-active member in the exact parish; new-member approval creates an `active` member in the application's parish. Application status, decision, association/member, business history and successful audit share one transaction.
- No account or Auth user is created, linked, or activated. No executive authority is granted. Existing-member status and account links are not modified.
- Private RLS-enabled tables with no API-role table grants; fixed-search-path, `postgres`-owned definer RPCs executable only by `authenticated`. Relevant permission grants are locked against concurrent revocation.

Status transitions supported by the operation are submitted/under-review/on-hold to approved or rejected. On-hold cases require a fresh screening disposition; approval requires `not_duplicate`. Rejection requires a non-empty rationale. No intermediate statuses were added.

## Identity, consent and policy boundaries

- No `persons` table, matching algorithm, PII copy, email/phone/name key, membership-number format, or profile schema was introduced.
- Existing-member association is an explicit, attributable human resolution, not inferred by similarity. Only active members in the same parish may be associated; the operation does not merge or relink identities.
- Approval creates membership status `active` only; application-account linking and activation remain separate and use the existing Stage 3.4C.2 mechanism in a later controlled operation.
- Consent-required applications remain subject to the existing verified-consent trigger. This RPC does not decrypt DOB; eligibility remains submission-time validated. No consent evidence is returned by either function.
- Latest Stage 3.4A approved permission definitions are used: Secretary, President, and PRO can act only when an explicit active parish grant exists. Self-review is explicitly denied. Conflict-of-interest cases beyond self-review still require an approved reassignment path.

## Artifacts

- Created `supabase/migrations/20261126120000_membership_approval_member_lifecycle.sql`.
- Created `tests/database/membership-approval-member-lifecycle.test.ts`.
- Updated `tests/database/identity.test.ts` and `tests/database/membership-application.test.ts` so the existing least-privilege RPC and private-table inventories cover the new migration.
- Created `docs/architecture/MEMBERSHIP_APPROVAL_TO_MEMBER_LIFECYCLE.md` with implementation-matched lifecycle ERD and limitations.
- Updated `docs/architecture/ERD_IDENTITY.md` to link to the additional lifecycle ERD while retaining existing identity-catalog test scope.
- Updated `docs/planning/REQUIREMENTS_TRACEABILITY.md` with a bounded, partial implementation update.
- Updated `docs/planning/SPRINT_ROADMAP.md` with the conditional local result and remaining operational prerequisites.

No account-linking migration, consent migration, or previous migration was rewritten.

## Tests and quality gates

Focused command: `npm test -- tests/database/membership-approval-member-lifecycle.test.ts` — **7 tests passed**. Coverage includes screening gate, atomic member creation, replay, actor/payload binding, self-review denial, existing-member association, cross-parish denial, unauthorized screening, rejection rationale, consent rollback, and direct table access denial.

Full serial command: `npm test -- --maxWorkers=1 --minWorkers=1` — **57 test files passed; 431 tests passed**. An initial run identified stale exact-inventory assertions; those regression tests were updated, and the final serial rerun passed.

Quality gate results:

| Check                                       | Result                                                                                       |
| ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `npm run lint`                              | PASS; 0 errors, 11 existing warnings in `tests/membership-application/photo-cleanup.test.ts` |
| `npm run typecheck`                         | PASS                                                                                         |
| `npm run arch:check`                        | PASS; 117 modules, 292 dependencies                                                          |
| `npm test -- --maxWorkers=1 --minWorkers=1` | PASS; 57 files, 431 tests                                                                    |
| `npm run build`                             | PASS                                                                                         |
| `npm run security:bundle-scan`              | PASS; 39 client files checked                                                                |
| `npm run secrets:scan`                      | PASS; 208 files checked                                                                      |
| Targeted Prettier check                     | PASS for changed Markdown/TypeScript; SQL parser is not configured                           |
| `git diff --check`                          | PASS; only existing LF-to-CRLF warnings                                                      |

No hosted test, migration, or production check was run.

## KILL-CRITIC and remaining limitations

**Findings addressed in this increment:** unrestricted direct access is denied; application self-review is denied; conflicting operations serialize on the application row; same-operation retry does not create a second member; distinct duplicate decisions fail; cross-parish and non-active existing-member links fail; approval without the required human no-match disposition or verified guardian consent fails; transactional exceptions roll back member, association, decision, status, history and audit writes.

**KILL-CRITIC: CONDITIONAL PASS — person/profile and membership-identifier prerequisites remain open; hosted verification was not run.**

**Open limitations:**

1. Human screening cannot prove one-person/one-member uniqueness from current schema. `members` has no identity profile and no approved unique identifier/matcher; ID-1 and ID-2 remain open. A reviewer must not make a no-match determination without approved evidence and must leave insufficient-evidence cases unresolved.
2. The migration creates a member identity row but does not copy application identity data into a member profile; the profile model and field access design remain outstanding.
3. Membership-number requirement FR-MEM-003 remains unresolved; the stable UUID is not represented as a display membership identifier.
4. Minimum-age checking happens at submission; this database operation cannot decrypt or independently revalidate DOB at approval. KMS-backed revalidation remains unverified.
5. There is no reversal/correction workflow after terminal decision, no general conflict-of-interest reassignment workflow, and denied-attempt durable logging is not implemented here.
6. PGlite does not prove behavior under real concurrent Postgres sessions, hosted Supabase grants/RLS, or managed Auth. Hosted verification remains not run.
7. Development deployment of this migration is not authorized by this stage.

Accordingly, local implementation is ready for review, but operational approval/member creation should remain gated where the existing owner-approved screening evidence and profile/identifier prerequisites are unresolved. No intake, cleanup, retention enforcement, photo deletion, reconciliation scheduling, account activation, or production deployment is activated.

## Git and operation safety

No staging, commit, push, deployment, hosted database connection, or production access occurred. Existing user changes were preserved. Final branch, HEAD, working-tree and staging state are reported in the completion response.
