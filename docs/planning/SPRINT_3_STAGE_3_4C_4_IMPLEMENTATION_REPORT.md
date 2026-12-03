# Sprint 3.4C.4 — Person Identity, Membership Identifier & Approval Integrity

## Status

**SPRINT 3 — STAGE 3.4C.4 — CONDITIONAL PASS.** The membership identifier and reviewer-recusal integrity gaps are closed locally. Approval-time age revalidation remains a critical fail-closed prerequisite because DOB is not persisted and no verified KMS-backed eligibility evaluator exists. Do not treat membership approval as operationally ready or proceed to Stage 3.4D on this result.

## Baseline and safety

Inspected the existing uncommitted Stage 3 implementation, migrations, tests, identity ADR, identity architecture, lifecycle ERD, traceability, open-decision register and the Stage 3.4C.3B report. Branch is `development`; HEAD remains `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`. The worktree was already dirty, including the user-owned untracked RBAC plan and prior Stage 3 work; those were preserved. No hosted connection, hosted query/write, production access, deployment, staging, commit or push occurred. The Project Owner's pending application was not accessed or used in tests.

## Identity model and membership identifier

The existing architecture has no `persons` table. `public.members` is the stable CYON person/member identity and contains no PII. `public.user_accounts` links one Auth identity to one existing member; membership and account status remain independent. Application PII lives in `membership_private.application_data` and is not copied into member identity rows.

Resolved FR-MEM-003/ID-1 to use `public.members.id` as the canonical CYON membership identifier. It is a DB-generated UUID primary key with global uniqueness, immutable-ID trigger protection, and no physical deletion/reuse. It does not reveal parish or personal attributes. No separate human-readable number is warranted by approved requirements. Tests now verify generated uniqueness, duplicate and null rejection, immutability after archival, and non-reuse through the no-delete invariant.

There is no reliable natural-person key in the approved schema. Names, email, phone and DOB are insufficient for database uniqueness. Consequently the database cannot prove one row per human or prevent a reviewer from making an incorrect identity determination. No unsupported unique constraint, automatic matcher, or `persons` table was added. Explicit authorized same-parish active-member selection remains the only association path; uncertainty must block final association.

## Approval, consent and decision integrity

The existing approval transaction remains row-locked and operation-idempotent, with one terminal decision per application, atomic member creation/association, application update, business history and success audit. Existing member association requires a current active member in the exact parish and does not overwrite that member's identity. Approval does not create/link/activate an account or grant executive permissions.

The existing database trigger checks application-linked verified guardian consent when `guidance_consent_required` is true. It does **not** independently establish age at approval. Submission currently writes null to both `dob_envelope` and `kms_key_version`, and repository inspection found no decryption/KMS eligibility adapter. Therefore missing DOB, decryption failure, exact birthday comparison, under-16 rejection, and current age-band consent revalidation cannot be truthfully implemented end-to-end here. A client-supplied age or eligibility status would be forgeable; a generic service-role attestation without a KMS-backed source would not establish authoritative DOB. No such bypass was added. This limitation blocks safe approval until a protected KMS-backed eligibility service and transaction-bound approval check are implemented and tested.

Added `membership_private.application_review_recusals` and `public.recuse_from_membership_application(...)` in the new forward-only migration. The declaration is parish-scoped, rationale-bearing, actor-attributed, append-only, payload-bound/idempotent, and requires existing detail plus approve/reject permission. A database trigger prevents the recused actor from inserting a later decision for that application. Another already-authorized reviewer may decide under existing grants. This does not decide conflict criteria or assign a replacement. Decision reversal/correction remains unavailable; the existing one-decision constraint and append-only history deny silent edits. A separately approved correction authority/workflow is still needed for mistakes after a terminal decision or association.

## Migration and files

New migration: `supabase/migrations/20261126130000_membership_review_recusal.sql`.

Modified:

- `docs/architecture/ARCHITECTURE_DECISIONS.md` — clarify canonical UUID membership ID and natural-person uniqueness limits.
- `docs/architecture/DATABASE_IDENTITY.md` — document identifier and identity semantics.
- `docs/architecture/MEMBERSHIP_APPROVAL_TO_MEMBER_LIFECYCLE.md` — add recusal ERD entity and approval-age limitation.
- `docs/planning/OPEN_DECISIONS.md` — close ID-1; keep ID-2 and identity evidence decisions open.
- `docs/planning/REQUIREMENTS_TRACEABILITY.md` — mark FR-MEM-003 implemented against the existing UUID key.
- `tests/database/identity.test.ts` — membership UUID invariants and RPC inventory.
- `tests/database/membership-approval-member-lifecycle.test.ts` — recusal authorization, idempotency, append-only and enforcement tests.

The migration is additive; no historical migration was edited. No ERD table columns were changed outside the new recusal entity.

## Tests and verification

- `npm test -- --run tests/database/identity.test.ts tests/database/membership-approval-member-lifecycle.test.ts` — **PASS, 2 files, 46 tests**.
- `npm run lint` — **PASS**, zero errors; 11 existing warnings in `tests/membership-application/photo-cleanup.test.ts`.
- `npm run typecheck` — **PASS**.
- `npm run arch:check` — **PASS**, 117 modules and 292 dependencies; no dependency violations.
- Database verification: first suite pass produced **13 files / 120 tests passed** and one stale inventory expectation failure; after updating the expected table list, `tests/database/membership-application.test.ts` passed **17/17**. The focused `identity.test.ts` plus `membership-approval-member-lifecycle.test.ts` passed **46/46**. Full serial execution ran all **57 files / 434 tests** but ended with a Vitest worker `onTaskUpdate` timeout (exit 1). Bounded rerun `npm test -- --maxWorkers=2 --minWorkers=1` passed **57/57 files and 434/434 tests** with exit 0.
- `git diff --check` — **PASS**; Git emitted expected existing LF-to-CRLF working-copy warnings only.
- `npm run build` — **PASS** (Next.js production build compiled, type/lint phase and static generation completed).
- `npm run security:bundle-scan` — **PASS**, 39 client files checked.
- `npm run secrets:scan` — **PASS**, 210 files checked.
- Targeted Prettier check reported formatting differences in four large already-modified Markdown/TypeScript files; no whole-file reformat was applied to avoid unrelated churn.
- Concurrency: the lifecycle RPC uses application-row locking and unique constraints; the focused PGlite tests do not establish behavior under simultaneous real PostgreSQL sessions. No claim of race verification is made.
- Hosted Supabase/KMS behavior: not run; no hosted operation was authorized or performed.

## KILL-CRITIC

**Findings fixed:** the membership identifier had no explicit resolved semantics; recusal had no persistent enforcement. The member primary key already supplied a safe canonical identifier, and a minimal append-only recusal guard was added.

**Remaining critical limitation:** the current approval RPC can proceed without approval-time DOB decryption/revalidation; there is no technical deny gate for this missing check. Verified guardian consent alone does not prove age eligibility. Do not invoke or deploy/enable approval until an authoritative KMS-backed evaluator is available and the approved age rule is enforced at commit. This is an implementation blocker, not a completed fail-closed control.

Other bounded limitations: no approved authoritative natural-person identifier exists; no automatic identity matching is safe; terminal decision correction/reversal authority and workflow remain undefined; real PostgreSQL concurrency and hosted grants/RLS are unverified.

## Operational boundary

No application, member, account, Auth identity, role, permission, consent evidence, or hosted database state was modified. No account activation, executive bootstrap, applicant intake, cleanup, retention enforcement, photo deletion, Stage 3.4D implementation, Git staging, commit or push occurred.
