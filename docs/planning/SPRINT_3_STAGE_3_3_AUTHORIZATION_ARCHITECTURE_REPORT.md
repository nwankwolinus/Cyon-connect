# Sprint 3 Stage 3.3 — Parish Scope & Authorization Architecture Report

**Status:** Design completed; no implementation.  
**Baseline:** `development` at `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7` at inspection.  
**Governance basis:** Stage 3.2B owner-approved governance baseline.  
**Next stage:** Stage 3.4, subject to explicit Project Owner approval and closure of its prerequisites.

## Scope and method

Inspected the repository, migrations, RLS/security documentation, applicant submission and identity code, existing RBAC architecture/proposal, Stage 3.1–3.2B records, open decisions, roadmap, and traceability before documenting this design. This stage is architecture and planning only. No source, tests, migrations, hosted resources, staging area, or application behavior was changed.

## Baseline and reconciliation

Implemented locally: typed `public.org_units` hierarchy; initial Ijegun parish seed; member home-parish link; application parish reference; server-side configured-parish resolution; verified Auth identity resolution; applicant-private application data and service-role submission RPC; distinct `PLATFORM_ADMIN` bootstrap catalog. See `supabase/migrations/20261008090000_identity_foundation.sql`, `supabase/migrations/20261109100000_membership_application_foundation.sql`, `supabase/migrations/20261112100000_membership_application_submission.sql`, `infrastructure/organization/operational-parish.ts`, `infrastructure/supabase/trusted-authenticated-user.ts`, and `infrastructure/supabase/admin.ts`.

Not implemented: CYON executive appointment/role assignments, reviewer grants, staff queue/detail access, reviewer RLS, or permission services. The pre-existing RBAC implementation plan remains proposal material, not evidence. Existing Stage 3.2 historical candidate text is read together with the later Stage 3.2B governance closure; Stage 3.2B supersedes conflicting grantor language. ADR-007 remains proposed and does not approve descendant inheritance.

## Architecture decisions

1. Verify Auth identity server-side, resolve the existing application account, and never rely on client user IDs, editable metadata, or role claims as current authority.
2. Keep organizational appointment, application role assignment, permission grant, account, member, and Auth identity separate.
3. Use persisted resource scope, comparing exact parish UUID and type to the active grant. No ancestor/descendant inheritance or home-parish shortcut in the initial increment.
4. Resolve each action from a current explicit grant; unresolved action mappings deny. Technical Director provisioning office grants no application access; `PLATFORM_ADMIN` grants no executive authority.
5. Re-evaluate assignment, grant, expiry, revocation, account status, resource scope, and applicable conflict/state constraints for each operation. A protected write rechecks within its transaction.
6. Keep applicant submission's server-resolved scope and private data boundary intact. Do not broaden the service-role path for reviewer requests.
7. Treat RLS as defense in depth, use private schemas/no broad table grants, and tightly constrain any future definer functions. Service-role bypass is not authorization.
8. Keep appointment, role, grant, business review history, and security audit history separate and separately authorized.

Details, Mermaid authorization flow, and scope design are in [the authorization architecture](../architecture/PARISH_SCOPED_AUTHORIZATION_ARCHITECTURE.md) and [organizational scope architecture](../architecture/ORGANIZATIONAL_SCOPE_ARCHITECTURE.md). Proposed entities are in the [conceptual ERD](../architecture/ERD_PARISH_AUTHORIZATION.md). The [threat model](../security/PARISH_AUTHORIZATION_THREAT_MODEL.md) contains 20 threat cases and future test requirements.

## Governance and permission boundary

The owner-approved Technical Director is the apex executive role/permission provisioning authority. Technical Admin is the legacy designation for the same canonical position. The Technical Director does not automatically receive applicant-data, review, safeguarding, business history, audit, or platform infrastructure access. No automatic succession is allowed. `PLATFORM_ADMIN` is separate.

Secretary routine-review direction, President final authority for escalated/disputed cases, PRO communication-only minimum-data boundary, and self-conflict prohibition are preserved from approved project decisions. They are not a blanket grant. Exact action-to-role mappings, projections, and permission identifiers remain unresolved where not explicitly settled; absent an approved mapping and explicit grant, access is denied.

## Scope and identity model

The current database hierarchy is Archdiocese → Deanery → Parish, but initial review authorization is one exact parish. The resource scope is loaded from the persisted application, not a request parameter. Future wider scope requires a new approved policy covering descendant semantics, transfers, deactivation and in-flight operations.

An executive appointment must be supported by a legitimate appointment reference; a role assignment records its representation in CYON Connect; a permission grant enables a specific action and scope. The Technical Director's Auth account identity and first authority bootstrap remain unverified. Bootstrap must be controlled, attributable, and independent of claims made by the account being provisioned.

## Authorization, RLS, and privileged operations

The flow is: verified Auth identity → active linked account → current appointment/role → explicit action grant → authoritative persisted scope → active/unexpired/unrevoked exact-scope grant → conflict/state checks → narrow operation → atomic required business history/audit. Missing or ambiguous inputs deny. Do not cache positive decisions in long-lived claims.

Prefer caller-JWT operations that can use `auth.uid()` for ordinary user authorization. Protect private tables with RLS and no broad direct grants; grant only narrow function execution. Future `SECURITY DEFINER` functions require fixed empty search path, qualified names, constrained non-login owners, minimal object privileges, no unnecessary schema creation, and `PUBLIC` execute revoked. Recheck effective privileges and policy recursion during implementation.

Use the server-only service role only for narrow operations that cannot use caller authority, after explicit server-side actor/action/scope checks. It bypasses RLS and is never evidence that a user is authorized. The existing applicant submission path remains separate.

## Revocation, audit, privacy

Current grants are checked on each request so account deactivation, role departure, Auth disablement, expiry, or revocation denies subsequent operations. Renewal is attributable; no expiry duration is invented. Transaction/revocation race semantics must be explicitly implemented and tested.

Appointment history, role assignment history, permission grant/revocation history, business review history and security audit remain distinct. Required audit for successful business changes commits in the same database transaction where possible. Denial logging that must survive rollback needs a separate durable mechanism. Audit-reader identity remains explicit and unresolved.

Use purpose-limited queue/detail projections. Preserve the approved DOB exclusion. Consent status and raw safeguarding evidence need separately approved access; unresolved safeguarding access denies. PRO receives only minimum communication data. No executive or platform title confers broad personal data access.

## Threat model and KILL-CRITIC

Twenty threats cover unauthenticated/applicant access, scope tampering and cross-parish access, self-escalation, TD bootstrap, Platform Admin conflation, stale/expired grants, service-role and client claim misuse, RLS, conflicting assignments, safeguarding, audit, provisioning/revocation, and TD identity compromise. Each has prevention, detection, residual risk, and future verification. This is design analysis, not executed security testing.

Hostile review found no critical architectural contradiction after constraining initial authorization to exact parish scope, current grants, and deny-by-default unresolved permissions. Residual implementation blockers are explicit below; this result does not imply code or database security tests passed.

## Open decisions and implementation dependencies

- Complete exact action-to-role mapping and queue/detail/contact projections; confirm all explicit permission identifiers.
- Verify/link the Technical Director Auth identity and design the controlled first-authority bootstrap.
- Define official appointment evidence source and retain its reference.
- Decide Technical Director self-provisioning boundaries and independent control for apex changes.
- Define safeguarding consent/evidence access and conflict fallback, including conflict involving the designated authority.
- Designate security audit reader(s), denial logging durability, and audit retention.
- Specify organizational deactivation, transfer, and future Deanery/Archdiocese authority semantics.
- Specify transaction locking/order and revocation behavior for in-flight operations; define session/cache invalidation.
- Validate Supabase managed roles, PostgREST exposure, RLS effective grants, and function-owner behavior in a separately authorized environment before hosted claims.

These are tracked in [Open Decisions](OPEN_DECISIONS.md); traceability is updated in [Requirements Traceability](REQUIREMENTS_TRACEABILITY.md). No new requirement IDs or ADRs were created. ADR-007 remains proposed pending its existing approval process.

## Roadmap and stage boundary

The roadmap records Stage 3.3 design complete and Stage 3.4 not started. Stage 3.4 may implement only after explicit Project Owner approval and satisfaction of its authorization, identity/bootstrap, data projection, audit, and scope prerequisites. No Stage 3.4 implementation began here.

## Verification

- Repository baseline inspected: `development`, HEAD `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`; prior user documentation modifications and untracked RBAC plan preserved.
- `git diff --check`: result recorded in final task report after documentation edits.
- Prettier check: result recorded in final task report after documentation edits.
- Application tests and quality gates: not run; this stage changed only documentation and the directive requested documentation checks only.
- No hosted Supabase connection, deployment, staging, commit, or push.

## Stage 3.4A governance decision supersession note

The Stage 3.4A Project Owner decision closes the exact review and data-reader mapping gaps recorded in the Stage 3.3 report: queue/detail/independent approve-reject for Secretary, President, and PRO; restricted audit readership for Technical Director/President; safeguarding readership for Technical Director/President; consent-evidence readership for Technical Director/President/Secretary; and subordinate President/temporary PLATFORM_ADMIN provisioning authority. The Stage 3.3 report remains a historical design snapshot. Technical implementation, actual Auth linkage, parish UUID lookup, RLS and hosted verification remain incomplete.

**Stage 3.4A clarification closure:** The Project Owner's follow-up confirms that PRO's S3D-03 sacramental/sensitive-field exclusion remains in effect alongside the newly approved review/detail/decision authority. This closes the field-level policy ambiguity without widening PRO data access. Implementation must still use a verified minimum nonsensitive projection.
