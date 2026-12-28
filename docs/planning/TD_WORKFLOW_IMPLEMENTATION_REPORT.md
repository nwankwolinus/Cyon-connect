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
- `supabase/migrations/20261215174200_membership_review_decision_support.sql` (local only; not deployed)
  - Protected review supplement/photo/member-match access and audit
  - Bound screening-to-member matching and attached-photo approval guard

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
| `npm run arch:check` | Passed; 212 modules, 618 dependencies, 0 violations |
| `npm test` | Passed; 93 files, 646 tests, including clean-migration PGlite tests |
| `npm run build` | Passed |
| `npm run security:bundle-scan` | Passed; 77 client files |
| `npm run secrets:scan` | Passed; 355 files |

## 7. KILL-CRITIC result

The implementation preserves existing authorization boundaries and does not grant unrestricted permissions or expose protected data through ordinary APIs. The remaining blockers are policy/operational, not silent security weakening: safeguarding ingestion and contingency activation require separately approved procedures and verified identities.

## 8. Portal routing and submission integration follow-up (15 December 2026)

The workspace now maps each capability to its own destination rather than linking all cards to the generic governance page:

| Capability | Destination |
| --- | --- |
| Assign/revoke executive roles | `/technical-director/governance/assign-executive-role` and `/technical-director/governance/revoke-executive-role` |
| Grant/revoke executive permissions | `/technical-director/governance/grant-executive-permission` and `/technical-director/governance/revoke-executive-permission` |
| Guidance-consent evidence / safeguarding | `/technical-director/governance/guidance-consent-evidence` and `/technical-director/governance/safeguarding` |
| Membership review audit | `/technical-director/governance/membership-review-security-audit` |
| Membership review, details, approval, rejection | `/membership-review?workflow=queue`, `details`, `approve`, or `reject` |
| Contingency | `/technical-director/governance/contingency` (status portal only; activation remains server-controlled) |

Governance portal routes verify the exact capability against the live Technical Admin workspace context before fetching portal data. They reuse the existing governance services, RPCs and APIs. Membership-review modes reuse the existing parish-scoped queue, detail projections, screening and decision endpoints; they do not create or copy application records. Decision links open the existing application detail and focus the selected approval/rejection action. The existing required rationale, explicit confirmation and append-only decision/audit behavior remain in force.

The new database integration test submits a synthetic application through `submit_membership_application_with_protected_dob`, retrieves its real persisted queue/detail projection as a Technical Admin, screens and approves it through the existing review RPCs, then exercises the existing identity-link and account-activation procedures before verifying the member appears in the governance target list and can receive an executive appointment. This preserves the established separation: approval creates/associates the active member, while Auth-account linking and activation remain separate controlled operations; approval itself does not activate an account or grant an executive role.

Security-audit review now exposes the existing exact action-code filter and cursor pagination in the dedicated portal. Rejection, approval, detail, and queue cards show an authorisation-required state when their prerequisite queue/detail permissions are missing.

## 9. Membership application review redesign (15 December 2026)

The review page now operates on applications submitted through the existing registration pipeline and its persisted queue, detail, screening, photo, consent, and decision records. It does not create a second queue or duplicate application data.

- Screening is part of the approval/rejection form rather than a separate save step. The reviewer must provide screening and decision rationales, explicitly confirm the action, and select a server-verified parish member match when resolving a duplicate. The browser sends the public application reference; the server resolves internal application/member IDs and the database rechecks current parish permissions and state.
- Approval remains subject to the existing eligibility assertion, age and verified-consent checks. The photo guard requires a verified attached application photo. Successful approval continues through the established member-association path, which is covered from registration submission through Technical Admin review to executive appointment eligibility.
- Applicant photographs are served from private storage only after a scoped server-side authorization and audit check. The route sets private/no-store and content-sniffing protections; no signed/public URL or bulk download is introduced.
- DOB/age is decrypted server-side only for authorized approval review. Safeguarding fields are returned only to an actor with `membership_application.safeguarding.read`; consent status/evidence metadata is independently gated by `membership_application.guidance_consent.evidence.read`. Both access paths retain parish scope and append-only authorization auditing.
- Decision API outcomes now preserve authorization, not-found, conflict, eligibility, and service-failure distinctions instead of collapsing protected-access errors into a generic 404/denial.

The new local migration `20261215174200_membership_review_decision_support.sql` adds the guarded member-match binding, idempotent screening replay, protected supplement/photo/member-match resolvers, and approval-photo validation. It has passed the repository's clean-migration PGlite suite but has **not** been applied to any hosted Supabase project.

### Remaining constraints

1. The existing registration pipeline stores consent decision/evidence-reference metadata, not a consent document or evidence file. The portal therefore displays only authorized metadata; document viewing cannot be added until an authoritative upload/storage policy and pipeline are approved.
2. Screening is committed and audited immediately before the existing decision RPC, not in the same database transaction. If the decision fails after screening, the response explicitly says screening was recorded; an identical retry is idempotent and reuses the operation ID. This preserves the existing decision RPC and does not report a successful decision when only screening succeeded.
3. Live hosted Supabase and browser verification remain pending authorized staging verification. No migration was deployed, no production project was accessed, and no commit or push was made.

## 10. Membership detail loading incident (17 December 2026)

The blocking detail-page failure was caused by application code calling
`can_read_membership_application_review_details()` before requesting the application. That
preflight RPC is introduced only by local migration
`20261215174200_membership_review_decision_support.sql`; the migration is not applied to the
confirmed development Supabase project. The read-only development probe returned HTTP 404,
`PGRST202`, with the message:

> Could not find the function public.can_read_membership_application_review_details without parameters in the schema cache

This was a local-versus-hosted migration-state mismatch, not a missing application or an RLS
denial. The deployed `get_membership_application_review_detail(p_application_reference uuid)` RPC
was recognized by the development API and enforces the detail permission, parish scope, and
self-review exclusion itself. Detail loading now invokes that RPC directly. Its null result remains
`not_found` (including the RPC's anti-enumeration behavior); RPC failures and invalid response
shapes remain service failures and are logged with operation, Supabase code, and sanitized message.
Internal errors are not returned to the browser.

Supplemental safeguarding/consent metadata and photograph retrieval remain independent of core
detail retrieval. Their failures are logged and surfaced as unavailable/retry states rather than
replacing valid application details. Missing consent metadata is not treated as verified, and the
existing server-side decision gate continues to block approval when age-specific consent cannot be
verified. The review page retains the integrated screening and explicit approval/rejection actions.

The local decision-support migration remains **not deployed**. Features implemented only by that
migration (including protected supplement/photo metadata resolution and member-match binding) may
remain unavailable against the current development database until deployment is separately
approved. No production project was accessed, and no migration was deployed.

### 19 December RPC and authorisation follow-up

The supplemental RPC call uses the correct named arguments:
`p_application_reference` and `p_actor_auth_id`, both UUIDs. The function is defined only in the
pending decision-support migration, is `SECURITY DEFINER`, and is executable only by
`service_role`. It delegates record scope to the established review-target resolver; returns
safeguarding and consent fields only when the actor has their separate parish-scoped permissions;
and audits those protected reads. It is not a duplicate of the authenticated detail RPC, which
returns the ordinary review projection. A guarded read-only call to the confirmed development
project returned `PGRST202` for both this supplement RPC and the migration's
`resolve_membership_application_review_photo` RPC. The migration list also confirms
`20261215174200` is local-only.

The decision resolver call passes the authenticated ID returned by `auth.getUser()` as
`p_actor_auth_id` through the server-only service client. Its service-role check, named parameters,
and action permission selection are correct. `42501 application_decision_denied` can be raised for
an invalid service/actor/reference/action, unknown or non-parish application, self-review,
recusal, or missing detail/action permission.

The specific permission-check defect is in
`authorization_private.has_executive_permission_for_actor`, created before the non-member
executive account model. It unconditionally inner-joins an active `public.members` row and pins
the appointment to one hard-coded parish. In contrast, the later canonical
`has_executive_permission` explicitly supports active `non_member_executive` accounts and checks
the appointment's actual parish scope. Technical Admin is provisioned as a non-member executive;
therefore the old actor helper always returns false for that account, even with live grants. On the
confirmed development project, a read-only probe of the sole active non-member executive account
against the supplied reference returned `42501`. No actor IDs or applicant data were emitted.
Because the resolver intentionally anti-enumerates, that response alone does not establish whether
the reference exists or whether another denial condition also applies.

The pending migration now replaces the stale actor helper with the same account-shape and parish
scope rules as the canonical permission predicate. It still requires an active account, an active
member for member accounts (or the explicit non-member executive shape), an active appointment,
the role ceiling, a live explicit grant, and a parish scope. It adds no grants and does not change
the Technical Admin ceiling. Database regression tests cover Technical Admin, Secretary and
President decision authority plus cross-parish denial.

The photograph placeholder follows the failed supplement request: without the supplement
response, `photoAvailable` remains unknown. The separate private-photo path resolver is also
missing remotely with `PGRST202`, so current development cannot distinguish absent photo metadata
from a stored-object retrieval failure. Local code retains the private
`membership-applicant-photos` bucket, validates the stored UUID-based object path, and downloads
through the server-side service client; no public/signed URL is added. Storage-object existence
and validity were not established against the live project.

The supplied reference was not mutated, screened, approved, rejected, or used to create records.
An authorized live detail read could not be completed: the known service resolver denies the
non-member executive, and no authenticated reviewer session was supplied to invoke the deployed
detail RPC. Accordingly, the live existence and exact parish/status of this application remain
unconfirmed; no successful live application retrieval is claimed. Both the missing supplemental/
photo functions and the corrected permission helper require the pending migration to be applied
before a controlled reviewer acceptance test can verify the fix. No migration was deployed.

### Incident regression verification

| Gate | Result |
| --- | --- |
| Focused membership review and database regression tests | Passed; 4 files, 21 tests |
| `npm test` | Passed; 93 files, 646 tests |
| `npm run typecheck` | Passed |
| `npm run lint -- --no-cache` | Passed; 11 existing warnings in `tests/membership-application/photo-cleanup.test.ts` |
| `npm run arch:check` | Passed; 212 modules, 618 dependencies, 0 violations |
| `npm run build` | Passed |
| `npm run security:bundle-scan` | Passed; 77 client files |
| `npm run secrets:scan` | Passed; 355 files |
| `git diff --check` | Passed |

## 11. Changed-file inventory

### Added

- `../../app/api/membership-review/[reference]/members/route.ts`
- `../../app/api/membership-review/[reference]/photo/route.ts`
- `../../app/technical-director/governance/[workflow]/page.tsx`
- `../../modules/membership-review/infrastructure/review-diagnostics.ts`
- `../../modules/membership-review/presentation/review-applicant-photo.tsx`
- `../../modules/td-workspace/presentation/workflow-routes.ts`
- `../../supabase/migrations/20261215174200_membership_review_decision_support.sql`
- `../../tests/membership-review/application-page.test.ts`
- `../../tests/membership-review/detail-service.test.ts`
- `../../tests/membership-review/protected-material-routes.test.ts`
- `../../tests/td-workspace/workflow-pages.test.ts`

### Modified

- `../../app/api/membership-review/[reference]/decisions/route.ts`
- `../../app/api/membership-review/[reference]/route.ts`
- `../../app/api/membership-review/[reference]/screening/route.ts`
- `../../app/membership-review/[reference]/page.tsx`
- `../../app/membership-review/page.tsx`
- `../../components/technical-director/technical-director-workspace.tsx`
- `../../modules/membership-application/composition-photo.ts`
- `../../modules/membership-application/composition.ts`
- `../../modules/membership-application/infrastructure/supabase-membership-approval-repository.ts`
- `../../modules/membership-review/application/review-contracts.ts`
- `../../modules/membership-review/composition.ts`
- `../../modules/membership-review/domain/review.ts`
- `../../modules/membership-review/infrastructure/supabase-review-decision-audit.ts`
- `../../modules/membership-review/presentation/review-application-detail.tsx`
- `../../modules/membership-review/presentation/review-decision-panel.tsx`
- `../../modules/membership-review/presentation/review-queue.tsx`
- `../../modules/td-workspace/application/workspace-access.ts`
- `../../modules/td-workspace/composition.ts`
- `../../modules/td-workspace/presentation/technical-director-governance.tsx`
- `../../tests/database/identity.test.ts`
- `../../tests/database/membership-approval-member-lifecycle.test.ts`
- `../../tests/database/membership-review-access.test.ts`
- `../../tests/membership-review/decision-routes.test.ts`
- `../../tests/membership-review/presentation.test.ts`
- `../../tests/membership-review/routes.test.ts`
- `../../tests/td-workspace/workspace-pages.test.ts`

