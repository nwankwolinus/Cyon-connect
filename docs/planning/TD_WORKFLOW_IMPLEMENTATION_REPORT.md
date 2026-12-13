# Technical Admin Workflow Implementation Report

**Branch:** `development`
**Status:** IMPLEMENTED LOCALLY; HOSTED DEPLOYMENT AND LIVE BROWSER VERIFICATION PENDING AUTHORIZATION

## 1. Scope and implementation result

## 1A. Technical Admin membership approval update

Forward migration `20261212110000_technical_admin_membership_approval_authority.sql` adds the existing
`membership_application.queue.read`, `membership_application.details.read`,
`membership_application.approve`, and `membership_application.reject` permissions to the retained
internal `technical_director` position ceiling and active appointments. The user-facing role name is
Technical Admin. Existing Secretary and President approval permissions remain unchanged.

The Technical Admin workspace replaces the static workflow placeholders with server-enforced workflow entry points. The retained internal position identifier remains `technical_director`, while the role is displayed as Technical Admin. The live ceiling includes the existing governance and protected-data permissions plus membership queue, detail, approve and reject permissions.

| Workflow                                                | Implementation state           | Execution path                                                                     |
| ------------------------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------- |
| `executive.role.assign`                                 | Available                      | `/technical-director/governance` -> `assign_cyon_executive_role`                   |
| `executive.role.revoke`                                 | Available                      | `/technical-director/governance` -> `revoke_cyon_executive_role`                   |
| `executive.permission.grant`                            | Available                      | `/technical-director/governance` -> `grant_cyon_executive_permission`              |
| `executive.permission.revoke`                           | Available                      | `/technical-director/governance` -> `revoke_cyon_executive_permission`             |
| `executive.contingency.activate`                        | Server-controlled              | Audited database RPC plus `npm run td:contingency`; no browser activation endpoint |
| `membership_application.guidance_consent.evidence.read` | Available                      | Purpose-limited authenticated RPC and protected-read route                         |
| `membership_application.safeguarding.read`              | Available for existing records | Restricted metadata table and purpose-limited authenticated RPC                    |
| `membership_review_security_audit.read`                 | Available                      | Filtered, cursor-paginated read-only RPC and UI                                    |

## 2. Security and architecture

- Existing `assign_cyon_executive_role`, `revoke_cyon_executive_role`, `grant_cyon_executive_permission`, and `revoke_cyon_executive_permission` RPCs remain the only role/permission mutation authority.
- The new target projection requires an applicable Technical Admin governance permission and returns only active parish accounts, live appointments, and live grants.
- Role and permission grants remain bounded by the existing `executive_position_permission_ceiling`.
- All administrative mutations require trusted same-origin requests, server-side caller authentication, exact parish scope, and append-only audit records.
- Safeguarding records are stored separately from ordinary application projections, direct application-role table access is revoked, and reads are audited.
- Audit reads are exact-parish, filterable, cursor-paginated, read-only, and exclude their own audit-read events.
- Contingency activation/revocation uses a dedicated append-only delegation model and requires an active platform-admin role assignment, exact parish scope, bounded action allowlist, approved permission allowlist, and explicit authorization/identity references.
- The contingency model intentionally has no browser activation endpoint because the approved architecture requires server-controlled activation. The new CLI uses the caller's Technical Admin JWT and never a service-role credential.
- No Technical Admin permission ceiling or RLS policy was weakened beyond the explicitly approved membership review permissions.

## 3. Implemented artifacts

### Database

- `supabase/migrations/20261211150000_td_governance_workflows.sql`
  - Technical Admin target projection
  - Safeguarding metadata table and purpose-limited read RPC
  - Cursor-paginated authorization audit RPC
  - Bounded platform-admin contingency delegation/history and activation/revoke/status RPCs

### Application and infrastructure

- `modules/td-workspace/application/governance-contracts.ts`
- `modules/td-workspace/application/governance-services.ts`
- `modules/td-workspace/infrastructure/supabase-td-governance-repository.ts`
- `modules/td-workspace/presentation/http-outcomes.ts`
- `modules/td-workspace/presentation/technical-director-governance.tsx`
- `modules/td-workspace/composition.ts`
- `scripts/security/manage-platform-admin-contingency.ts`

### API and pages

- `app/api/technical-director/governance/targets/route.ts`
- `app/api/technical-director/governance/roles/route.ts`
- `app/api/technical-director/governance/permissions/route.ts`
- `app/api/technical-director/governance/protected/route.ts`
- `app/api/technical-director/governance/audit/route.ts`
- `app/api/technical-director/governance/contingency/route.ts`
- `app/technical-director/governance/page.tsx`
- `components/technical-director/technical-director-workspace.tsx`

### Tests

- `tests/database/executive-authorization-consent.test.ts`
- `tests/database/identity.test.ts`
- `tests/td-workspace/governance-routes.test.ts`
- `tests/td-workspace/governance-repository.test.ts`
- `tests/td-workspace/governance-presentation.test.ts`
- `tests/td-workspace/workspace-pages.test.ts`

## 4. Test coverage

Focused coverage includes:

- Authorized and unauthorized actors
- Permission-ceiling enforcement
- Exact-parish and cross-parish isolation
- Role assignment and revocation
- Permission grant and revocation
- Contingency activation/revocation and unauthorized access
- Safeguarding record isolation
- Consent evidence isolation
- Read-only paginated audit behavior
- Trusted-origin mutation checks
- Failure classification and audit recording
- Workspace availability states and permission-gated UI

## 5. Unresolved blockers and limitations

1. **Safeguarding ingestion procedure:** the approved policy does not define an authoritative safeguarding record creation workflow, evidence format, retention rule, or operator procedure. This implementation provides secure read access only; operational records must be introduced through a separately approved controlled process.
2. **Contingency pre-authorization:** the approved architecture defines the lifecycle but no hosted platform-admin identity or owner approval record is technically verified. The database workflow and server-only CLI are implemented, but activation is not authorized until a named active platform-admin identity and explicit approval evidence are available.
3. **Hosted deployment:** the migration has not been deployed to hosted Supabase and production was not accessed.
4. **Live browser and managed Supabase verification:** interactive browser behavior and real managed-role/JWT behavior remain pending authorized staging verification.

## 6. Verification status

| Gate | Result |
| --- | --- |
| `npm run lint` | Passed; 11 pre-existing warnings in `tests/membership-application/photo-cleanup.test.ts` |
| `npm run typecheck` | Passed |
| `npm run arch:check` | Passed; 206 modules, 591 dependencies, 0 violations |
| Non-database Vitest | Passed; 70 files, 463 tests |
| Database Vitest | Passed sequentially; 19 files, 157 tests |
| Focused TD database/API/UI tests | Passed |
| `npm run build` | Passed |
| `npm run security:bundle-scan` | Passed; 73 client files |
| `npm run secrets:scan` | Passed; 346 files |

## 7. KILL-CRITIC result

The implementation preserves existing authorization boundaries and does not grant unrestricted permissions or expose protected data through ordinary APIs. The remaining blockers are policy/operational, not silent security weakening: safeguarding ingestion and contingency activation require separately approved procedures and verified identities.

