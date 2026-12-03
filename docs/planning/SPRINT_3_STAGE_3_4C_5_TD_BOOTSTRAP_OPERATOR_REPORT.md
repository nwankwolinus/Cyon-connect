# Stage 3.4C.5 — Hosted identity reconciliation and TD bootstrap operator

**Status: PARTIAL — local operator and synthetic verification implemented; hosted reconciliation and real activation remain unverified and blocked.**

## Hosted identity reconciliation

The owner-confirmed target used by the local guard is UID `5cb21e18-b2db-4729-a981-d080b52f936c`, email `nwankwolinus9@gmail.com`, project `crfcglxcsnmeovnipnko`, parish `3f1937e0-5f82-44d9-b919-7189649763b2`, position `technical_director`.

| Check                                                | Result                                                                                            | Evidence                                                                                                          |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Configured project reference                         | VERIFIED (local configuration only)                                                               | Filtered `.env.local` and `supabase/.temp/project-ref` both resolve to `crfcglxcsnmeovnipnko`. This is not hosted proof. |
| Actual hosted project / intended development project | NOT VERIFIED                                                                                      | `supabase projects list` failed: access token not provided.                                                       |
| Application environment                              | VERIFIED as development locally; hosted classification NOT VERIFIED                               | A local `APP_ENV` value does not establish hosted project environment.                                            |
| Development identity provisioning opt-in             | VERIFIED disabled (unset/empty locally)                                                          | The provisioner requires exact `true`; it remains disabled and was not enabled in this stage.                    |
| Hosted Auth UID exists                               | NOT VERIFIED                                                                                      | No authorized hosted Auth query/interface was available.                                                          |
| Email exact match and confirmed                      | NOT VERIFIED                                                                                      | No hosted Auth query.                                                                                             |
| Blocked/disabled status                              | NOT VERIFIED                                                                                      | No hosted Auth query.                                                                                             |
| Application account exists / conflicting account     | NOT VERIFIED                                                                                      | No hosted account query; no account was created.                                                                  |
| Account type and status                              | NOT VERIFIED                                                                                      | Expected post-provisioning type is `non_member_executive`; activation is separate.                                |
| `member_id` is null                                  | NOT VERIFIED                                                                                      | No hosted account query.                                                                                          |
| Provisioning history                                 | NOT VERIFIED                                                                                      | No hosted operation-history query.                                                                                |

No Auth or application row was modified, provisioned, or activated.

## Migration reconciliation

There are 23 local migrations ordered from `20261007090000_platform_baseline` through `20261201090000_non_member_executive_identity`. The exact local version order is:

`20261007090000`, `20261008090000`, `20261008090001`, `20261014080000`, `20261014080001`, `20261014090000`, `20261109100000`, `20261112100000`, `20261113100000`, `20261114100000`, `20261115100000`, `20261116100000`, `20261117100000`, `20261125100000`, `20261126090000`, `20261126100000`, `20261126110000`, `20261126120000`, `20261126130000`, `20261126140000`, `20261127100000`, `20261127110000`, `20261201090000`.

The latest local TD migration defines the fixed-target, Vault-backed HMAC v2 RPC and grants execution to `service_role`, revoking `PUBLIC`, `anon`, and `authenticated`.

| Hosted migration check                     | Result                                                                                                                                                                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Actual hosted migration history            | NOT VERIFIED (CLI authentication unavailable)                                                                                                                                                                                   |
| Missing/applied/equivalent/partial changes | NOT VERIFIED                                                                                                                                                                                                                    |
| Local ordering and dependencies            | VERIFIED by filenames and migration contents; history includes baseline/identity, member and application flows, executive authorization/TD target guard, membership lifecycle/review, protected DOB, and non-member TD identity |
| Vault and environment dependencies         | Local SQL expects `cyon-technical-director-bootstrap-v1` JSON `{project_ref,hmac_key_base64}`, canonical standard Base64 key >=32 bytes, plus the development target. Hosted presence is NOT VERIFIED.                          |
| Special handling                           | Do not use the historical initial identity provisioning function; later development override disables it. Keep PLATFORM_ADMIN bootstrap separate. No migration has been applied or history edited.                              |

The old reported hosted cutoff `20261117100000` remains historical, not a current fact. Read-only hosted comparison is packaged in [TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql](../runbooks/TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql).

## Operator and security

Added `scripts/security/technical-director-bootstrap-manifest.ts`, `scripts/security/technical-director-bootstrap-operator.ts`, and `tests/security/technical-director-bootstrap-manifest.test.ts`. The operator enforces strict v2 shape and target constants; canonical PostgreSQL-compatible bytes; HMAC-SHA256; constant-time comparison; timestamp bounds; active non-member/null-member account, confirmed unblocked identity, environment/project, migration/Vault/replay preconditions, exact parish and permission ceiling; explicit operation confirmation; an injected execution backend; and post-result verification. No production hosted adapter is supplied, so no RPC can be invoked from this implementation today.

The 13-key SQL v2 contract does not include separate email or position keys. The target UID and identity evidence are signed; the database's fixed bootstrap subject verifies the confirmed target email/UID. The operator requires the signed `appointment_reference` to start with `technical_director:` and the SQL function independently hardcodes that same position. Separate fields would require a coordinated forward-only SQL contract change. No historical migration was rewritten.

The code defines secure key-provider and hosted-preflight interfaces. No approved Vault signer or trustworthy hosted identity/migration/read-back provider exists in the current repository/session, so the operator boundary fails closed for real execution. No env-var key fallback, key output, Auth modification, bootstrap, platform-admin invocation, or hosted write occurred.

The complete read-only SQL package is [TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql](../runbooks/TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql); operator details and recovery controls are in [TD_BOOTSTRAP_OPERATOR.md](../runbooks/TD_BOOTSTRAP_OPERATOR.md).

## Validation results

- `npm test -- --run tests/security/technical-director-bootstrap-manifest.test.ts`: **PASS — 1 file, 5 tests** (synthetic identities and key).
- `npm test -- --pool=threads --maxWorkers=1 --minWorkers=1`: **PASS — 64 files, 482 tests**; duration 366.12 seconds.
- `npm run typecheck`: **PASS**.
- `npm run lint`: **PASS — 0 errors, 11 existing warnings** in `tests/membership-application/photo-cleanup.test.ts`.
- `npm run arch:check`: **PASS — 139 modules, 358 dependencies**.
- `npm run build`: **PASS — Next.js production build and static generation completed**.
- `npm run security:bundle-scan`: **PASS — 161 client files checked**.
- `npm run secrets:scan`: **PASS — 248 files checked**.
- `git diff --check`: **PASS**; Git printed existing LF/CRLF normalization notices.
- Targeted Prettier check for TypeScript and Markdown operator files: **PASS**. Prettier has no SQL parser configured for the read-only SQL package.
- `supabase migration list --linked`: **NOT VERIFIED**; CLI stopped before remote inspection because no access token is configured.
- `supabase status`: **NOT VERIFIED**; Docker Desktop Linux engine is unavailable. Database migration tests use local PGlite fixtures.

Local tests do not prove hosted Supabase identity, schema, ACL/RLS, Vault, or concurrency behavior.

## KILL-CRITIC

KILL-CRITIC: CONDITIONAL PASS — hosted identity/migration verification, approved Vault signer and preflight/read-back adapter, and separate owner approvals remain required before controlled deployment.
