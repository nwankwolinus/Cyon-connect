# Sprint 3.4C.2 — Application Identity Foundation & Technical Director Bootstrap

## Scope and safety

This increment implements the local application-identity provisioning path and hardens the existing signed Technical Director bootstrap. It did not create or link the hosted application account, create a member, activate an account, assign hosted authority, access production, run hosted migrations, or deploy. Existing local user changes were preserved. Account linkage and executive authority remain separate operations.

## Implemented

- Added `supabase/migrations/20261126110000_existing_auth_identity_linking_and_td_target_guard.sql` with service-role-only, `postgres`-owned SECURITY DEFINER RPCs for linking an existing confirmed Auth identity to an already-existing active member, and for separately activating a pending account.
- Linkage is fixed to the approved development project and parish, checks confirmed Auth email against the expected value, verifies the exact active parish member, uses advisory locks plus existing unique constraints, rejects duplicates and operation replay, and creates only `pending_activation` account state. It does not create a member or appointment.
- Activation requires the exact existing Auth/account/member linkage and active parish member, changes only account status, and records separate evidence references. Both operations append provenance to a private RLS-protected immutable ledger; direct access is revoked.
- Bound Technical Director bootstrap operations to the owner-confirmed development Auth UID/email and parish using a private fixed subject row and insert guard. The existing signed, one-time bootstrap function remains the only authority bootstrap path; this increment does not execute it.
- Added `scripts/security/existing-auth-identity-manifest.ts` and `scripts/security/provision-existing-auth-identity.ts`. The operator path requires `--execute`, explicit development enablement, `APP_ENV=development`, exact project endpoint/reference, exact parish, parent-process service credential, and strict operation manifest. It prints no secrets and suppresses provider error details. It has not been invoked.
- Preserved the existing separation among Auth identity, application account status, member status, parish membership, executive appointments, permission grants, and application-data access. Existing consent and authorization migrations remain in place.

## Verified facts and unperformed operations

The supplied development Auth identity is `nwankwolinus9@gmail.com` / `5cb21e18-b2db-4729-a981-d080b52f936c`. The supplied prior read-only check found no matching `public.user_accounts` record. The parish UUID is `3f1937e0-5f82-44d9-b919-7189649763b2`, type `parish`. These are accepted task inputs; this local run did not repeat hosted reads. No legitimate member UUID or linkage authorization/verification references were supplied, so no link/activation/TD bootstrap operation was run. No member details were fabricated.

## Tests and quality gates

Results will be recorded after this report's implementation is verified. Local PGlite migration tests use only synthetic database fixtures. They do not represent hosted Supabase records or prove managed-platform behavior.

## KILL-CRITIC

Initial review found and corrected an ambiguous `account_status` reference in the activation RPC. Further affected tests are being rerun. Final disposition is recorded after the full verification run.

## Remaining requirements

A later, separately authorized development operation must independently verify the Auth identity, identify the legitimate existing active member, and supply attributable approval and identity-verification references. The existing account must then be linked and independently read back before the TD signed one-time bootstrap can be considered. The evidence-source operational procedure and any external identity verification remain outside this local migration.

No applicant intake, review queue, cleanup, retention enforcement, photo deletion, production deployment, commit, or push was performed.

## Final verification (26 November 2026)

- Focused Stage 3.4C.2 and regression tests: **14/14 passed** across `application-identity-provisioning.test.ts`, `executive-authorization-consent.test.ts`, `canonical-parish-identity.test.ts`, and `existing-auth-identity-manifest.test.ts`.
- Full serial Vitest suite: `npm test -- --maxWorkers=1 --minWorkers=1` — **56 files passed; 424 tests passed**. One historical canonical-parish migration test was skipped by its own test logic; after removing an order-dependent FK from the bootstrap subject configuration, its exercised test passed on rerun.
- `npm run typecheck` — passed.
- `npm run lint` — passed with **0 errors and 11 existing warnings** in `tests/membership-application/photo-cleanup.test.ts`.
- `npm run arch:check` — passed (117 modules, 292 dependencies; no violations).
- `npm run build` — passed.
- `npm run security:bundle-scan` — passed (39 client files checked).
- `npm run secrets:scan` — passed (204 files checked).
- Prettier targeted check — passed for changed TypeScript, JSON and Markdown files. The SQL migration is not supported by the repository's Prettier parser configuration and was reviewed through migration execution/tests instead.
- `git diff --check` — passed (Git emitted only existing LF-to-CRLF working-copy advisories).

## KILL-CRITIC final review

The hostile review found two implementation issues during verification: an ambiguous SQL output-column reference in account activation and an order-dependent parish foreign key in the private bootstrap subject configuration. Both were corrected and the affected tests and full serial suite passed. The operator manifest rejects wrong project/parish scope and unknown fields; the database rejects wrong/unconfirmed target identities and bootstrap replay. Synthetic tests cover client RPC/table denial, duplicate/unconfirmed/wrong-email/wrong-parish/inactive link attempts, account/member status separation, activation replay, append-only evidence, bootstrap wrong-target denial, and existing applicant/consent regressions.

No unresolved critical local implementation defect was found. Hosted identity/account/member re-verification and the legitimate member/evidence inputs remain external preconditions for any later operation; this is not a claim of hosted verification or permission to execute.

**KILL-CRITIC: PASS — LOCAL IDENTITY AND BOOTSTRAP INFRASTRUCTURE VERIFIED**

## Git and operations

The worktree remains on its existing `development` branch and HEAD `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`; many pre-existing uncommitted and untracked Sprint 3 files remain alongside this increment. No files were staged. No commit, push, deployment, hosted write, Auth mutation or production operation occurred.

## Stage 3.4C.2 non-member executive identity implementation addendum

The Project Owner clarified that the Technical Director may hold an application account and executive appointment without CYON membership. Forward-only migration `20261201090000_non_member_executive_identity.sql` implements this as `account_type = 'non_member_executive'` with a null `member_id`; all pre-existing rows backfill to `member`, whose account shape continues to require a real member. Existing unique Auth linkage, unique non-null member linkage, FKs, independent account/membership statuses, immutable identity links, and default-deny policies are preserved.

The migration updates executive authorization evaluators and actor lookup to recognize active non-member executive accounts only alongside valid appointments, exact parish scope, active explicit grants, and permission ceilings. It adds fixed-target service-role-only provisioning and activation RPCs with separate account lifecycle states, append-only provisioning provenance and account-level security audit events. The operator manifest parser now accepts strict `provision_non_member_executive` and `activate_non_member_executive` operations and dispatches to those RPCs. Activation requires matching prior provisioning provenance. The identity-context adapter recognizes the account classification but denies it from member-only identity context; no membership or member data is synthesized.

TD bootstrap is now manifest v2, binds `target_account_type=non_member_executive`, and no longer requires `target_member_id`. It still requires a confirmed identity matching the private fixed target guard, an active account with prior account-provisioning and activation evidence, exact development project/parish, Vault-backed HMAC, bounded timestamps, unused one-time state and the fixed TD permission ceiling. Bootstrap remains distinct from PLATFORM_ADMIN and does not grant application queue/detail/approve/reject permissions. Null MAC is explicitly rejected. The database test fixture now provisions a synthetic non-member TD account through the new lifecycle and asserts that bootstrap creates no member.

Historical erratum: the supplied directive email (`nwankwolin9@gmail.com`) was erroneous. The migration guard and owner-confirmed Stage 3.4C.2 record correctly use `nwankwolinus9@gmail.com`, now reconfirmed as the only approved TD email in Stage 3.4C.9. The guard was preserved as the repository's source of truth; tests use synthetic Auth data matching it. Hosted identity verification is still required before real provisioning. No real account, member, appointment or permission was created, and no hosted operation was performed.

The migration and account lifecycle are validated only through isolated PGlite tests. This does not verify hosted migration history, Supabase-managed Auth/RLS/Vault behavior, or live identity. The shared hosted development database must not receive this migration until migration history is reconciled and a separate deployment authorization is granted.
