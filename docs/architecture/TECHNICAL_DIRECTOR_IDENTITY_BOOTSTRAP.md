# Technical Director Identity Bootstrap — Option A

**Status:** Approved one-time bootstrap design; no Auth identity inspected, linked, or provisioned in Stage 3.4A.

## Stage 3.4B local verification (25 November 2026)

**Outcome: NOT VERIFIED.** Repository inspection confirms the structural identity chain `auth.users → public.user_accounts → public.members`; `user_accounts.auth_user_id` is unique and references `auth.users(id)`. That supports a future account link but does not identify the Technical Director, establish an executive appointment in the database, or prove a live account link. No Technical Director Auth UUID/account row or CYON executive assignment/grant store exists in the inspected migrations. No Auth identity was created, queried, or provisioned.

The repository contains two distinct mechanisms that must not be conflated with the Technical Director bootstrap design:

- `public.provision_initial_identity(...)` from `supabase/migrations/20261014080000_initial_identity_provisioning.sql` creates the first active member and `user_accounts` link. It does not assign Technical Director authority. Its project-reference guard is the literal `bpooqfgadtbyeduapwyi` (the separately designated production project). Do not invoke or reuse this function for Stage 3.4B or a future development bootstrap; its target binding must be reconciled by an authorized implementation change before any use.
- `public.bootstrap_initial_platform_admin(...)` from `supabase/migrations/20261014090000_platform_admin_bootstrap.sql` grants the separate `PLATFORM_ADMIN` role through its operator-controlled manifest. It does not establish a CYON executive role or Technical Director identity. `PLATFORM_ADMIN` is not a substitute bootstrap authority.

The proposed Option A process is **architecture-ready only as a design**. Its prerequisites are not verified: the Project Owner's actual Auth identity and matching active account are unknown; dashboard ownership and project reference have not been checked; no TD-specific one-time operation, executive role/grant schema, or independent read-back path exists in the repository. Bootstrap is therefore **not ready for execution**. This stage performed no dashboard, database, Auth, credential, or bootstrap operation.

### Stage 3.4C migration-sequence clarification

Historical migration `20261014080000_initial_identity_provisioning.sql` contains a project-reference guard for `bpooqfgadtbyeduapwyi` and defines a first-member/account operation, not Technical Director role assignment. The immediately following development-only migration `20261014080001_dev_disable_initial_identity_provisioning.sql` replaces that function with an unconditional rejection. Therefore, the **effective local development function is disabled and cannot provision identities**. Do not invoke it. The historical definition remains relevant to migration-stream review; this clarification does not assert what function is installed in any hosted environment. Any future TD bootstrap must be a separate, authorized, development-targeted implementation and must not repurpose this legacy first-identity operation.

## Known governance and repository facts

The Project Owner confirms the Technical Director appointment and approved Option A. That confirmation is not evidence of a specific Supabase Auth identity. No email, UUID, credentials, or account link is asserted. The existing identity model is `auth.users → public.user_accounts → public.members`; it contains no executive bootstrap mechanism. The Youth Chaplain's manual executive list is appointment evidence, not authentication.

The initial Ijegun Parish row is inserted without a literal ID; `public.org_units.id` defaults to `gen_random_uuid()`. The implementation operator must query the authorized runtime environment to verify the exact parish UUID/type. Do not guess it or substitute the parish name.

## Controlled one-time procedure

1. Verify the exact non-production target Supabase project using its authorized dashboard/project reference. Confirm actual project ownership and environment; this document does not assert either.
2. Retain the Project Owner's governance confirmation as the appointment authority reference. In a separate, controlled identity-verification step, have the Project Owner authenticate to the existing Supabase Auth identity and verify that identity through `auth.getUser()`/trusted administrative evidence. Do not accept a client-submitted UUID, email/name match, or editable metadata as proof.
3. Confirm the verified Auth UUID is linked to the intended active `user_accounts` row and correct member, without creating or mutating an Auth user/member as part of bootstrap. Any absent/ambiguous account or identity mismatch stops the process.
4. An authorized Supabase project owner/operator executes the single-use procedure through a private server-side administrative path. The procedure checks approved project, verified target, exact parish ID/type, no existing conflicting apex appointment, and unused bootstrap state. No ordinary API/browser invocation exists.
5. In one transaction, record the Technical Director assignment and its origin/actor/time/scope, create only the explicit TD grants approved by Stage 3.4A (audit, safeguarding, and consent-evidence readership; no ordinary application/review access), append a bootstrap event, and consume the one-time capability. The controlled administrative execution is the grantor; the target user is not permitted to self-assert authority.
6. Independently read back the resulting role/grants, verify a repeat attempt fails, and test that queue/detail/approval access remains denied without a separate approved grant. Disable/revoke the bootstrap execution path and retain a protected evidence reference.

Implementation should use a non-exposed schema and a single-use transaction callable only by the trusted platform administration path. Revoke execute from `PUBLIC`, `anon`, and ordinary `authenticated` roles. If a SECURITY DEFINER routine is used, require fixed empty `search_path`, qualified references, constrained non-login owner, minimum privileges, no dynamic SQL, and an atomic one-use guard. Keep service-role credentials server-side and out of code/logs/reports. Do not make a general admin API.

## Failure and recovery

Wrong project, missing identity proof, wrong account link, unknown scope, active conflicting TD assignment, used bootstrap, missing governance reference, or any partial failure aborts without granting authority. Repetition fails closed even for the same identity.

Correction is not a bootstrap retry. It requires a controlled project-level recovery, documented reason/authority source, preserving the original event, revoking the incorrect link, independently re-verifying the replacement, and a new attributable correction event. No self-service reset or automatic successor exists. If TD is unavailable, no President or PLATFORM_ADMIN automatically becomes TD; follow a separately approved emergency recovery procedure.

The Project Owner's decision assigns governance control of the CYON Connect Supabase account to the Technical Director. Actual Supabase organization/project ownership and the owner identity must still be verified in the authorized dashboard. Application bootstrap does not transfer Supabase ownership.

### Stage 3.4C.5 operator and hosted reconciliation

The local v2 signing and execution operator is implemented in `scripts/security/technical-director-bootstrap-manifest.ts` and `scripts/security/technical-director-bootstrap-operator.ts`; its runbook and SELECT-only hosted verification package are in `docs/runbooks/TD_BOOTSTRAP_OPERATOR.md` and `docs/runbooks/TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql`. Canonicalization matches `authorization_private.bootstrap_manifest_bytes(jsonb)`: SQL field order, UTF-8 bytes, each prefixed with a four-byte network-order byte length, then HMAC-SHA256. The Vault JSON encoding is `{ "project_ref": ..., "hmac_key_base64": ... }`, with canonical standard Base64 and at least 32 decoded bytes.

Synthetic manifest/cryptography/preflight tests pass. No trusted hosted connection was available: the Supabase CLI returned “Access token not provided” for project enumeration. Thus live Auth, application account, migration history, Vault presence, hosted grants/RLS, and bootstrap history are all NOT VERIFIED. No hosted change or identity operation occurred. The local operator has no concrete Vault signer or trusted hosted preflight/read-back adapter and fails closed for real execution. The SQL v2 manifest fixes target UID/project/parish/type and includes appointment, owner, and identity evidence references; SQL itself binds the confirmed email and fixed `technical_director` position. Separate fields would require a coordinated forward-only contract migration.

## Evidence at implementation

Retain a protected reference to verified project, subject/Auth UUID, account linkage, owner appointment source, operator, exact parish scope, installed permission set, timestamp, one-time consume result, retry-denial result, and post-bootstrap negative application-access check. Do not copy credentials or identity documents into project documentation.

### Sprint 3.4C.2 local implementation clarification

The later `20261126100000_executive_authorization_and_consent_verification.sql` migration implements the signed, one-time development Technical Director bootstrap previously described as a design. Migration `20261126110000_existing_auth_identity_linking_and_td_target_guard.sql` adds a database guard binding every bootstrap operation to the Project Owner-confirmed development Auth UID `5cb21e18-b2db-4729-a981-d080b52f936c`, confirmed email `nwankwolinus9@gmail.com`, development project reference `crfcglxcsnmeovnipnko`, and approved parish UUID. These fixed values are the owner-confirmed development target; they are not evidence that the real Auth row or account link has been re-read during this local task.

The real Auth identity exists, while the prior permitted read-only query found no matching `user_accounts` row. No legitimate member UUID is available in this repository task. Consequently, the identity-linking mechanism, bootstrap target guard, signed-manifest database mechanism, role/grant transaction, and replay checks are locally implemented and tested with PGlite only; no real application identity was linked and no TD bootstrap was executed. A later explicitly authorized development operation requires re-verifying the existing Auth row, confirming the legitimate active member and exact account linkage, securely preparing the already-designed short-lived signed manifest, and performing independent read-back. The legacy production-bound `provision_initial_identity` definition is not used; its later development override remains effective in local migration tests.

### Sprint 3.4C.2 non-member executive account clarification

The forward migration `20261201090000_non_member_executive_identity.sql` supersedes the member-required bootstrap prerequisite above. `user_accounts.account_type` now distinguishes `member` from `non_member_executive`; a member account requires a real member link and a non-member executive account requires `member_id IS NULL`. Existing rows are classified as members. The existing member-link flow remains intact.

The fixed-target service-role RPC `provision_non_member_executive_account` creates a pending account only. `activate_non_member_executive_account` separately activates that account. Neither operation creates an Auth user or member, changes membership, appoints a Technical Director, or grants permissions. Bootstrap manifest v2 binds `target_account_type=non_member_executive` and omits `target_member_id`; HMAC/Vault verification, fixed project and subject guard, parish validation, expiry, one-time state, audit/history transaction, and the fixed TD permission ceiling remain required. These are local migration definitions and synthetic PGlite tests; no hosted operation has occurred.

The fixed target guard remains the source of truth for the expected Auth email and UID. Historical user-provided spellings have conflicted; this change does not rewrite the guard or assert the current live Auth email. A later owner-authorized operation must verify the confirmed Auth identity against that guard before provisioning. Real account linkage and bootstrap remain unexecuted.

### Stage 3.4C.4 owner confirmation and deployment-readiness reconciliation (1 December 2026)

The Project Owner has confirmed the fixed target values: Auth UID `5cb21e18-b2db-4729-a981-d080b52f936c`, approved email `nwankwolinus9@gmail.com`, development project reference `crfcglxcsnmeovnipnko`, and parish scope `3f1937e0-5f82-44d9-b919-7189649763b2`. The prior reference `nwankwolin9@gmail.com` was an erroneous spelling introduced in a later directive; it is not accepted as an alias. The confirmed email matches the fixed target row inserted by `20261126110000_existing_auth_identity_linking_and_td_target_guard.sql`. This owner confirmation does not prove that the hosted Auth record currently exists, matches, or is confirmed.

The Stage 3.4C.2 non-member account path removes the prior active-member prerequisite: provisioning creates a pending `non_member_executive` account with `member_id IS NULL`; a separate activation operation is required before bootstrap. No member or membership application is created or changed. The Stage 3.4C.4 local verification found the repository has no TD-specific manifest-signing/activation operator, and hosted state could not be inspected because CLI authentication was unavailable. The SQL function contract is therefore not a complete operational activation procedure. Do not manually calculate/sign a real manifest or invoke the function; add and review a least-privilege operator path with synthetic signing vectors before controlled activation.
