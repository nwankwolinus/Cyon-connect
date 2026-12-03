# Parish-Scoped Authorization Architecture

**Status:** Stage 3.3 design proposal; not implemented.  
**Governance source:** Stage 3.2B owner-approved governance baseline.  
**Scope:** CYON Connect membership-review authorization, initially for SS Joachim and Anne Catholic Church, Ijegun Parish.

## Purpose and evidence boundary

This document describes a proposed authorization architecture for later implementation. Existing `public.org_units`, member/account structures, applicant-owned policies, and service-role submission RPCs are implemented locally. Executive assignment, permission grants, and staff review authorization are not implemented. The Stage 3.2B governance decisions are approved; the precise action-to-role mapping remains as specified below. No hosted database behavior is asserted.

> **Implementation status clarification — Stage 3.4D:** The historical status above describes the Stage 3.3 design baseline. Local executive appointment/grant tables and the permission evaluator were added by preceding local stages; Stage 3.4D now implements authenticated read-only queue/detail RPCs against that authorization architecture. The RPCs bind access to persisted parish scope and current permission state. This clarification does not assert hosted deployment or verification.

## Governing principles

- Default deny. No title, account, membership status, client claim, or platform role implies review permission.
- Keep organizational appointment, CYON Connect role assignment, permission grant, authenticated identity, parish scope, and resource access distinct.
- The Technical Director (legacy technical designation: Technical Admin) administers executive role/permission provisioning. That authority grants no applicant, review, safeguarding, business-history, security-audit, or infrastructure access by itself.
- `PLATFORM_ADMIN` is infrastructure administration and never implies CYON executive or application authority.
- A permission is usable only for its explicit action and exact authorized organizational scope.
- Preserve the applicant submission path and its private data boundary. New reviewer access must not be implemented by broadening applicant or service-role access.

## Current implementation versus proposed model

Implemented locally: `public.org_units` is a typed parent-child hierarchy (Archdiocese, Deanery, Parish); the initial migration seeds the Ijegun parish. Members carry a home parish. Applications persist an organization unit reference, and submission resolves the configured parish server-side. Existing applicant policies expose only justified own-account data; membership application data is in a private schema with no staff review policy. The `authorization_private` platform-role catalog is a separate `PLATFORM_ADMIN` bootstrap mechanism.

Not implemented: executive appointments/role assignments, application permissions, parish-scoped grants, review queue/detail operations, or staff RLS policies. ADR-007's descendant scope model remains proposed, not approved. The initial design here deliberately uses exact parish scope only.

## Identity, appointment, role and grant

1. Resolve a Supabase Auth identity from a verified server session (`auth.getUser()`), never from a user-supplied UUID or editable metadata.
2. Resolve the application account through the existing unique Auth/account link. Require an active account for protected operations. Do not require or infer review authority from member status or a member's home parish.
3. Represent a legitimate executive appointment separately from an application role assignment. Retain appointment-source reference, scope, effective period, assignor, and revocation history. The accepted source/evidence format is an implementation prerequisite, not specified here.
4. Represent permissions as explicit action grants, independently scoped to one organizational unit. A role title does not expand a grant. No unresolved mapping is granted by default.
5. Bind grants to an account/assignment, exact permission, exact scope, grantor, approval/source reference, effective time, optional approved expiry, and revocation attribution. Do not invent a default expiry duration.

The Technical Director's first Auth identity linkage and bootstrap are not verified or implemented. Bootstrap must be controlled and attributable, independent of authority claimed by the account being created, and must not use public signup metadata or `PLATFORM_ADMIN` as appointment evidence. No user email or Auth UUID is specified.

## Action policy boundary

The Stage 3.2B record preserves Secretary routine-review direction, President final authority for escalated/disputed cases, reviewer self-conflict prohibition, and PRO communication-only minimum-data boundary. Those do not authorize every operation. Queue/detail projections, exact approval/rejection grants, match resolution, escalation routing, communication fields, and audit reading require the documented action mapping and applicable explicit grants. Until mapped and provisioned, deny. Technical Director may manage executive role/permission provisioning but receives no application action grant by virtue of that office.

## Parish scope

The authoritative scope is the persisted resource's `(org_unit_id, org_unit_type)`. For the first increment, assignment scope must equal the resource parish ID and type. There is no inherited access from a parent, sibling, member home parish, role, or client request. Missing, malformed, inactive, ambiguous, mismatched, or unsupported scope denies. The trusted server-side parish resolver remains the source for new submitted applications; client parish identifiers are never authorization evidence. Scope changes to an existing application require a future separately authorized, attributable transfer policy; no such behavior is designed as an ordinary update.

The existing typed adjacency hierarchy can accommodate future Deanery/Archdiocese units. Any ancestor/descendant authority, multi-parish grant, or hierarchy traversal requires a separately approved policy and explicit implementation. Do not infer that ADR-007's proposed `includes_descendants` behavior is approved.

## Permission grant lifecycle

`appointment verified → executive role assigned → permission grant explicitly provisioned → grant effective → expired or revoked`

Retain immutable grant/revocation history. Revocation is evaluated from current authoritative state for every operation; positive authorization decisions are not cached in long-lived JWT claims. Role departure, account deactivation, Auth disablement, grant expiry, or revocation causes denial. Do not delete historical assignments. Renewal is a new attributable grant or explicitly modeled renewal event. No self-grant is allowed; whether the Technical Director can grant application permissions to their own identity remains unresolved and is denied pending an explicit policy.

## Authorization flow

```mermaid
flowchart TD
  A[Request with Supabase session] --> B{Server verifies Auth identity}
  B -- no --> D[Deny]
  B -- yes --> C{Active application account linked?}
  C -- no --> D
  C -- yes --> E[Resolve current appointment and role assignment]
  E --> F[Resolve explicit action grant]
  F --> G[Load authoritative persisted resource scope]
  G --> H{Grant active, unrevoked, unexpired, exact scope?}
  H -- no or ambiguous --> D
  H -- yes --> I{Conflict and lifecycle restrictions pass?}
  I -- no --> D
  I -- yes --> J[Execute narrowly scoped operation]
  J --> K[Commit required business history and audit atomically]
```

Actor, action, and scope values supplied by a client are not trusted. Return a non-disclosing denial. Recheck current grant, resource scope, state and conflict restrictions in the same transaction as protected writes; serialize/lock when required to prevent a revocation or state change racing the action. Sensitive reads use minimized, purpose-specific projections.

## Supabase and PostgreSQL boundary

- Keep authorization records and applicant data in non-exposed/private schemas. Enable RLS on all protected tables and default to no direct `anon`/`authenticated` table grants. Grant only narrowly necessary function execution.
- Prefer caller-JWT operations where feasible so `auth.uid()` is available within PostgreSQL. An RPC must not accept a caller identity as authority.
- RLS is defense in depth, not the complete authorization model. Server-side checks must evaluate identity, explicit permission, scope, current grant status, and operation rules.
- Any narrowly scoped `SECURITY DEFINER` helper requires an empty/fixed search path, fully qualified references, no dynamic SQL, constrained non-login owner, minimal object privileges, no schema `CREATE`, safe RLS interaction, and `PUBLIC` execution revoked. Do not use a privileged owner as an authorization shortcut.
- A server-only service-role client bypasses RLS. Before any exceptional privileged operation, verify the user identity and explicitly authorize action and scope; constrain the operation and audit it. Never expose the credential to a browser or use it as proof of user authority. Existing service-role submission remains its separate applicant flow.
- Index by exact scope and assignment/grant lookup keys; inspect query plans and policy recursion when implementation arrives. Managed Supabase role attributes, PostgREST exposure, and hosted effective grants remain unverified until a separately authorized hosted verification stage.

## History, audit and privacy

Keep appointment history, executive role assignment history, permission grant/revocation history, business review history, and security audit as distinct records and access domains. Successful business change and its required audit record commit atomically when they share the database transaction. A denial record that must survive rollback needs a separate durable mechanism; do not claim a rolled-back insert persisted. Audit-reader identity and scope remain explicit and unresolved.

Do not expose date of birth to parish authorities (per existing approved requirement). Minimize queue metadata separately from detail projections. Consent status and raw safeguarding evidence require separate access decisions; unresolved safeguarding access stays denied. PRO communication access is limited to minimum necessary contact projection and is not queue or decision authority. Technical Director, President, Parish Priest, and `PLATFORM_ADMIN` receive no broad data access from office/title alone.

## Implementation gates

Before implementing review access: resolve the remaining action-to-role and data projection policy; verify the Technical Director identity/bootstrap; establish appointment evidence source; define authorization record lifecycle and deactivation; confirm who may resolve conflicts and safeguarding cases; decide audit readers and denial logging; and specify transactional/revocation race handling. Stage 3.3 is design only and does not authorize Stage 3.4 implementation.

## Stage 3.4A policy refinement

The Project Owner subsequently approved the position mappings for review queue, ordinary detail, independent approve/reject, consent evidence, safeguarding, audit, executive provisioning and temporary PLATFORM_ADMIN contingency in `docs/planning/SPRINT_3_STAGE_3_4A_OWNER_APPROVED_AUTHORIZATION_POLICY.md`. This resolves those policy questions but does not implement the evaluator, grants, RLS or technical bootstrap. Exact-parish scope remains the initial rule. The generated parish UUID and executive account links are not established by repository documentation. ADR-007 remains unapproved for descendant inheritance and broader organizational-scope behavior.
