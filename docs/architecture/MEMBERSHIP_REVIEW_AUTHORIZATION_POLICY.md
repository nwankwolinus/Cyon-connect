# Membership Review Authorization Policy — Stage 3.4A Design

**Status:** Design specification based on explicit owner-approved policy; no runtime authorization implemented.  
**Authority source:** Project Owner decisions supplied for Stage 3.4A. They approve action/position semantics. Permission code strings below are technical identifiers for implementation, not verbatim owner-provided codes.

See the [owner-approved authorization policy](../planning/SPRINT_3_STAGE_3_4A_OWNER_APPROVED_AUTHORIZATION_POLICY.md) for the decision record and full role matrix.

## Permission catalog and policy mapping

The design reuses the existing Stage 3.2 candidate strings where they match, preserving the `membership_application.*` naming convention. There is no existing runtime permission catalog for CYON review actions. The codes below are newly specified for later implementation, not live permissions or grants.

| Permission                                                  | Approved positions                                                                                  | Boundary                                                                               |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `membership_application.queue.read`                         | Secretary, President, PRO                                                                           | Parish-scoped queue projection only                                                    |
| `membership_application.details.read`                       | Secretary, President, PRO                                                                           | Role-specific ordinary fields; PRO excludes sacramental/sensitive fields               |
| `membership_application.approve`                            | Secretary, President, PRO                                                                           | Independent decision; enforce current lifecycle and eligibility/consent gates          |
| `membership_application.reject`                             | Secretary, President, PRO                                                                           | Independent decision; requires a non-empty reason                                      |
| `membership_application.guidance_consent.evidence.read`     | Technical Director, President, Secretary                                                            | Separate purpose-limited consent evidence projection                                   |
| `membership_application.safeguarding.read`                  | Technical Director, President                                                                       | Separate purpose-limited safeguarding projection                                       |
| `membership_review_security_audit.read`                     | Technical Director, President                                                                       | Read-only, scoped audit records                                                        |
| `executive.role.assign`, `executive.role.revoke`            | Technical Director                                                                                  | Position assignment based on verified appointment; President cannot alter TD authority |
| `executive.permission.grant`, `executive.permission.revoke` | Technical Director; President below TD; PLATFORM_ADMIN only during active TD contingency delegation | Other executives only and within target-role/policy ceiling; no self-grant             |
| `executive.contingency.activate`                            | Technical Director                                                                                  | Activate only a pre-authorized, bounded delegation                                     |

`membership_application.guidance_consent.review` from the earlier candidate catalog is not raw evidence access. It may represent a minimal derived consent status only if the projection is separately approved. Ordinary detail omits consent information until that rule is settled. Regardless of visibility, the decision operation must enforce the approved consent requirement.

## Effective authorization evaluation

For every protected request, the implementation must: verify the current Auth identity server-side; resolve its active application account; resolve the legitimate executive appointment and applicable CYON role; resolve an explicit permission under the approved role mapping; load the persisted resource parish; require exact parish ID and type match; check grant/revocation/expiry and any contingency interval; select the data projection allowed by that permission; apply account, lifecycle, consent, conflict, and concurrency restrictions; then perform only the authorized operation. Any missing or ambiguous input denies. Client IDs, editable metadata, URL/body scope, and long-lived role claims are never authoritative.

The Technical Director has no ordinary queue/detail/decision grant by virtue of office. Separate application access cannot be self-granted under the current policy. The President may provision/revoke approved permissions for other executives but cannot self-grant, alter Technical Director authority, or exceed the permission set approved for a target role. PLATFORM_ADMIN has no standing executive or data access; its temporary provisioning exception is governed by the separate contingency design.

## Scope and projection rules

Use exact persisted `(org_unit_id, org_unit_type)` equality; initial type is Parish. No Deanery/Archdiocese inheritance or client-selected parish is allowed. The migration at `supabase/migrations/20261008090000_identity_foundation.sql` inserts the Ijegun parish without a fixed UUID (`gen_random_uuid()` default). The actual ID must be resolved from a verified target database before implementation; do not put a guessed UUID in code.

The ordinary detail projection for Secretary, President, and PRO excludes DOB, sensitive consent evidence, safeguarding information, and audit history. President/Secretary retain their approved applicant-information access within these explicit separations. The Project Owner confirmed that PRO remains excluded from sacramental/sensitive fields under S3D-03; Stage 3.4A's new review/detail/decision permissions do not override it. Limit PRO to minimum nonsensitive review data; no routing or override process is inferred. The required derived consent status for PRO's decision workflow remains a projection specification to settle; no raw evidence is exposed by ordinary detail.

### Stage 3.4B proposed PRO consent-gate projection

The inspected application schema has no consent-evidence record, verification status, or consent-gate column. The submission route currently fails closed for applicants aged 16–17 because the approved consent process is not implemented. Consequently, this projection is **specified but not implementable or verified against stored evidence in the current baseline**.

Proposed minimum contract for a later authorized implementation: expose one derived, read-only enum `consent_gate` with values `clear` or `blocked` in the PRO review projection only. `clear` means either consent is not applicable or the authoritative restricted consent verifier has verified required consent. `blocked` means required consent is absent, invalid, or not verifiable. Do not distinguish those underlying cases to PRO. Do not expose age, DOB, applicability reason, evidence presence/type, provider identity, documents, signatures, URLs, filenames, timestamps, or evidence metadata. The decision operation must independently re-check the authoritative gate and reject approval when blocked; this projection is informational and never authorization to approve.

The value must be derived server-side from the approved eligibility rule and a future application-linked consent verification record. Missing/ambiguous data fails closed to `blocked`. It must not be computed from a client field, applicant payload supplied for display, or inferred from sensitive application content. A narrow server-side projection must return only this enum alongside the separately approved PRO nonsensitive detail fields; raw evidence remains confined to the approved consent-evidence path for Technical Director, President, and Secretary. Exact database representation and output field name remain an implementation detail; no view, function, API, policy, or schema is created here. Because `blocked` can imply a consent-related restriction, restrict it to the review purpose, exact parish scope, and audited PRO operation; confirm the privacy notice/assessment covers this derived disclosure before launch.

## RLS and service boundaries

Keep application and authorization tables private, RLS enabled, and direct browser table access denied. Use separate narrow server/RPC query contracts for queue, ordinary detail, consent evidence, safeguarding, audit, and provisioning. Apply identity, action, and exact scope on the server and bind target scope to the database read. Any SECURITY DEFINER function must have a fixed empty search path, qualified objects, constrained non-login owner, minimal privileges, no dynamic SQL or unnecessary CREATE grants, and revoked PUBLIC execution. Avoid policy recursion and preserve existing applicant policies.

Caller-JWT execution with `auth.uid()` is preferred where practical. Service-role access bypasses RLS and is never proof of a user's authority; any exceptional privileged operation must authorize the actor, action, scope, and resource before execution. Do not expose service-role credentials to the client.

### Stage 3.4C implementation addendum

The forward-only consent foundation now stores internal `pending`, `verified`, or `rejected` state and the server-stamped verification time in a private table; it does not store evidence or define its format. The application has a `guidance_consent_required` marker. A future PRO projection may map trusted server-derived `required = false` to `clear`, `required = true` with `verified` to `clear`, and required with missing/pending/rejected state to `blocked`. Do not expose the marker, raw state, verifier identity/time, or evidence to PRO. The requirement marker must be set by a trusted server from transient DOB eligibility; it is not applicant input. Current submission continues to reject ages 16–17, and there is no verification write path because the Secretary permission/scope evaluator and approved evidence source are absent. Thus the projection is not available at runtime, and the approval trigger is only a database foundation for future protected review operations.

## Provisioning and audit

The Technical Director is apex for executive role assignment and permission administration. The President may grant/revoke approved permissions for other executives under the bounded policy ceiling, but cannot alter positions, self-grant, grant above their authority, or change Technical Director authority/Supabase ownership. The Technical Director can revoke the President's delegated provisioning authority. PLATFORM_ADMIN can provision only while an explicitly TD-activated delegation is valid, within its operation allowlist, parish scope, and start/expiry interval; it cannot activate or renew itself.

Provisioning, contingency activation/expiry/renewal/revocation, and handover require attributable, append-only history. Read-only audit access is restricted to the Technical Director and President, separately from ordinary review and the reviewer's own decision history. Successful privileged changes and their required audit event should commit atomically. No grant, role, function, table, or policy is created in Stage 3.4A.

## Implementation dependencies

- One-time Technical Director identity bootstrap and actual identity verification; no UUID/email is asserted.
- Verified runtime lookup of the generated Ijegun parish UUID.
- Exact derived consent-gate projection semantics for PRO, without evidence access.
- Physical appointment, grant, delegation, and audit representations with append-only enforcement and concurrency controls.
- Secure grantor ceilings for the President and contingency PLATFORM_ADMIN.
- Authorized environment validation of Supabase RLS/private schema and project ownership.

### Stage 3.4D local read-path implementation

The previous sections preserve the Stage 3.4A design snapshot. The following local implementation supersedes statements above that say review queue/detail permissions or their projections are not implemented; it does not change the approved role policy.

- `public.list_membership_application_review_queue` and `public.get_membership_application_review_detail` are caller-JWT RPCs. They require a verified Auth session at the server boundary and independently check the current database permission grant on every call.
- Both functions use an empty fixed `search_path`, fully qualified references, `postgres` ownership, revoked `PUBLIC`/`anon`/`service_role` execution, and execute grants only to `authenticated`. Private application tables remain inaccessible directly to browser roles.
- Access is derived from the resource's persisted parish ID and type. The database permission evaluator checks an active account, active member, active appointment, position ceiling, unrevoked/unexpired grant, and the canonical parish scope. Client-supplied scope is not accepted.
- The queue returns public application reference, submitted time, reviewable status, applicant display name, screening outcome, and resubmission indicator. The `consentGate` status-only projection is returned only to an effective PRO; it is derived as `clear`/`blocked` without evidence metadata. Secretary and President receive no consent gate field.
- Detail lookup accepts only `submitted`, `under_review`, or `on_hold` applications and excludes the caller's own application. Missing, unauthorized, outside-scope, self-owned, and non-reviewable references all resolve to no detail.
- Detail data is built from explicit JSON field allowlists. PRO does not receive sex/marital status, addresses, sacramental fields, DOB/age, consent evidence, safeguarding information, emergency contact, school, or audit/history. The ordinary Secretary/President projection includes the approved ordinary address and sacramental fields but still excludes the separately protected consent evidence, safeguarding information, and security audit.
- HTTP handlers are uncached (`no-store`, vary by cookie), validate inputs, and use generic errors that do not reveal whether an inaccessible reference exists. The detail page remains server-rendered; sensitive detail is not passed through a client component.

This is local implementation and PGlite/API test evidence only. No hosted Supabase deployment or verification is claimed. Review decisions, assignment, evidence/safeguarding/audit readers, applicant intake activation, and operational handling remain outside this read-access increment.
