# Stage 3.4C.6 — Owner-authorised Technical Director activation

**Status: IMPLEMENTATION COMPLETE — hosted deployment and live activation NOT PERFORMED.**

## Summary

Implemented a minimal owner-only application workflow for the designated existing Auth identity to confirm its one-time parish-scoped Technical Director appointment. The implementation reuses the current non-member identity lifecycle and signed bootstrap instead of creating parallel role, permission, appointment, or audit stores.

## Reused mechanisms

- Existing Supabase Auth identity remains the login authority.
- `provision_non_member_executive_account` creates a pending `non_member_executive` account with `member_id IS NULL`; it creates no member.
- `activate_non_member_executive_account` separately activates only that account and records activation provenance.
- `bootstrap_initial_technical_director` verifies the existing manifest v2 HMAC from Vault, exact target/project/parish, account activation, one-time state and permission list; it writes the appointment, exact grants, audit and append-only authority history.
- Existing `executive_appointments`, `executive_permission_grants`, `authorization_audit`, `executive_authority_history`, and identity provisioning operation history remain authoritative.
- Existing ordinary grant and appointment functions remain unchanged. The TD ceiling is additionally frozen by a trigger.

## Implementation

- `app/technical-director/activate/page.tsx` and `modules/td-activation/presentation/owner-activation-panel.tsx` show the signed-in owner, fixed target UID/email, non-member classification, parish and exact eight permissions, with an explicit confirmation control.
- `app/api/technical-director/activation/route.ts` requires same-origin, bounded JSON, explicit confirmation and a v4 operation ID.
- `modules/td-activation/infrastructure/supabase-owner-activation.ts` validates `auth.getUser()` identity, exact confirmed email, block state, explicit `APP_ENV=development`, and the configured hosted Supabase URL's fixed project reference. It uses the existing server-only service-role client; no key or privileged credential enters client code.
- `20261201100000_owner_authorized_td_activation.sql` pins the owner UID to the existing fixed bootstrap subject, prevents modification through ordinary paths, freezes the TD ceiling, and adds a service-role-only transaction plus safe read-back function. The transaction calls existing provisioning and activation functions, creates and signs the existing v2 manifest inside PostgreSQL using the existing Vault key, calls the existing bootstrap, and verifies exact postconditions. Exceptions roll the whole transaction back.
- The same operation ID and repeated requests return the already verified appointment without duplicate accounts, appointments or grants. The operation uses an advisory lock and the existing consumed bootstrap state.
- No authenticated/anon execution grants were added. The workflow never calls the PLATFORM_ADMIN bootstrap and never modifies membership state.

## Architecture and documentation

- Decision: [ADR — Owner-authenticated Technical Director activation](../architecture/ADR-TECHNICAL-DIRECTOR-OWNER-ACTIVATION.md), also indexed as ADR-009 in `ARCHITECTURE_DECISIONS.md`.
- Updated `TECHNICAL_DIRECTOR_IDENTITY_BOOTSTRAP.md`, `DATABASE_IDENTITY.md`, `ERD_IDENTITY.md`, `OPEN_DECISIONS.md`, `REQUIREMENTS_TRACEABILITY.md`, and `TD_BOOTSTRAP_OPERATOR.md`.
- Extended the SELECT-only hosted verification package with owner designation, RPC privilege and ceiling checks.

## Hostile security review

- **Owner impersonation / designation bypass:** the application uses server-side `auth.getUser()` and fixed UID/email checks; the database rechecks the migration-controlled owner UID. Client roles cannot call either service-only workflow RPC.
- **Target/project/parish substitution:** target and scope are fixed by the private bootstrap subject and the existing bootstrap function; the route derives project reference from the configured URL and fails unless it matches the fixed development project.
- **Replay / duplicate operations:** transaction advisory lock, existing one-time bootstrap state and existing uniqueness constraints prevent duplicate effective appointment/grants; retry returns the existing verified result.
- **Permission escalation:** the bootstrap uses the fixed eight-code list, the database ceiling is immutable, the standard grant RPC still checks that ceiling, and the server rejects any read-back with extra/missing permissions.
- **Browser privilege disclosure / direct RPC:** service-role calls stay in server-only infrastructure; RPC ACLs are service-role-only; client bundle scanner passes.
- **Wrong parish / member or platform-admin authority:** fixed parish and non-member guard remain; no member is inserted; no platform-admin RPC is invoked; synthetic test confirms no `PLATFORM_ADMIN` assignment.
- **Partial failure:** provisioning, activation, HMAC bootstrap, audit, history, and grants occur in one PostgreSQL transaction. Missing Vault signing material is tested to leave no account or history behind.

## Verification

- Focused owner workflow: 22 tests passed across application, API and PGlite DB suites; the database suite was rerun after the final replay/privilege assertions (3 tests passed).
- Full serial suite: **68 files, 504 tests passed** with `npm test -- --pool=threads --maxWorkers=1 --minWorkers=1`.
- `npm run lint`: passed, 0 errors and 11 pre-existing warnings in `tests/membership-application/photo-cleanup.test.ts`.
- `npm run typecheck`: passed.
- `npm run arch:check`: passed, 145 modules / 374 dependencies.
- `npm run build`: passed; activation route and page compiled.
- `npm run security:bundle-scan`: passed, 48 client files.
- `npm run secrets:scan`: passed, 257 files.
- Prettier check on changed TypeScript/Markdown: passed. SQL files are not supported by the configured Prettier parser.
- `git diff --check`: passed (Git emitted only existing LF/CRLF normalization notices).
- `npm run check` as a single default-parallel command stopped at Vitest because Node workers ran out of memory. The serial full suite passed, and build/scanners were run separately.
- The PGlite full migration chain applied successfully, including the new migration and TD owner activation tests. No hosted migration validation was possible or attempted.

## External deployment status

No hosted migration was applied and no live account was provisioned, activated, or appointed. Hosted project branch/environment, Auth UID/email/block status, migration history, Vault presence/format, managed RLS/function ACLs, and activation remain NOT VERIFIED. The implementation requires an explicit `APP_ENV=development` server setting and a correctly configured server-only Supabase service-role key. A controlled deployment must reconcile those hosted facts first; this report makes no live activation claim.

## KILL-CRITIC

**PASS — local implementation boundary and synthetic verification.** Hosted operation is not part of this implementation result.
