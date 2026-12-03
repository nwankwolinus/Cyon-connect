# ADR — Owner-authenticated Technical Director activation

**Status:** Owner-authorized for the single initial Technical Director activation.  
**Scope:** Development application environment, project `crfcglxcsnmeovnipnko`, parish `3f1937e0-5f82-44d9-b919-7189649763b2`.  
**Decision date:** 1 December 2026.

## Context

The prior bootstrap required an operator-created manifest and a Vault-held HMAC key. That correctly protected the bootstrap but did not provide the designated project owner an authenticated application workflow. Provisioning, account activation, and appointment already have separate database mechanisms and audit/history structures.

The owner designation is the existing confirmed owner identity bound to the fixed initial TD subject: Auth UID `5cb21e18-b2db-4729-a981-d080b52f936c`, project reference `crfcglxcsnmeovnipnko`, and the approved parish. The owner UID is stored in the private bootstrap-subject row by migration and constrained to equal that fixed subject. The browser cannot edit that row.

## Decision

Add a minimal owner-only page and same-origin server route. The server calls `auth.getUser()` using the signed-in session and checks the exact owner UID, exact email, email confirmation, block status, explicit `APP_ENV=development`, and the Supabase URL project reference. The browser supplies only an explicit confirmation and a UUID operation identifier; it cannot supply the target, owner, project, parish, permission list, or approval evidence.

The server uses the existing server-only service-role client to call a single service-role-only database orchestration function. In one PostgreSQL transaction, the function:

1. Rechecks the migration-controlled owner/target designation, project, confirmed Auth identity and parish.
2. Reuses `provision_non_member_executive_account` only when the non-member account is absent; otherwise checks the existing account and provenance.
3. Reuses `activate_non_member_executive_account` only when the account is pending; otherwise checks active-account provenance.
4. Builds the existing strict manifest v2 and computes its HMAC inside PostgreSQL from the existing Vault secret. The key and MAC are never returned to the application or browser.
5. Calls the existing one-time `bootstrap_initial_technical_director` RPC, preserving its HMAC, expiry, fixed subject, parish, ceiling, replay and audit/history controls.
6. Verifies the active non-member account, consumed bootstrap state, appointment, exact eight grants, operation history and owner-attributed audit before returning.

The application then calls a separate safe service-role read-back RPC and displays success only if the server verifies the exact target, account shape, parish, position, bootstrap state, history and eight permissions. Database rollback keeps provisioning, activation and appointment atomic if any stage fails.

## Security properties and trade-offs

- Provisioning, activation and bootstrap remain separate existing functions and separate audit/provenance events; the new wrapper only makes their invocation atomic.
- HMAC/Vault is retained. No second bootstrap mechanism or browser-visible privileged RPC is introduced.
- The new workflow RPC and read-back RPC are executable by `service_role` only. Existing provisioning, activation and bootstrap RPC grants remain unchanged.
- Owner identity is bound by UID and project in the private migration-managed subject row; email is additionally verified, never used as the sole owner check. A trigger prevents ordinary update/delete of the designation.
- A database trigger freezes the eight-entry TD permission ceiling. Existing grant logic still requires an appointment and a permission present in that ceiling.
- The initial owner and TD subject are the same fixed Auth identity under the approved initial workflow. This grants only the parish-scoped TD appointment and ceiling, never `PLATFORM_ADMIN` or Supabase project ownership.
- The server-role credential remains server-side and retains its broad Supabase capability; application authentication checks and the narrow RPC boundary are therefore required defenses. A compromised service-role credential remains a high-impact server compromise.
- `APP_ENV` must be explicitly set to `development` and the configured hosted URL must resolve to the exact fixed project. This check is independent of `NODE_ENV`.
- The SQL migration and local tests do not prove that the hosted project has applied the migration or has the expected Vault item. Hosted deployment and execution remain separate operations.

## Rejected alternatives

- Exposing provisioning, activation, signing, or bootstrap RPCs to `authenticated`/`anon` clients: rejected because it would expose privileged authority and/or Vault-backed signing.
- Replacing the existing HMAC bootstrap with a new owner bootstrap: rejected as unnecessary duplication. The database workflow can create the existing short-lived MAC without disclosing the secret.
- Manually inserting an account, appointment, grant, or migration record: rejected because it bypasses constraints, transaction behavior, and provenance.
- Treating Supabase organization/project ownership as application authority: rejected; the application checks an explicit fixed owner designation and the authenticated UID.
- Using `PLATFORM_ADMIN` as a bootstrap bridge: rejected; the TD process remains separate and grants only the approved ceiling.

## Recovery

The database operation is atomic. If the server loses the response after commit, retrying returns the verified existing appointment without adding duplicate accounts, operations, appointment or grants. If the stored state is inconsistent, the operation fails closed; do not reset bootstrap state or mutate history. Correct through a reviewed forward-only migration and append-only recovery record.

## Validation evidence

Synthetic PGlite tests cover owner binding, client-role denial, rollback when Vault signing material is absent, successful account/provisioning/activation/bootstrap, exact permissions, no member creation, safe replay and independent read-back. Application tests cover identity/environment gates, route confirmation/origin checks, server-only RPC use and success only after a matching read-back. Hosted project identity, hosted migration state, Auth status, Vault presence and managed grants/RLS remain unverified until an authorized deployment operator performs those separate checks.
