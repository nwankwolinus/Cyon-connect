# Technical Director bootstrap operator

## Owner-authenticated application activation (Stage 3.4C.6)

The application workflow is at `/technical-director/activate`. The designated owner signs in with the fixed existing Auth identity, reviews the target, parish and exact permission list, and explicitly confirms. The server checks the authenticated UID/email/confirmation/block status, `APP_ENV=development`, and the configured project reference before using its server-only service-role client.

The route calls `activate_initial_technical_director_as_owner` and then `verify_initial_technical_director_owner_activation`. The first is a service-role-only SQL transaction that invokes the existing provisioning RPC if no account exists, the existing activation RPC if pending, and the existing Vault/HMAC-backed manifest-v2 bootstrap. Provisioning, activation and appointment/audit records therefore commit or roll back together. The owner UID is also pinned to the private fixed bootstrap subject by `20261201100000_owner_authorized_td_activation.sql`; the TD permission ceiling is immutable. The application displays success only after the separate read-back confirms active non-member account shape, no member link, fixed parish, TD appointment, bootstrap consumption, provenance and exactly eight grants.

The HMAC/Vault safeguard has **not** been removed or replaced. PostgreSQL computes the short-lived signature using the existing Vault value, so neither the key nor signature passes through browser code. The old CLI/operator interfaces remain an isolated fail-closed operator boundary and are not called by the owner page. Neither workflow provisions or activates an Auth user, changes membership, creates a member, or grants `PLATFORM_ADMIN`.

This is local implementation evidence only. The migration has not been applied to hosted Supabase, and no hosted identity, Vault, ACL/RLS or activation result is claimed. Apply through the reviewed deployment process and verify the hosted project before enabling the workflow.

## Current state

`scripts/security/technical-director-bootstrap-manifest.ts` implements the v2 manifest contract, validation, canonical bytes, HMAC-SHA256 signing, constant-time verification, and synthetic-testable preparation. `scripts/security/technical-director-bootstrap-operator.ts` defines the isolated operator boundary. Its injected backend interface has a single execution method; a future approved hosted adapter must invoke only `bootstrap_initial_technical_director`. The existing platform administrator bootstrap is separate.

The operator currently **fails closed for real execution**. There is no approved local Vault key provider or hosted preflight/RPC/read-back adapter. No direct RPC adapter is shipped. Do not copy the Vault value into an environment variable or pass it as an argument. An approved provider must expose the key only to a server-side callback, never return or print it, and clear key buffers after use. A hosted backend must refuse execution unless its inspection and result-verification stages are implemented and successful.

## v2 contract and canonicalization

The strict manifest has exactly these 13 keys: `version`, `operation_id`, `project_ref`, `target_auth_user_id`, `target_account_id`, `target_org_unit_id`, `target_account_type`, `appointment_reference`, `owner_confirmation_reference`, `identity_verification_reference`, `issued_at`, `expires_at`, and `permission_ceiling`. `appointment_reference` must start with the signed literal `technical_director:` followed by the actual appointment evidence reference; this binds the fixed executive position into the existing signed v2 field without changing the database contract.

Target constants are the confirmed development project, Auth UID, parish, `non_member_executive` type, and the exact eight-permission ceiling in the database migration. The SQL bootstrap also binds the fixed subject row's email/UID and writes the fixed `technical_director` position. The operator requires and signs that same position in the appointment reference field; the database independently writes the fixed TD role. A separate position or target-email key would require a coordinated forward-only database contract change. The signed identity verification reference and target UID are present in the manifest.

Canonical bytes follow `authorization_private.bootstrap_manifest_bytes(jsonb)`: iterate in the SQL field order (captured as `TD_BOOTSTRAP_FIELD_ORDER`), encode each value as UTF-8, prepend its byte length as unsigned 4-byte big-endian (Postgres `int4send` network byte order), concatenate all fields. HMAC is SHA-256. The Vault entry `cyon-technical-director-bootstrap-v1` is JSON with `project_ref` and `hmac_key_base64`; the SQL function decodes canonical standard Base64 and requires at least 32 key bytes. The secret value is never printed or included in a manifest.

Timestamps must be UTC ISO-8601 with exactly millisecond precision (`YYYY-MM-DDTHH:mm:ss.sssZ`). Issue time has at most 60 seconds of future skew; expiry must be in the future, after issue, and within 15 minutes. Preparation defaults to five minutes. Operation IDs are UUIDs; database uniqueness and its locked singleton state enforce replay prevention.

## Local operations and synthetic tests

The `runTdBootstrapOperation` dispatcher exposes separate `validate`, `prepare`, `sign`, `verify`, `inspect`, and `execute` operations. Validation does not sign. Signing is returned only to an in-process caller; callers must never print or log the MAC. The backend and key provider are dependency-injected. Synthetic tests use a synthetic project, Auth UID, email, parish, account, evidence references, and a synthetic 32-byte key; none are suitable for production.

Run the focused synthetic suite with:

```text
npm test -- --run tests/security/technical-director-bootstrap-manifest.test.ts
```

No CLI operation supplies production signing capability until the approved Vault and hosted-read adapters are established. Never use the platform administrator signer or RPC for TD operations.

## Required preflight and operation controls

Before a future, separately approved real run, a trusted adapter must verify the Dashboard project reference, development `APP_ENV`, target Auth UID/email/confirmation/block status, exactly linked active non-member account with null member linkage, parish, exact ceiling, reconciled hosted migrations, and Vault secret presence. It must read back the resulting appointment and grants and confirm exact scope/ceiling and no PLATFORM_ADMIN or member personal-data permissions. All checks fail closed. Explicit confirmation must equal `EXECUTE TD BOOTSTRAP <operation_id>` after inspection. Only the dedicated TD RPC may be called.

The real account provisioning, account activation, and TD bootstrap remain distinct operations. No member or membership application is created or modified. Provision/activation history and bootstrap appointment/grants/audit are separate provenance records.

## Hosted identity and migration verification

Use [TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql](TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql) in the SQL Editor only after independently checking the Dashboard project reference. It contains SELECT-only checks for project/database identity, ordered migration versions, account shape/constraints, Auth identity, account linkage, private authorization objects/RLS, function signatures/security/privileges, permission ceiling, bootstrap state, secret presence without its value, appointments/grants, and operation history. Each query's expected interpretation is in the SQL comments; keep the output restricted and sanitized.

The CLI reported `Access token not provided` for `supabase projects list`, so the hosted project identity, Auth row, application account, migration history, Vault state, hosted ACLs/RLS, appointments, grants, and operation history are **NOT VERIFIED** here. Local project configuration and a CLI link reference are not hosted proof. Development provisioning opt-in remains false per the previously inspected local environment report; no enablement was performed.

## Recovery and approvals

This stage authorizes no hosted migration, Vault change, provisioning, activation, or bootstrap. If any future run partially fails, stop and retain sanitized evidence. Do not reset the one-time bootstrap state or retry with the same operation as a repair. Use the reviewed revocation/correction path and append-only history; if schema correction is needed, add a reviewed forward-only migration. Separate owner/operator approval is still required for migration deployment, Vault setup, provisioning, activation, and TD bootstrap.
