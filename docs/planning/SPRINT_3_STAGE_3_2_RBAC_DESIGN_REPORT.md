# Sprint 3 Stage 3.2 — RBAC & Membership Review Authority Design Report

**Date:** 25 November 2026  
**Stage:** Requirements and authorization design only  
**Repository:** `development` at `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`, with pre-existing uncommitted Stage 3.1A documentation preserved  
**Disposition:** Design candidate prepared; explicit approval pending. No RBAC or membership-review implementation performed.

**Historical status:** This report records the Stage 3.2 candidate before the owner-provided Stage 3.2A authority clarification. Its Parish Priest grantor position is superseded where it conflicts with the current clarification documented at the end of this report and in the Stage 3.2A closure report.

**Stage 3.2B update:** The Project Owner has now confirmed Technical Admin and Technical Director are the same position, the Project Owner is the Technical Director, and the Technical Director has apex executive role assignment and permission provisioning/revocation authority. Technical Director is the canonical title. The detailed candidate permission mapping remains unapproved except where existing approved requirements settle it. See [the Stage 3.2B governance decision closure report](SPRINT_3_STAGE_3_2B_GOVERNANCE_DECISION_CLOSURE_REPORT.md).

## 1. Scope and findings

Sprint 3 is Membership Application Review. Stage 3.2 defines an authority/permission candidate that must be reviewed before Stage 3.3 Parish Scope & Authorization Architecture. It does not implement roles, permissions, grants, migrations, RLS, routes, or review UI.

Current implementation evidence remains as recorded in the [Stage 3.1 baseline assessment](SPRINT_3_STAGE_3_1_BASELINE_ASSESSMENT.md): the repository has platform-admin self-status lookup and applicant submission/status paths, but no reviewer assignment model, membership-review permission resolver, staff queue/detail route, review decision operation, or review history writer. `authorization_private` in `20261014090000_platform_admin_bootstrap.sql` is a platform-admin mechanism only. `service_role` bypasses RLS and is not membership authorization.

### Correction to earlier reports

The controlling owner-approved S3D-03 text says **the Parish Priest authorizes access grants and revocations**. The Stage 3.1 and Stage 3.1A reports described this authority as only proposed; that characterization was inaccurate. The Stage 3.1A record now has an append-only clarification, and this report/architecture use S3D-03 as the policy source. The identity of the current Parish Priest authority holder, appointment proof, Auth identity binding, initial grant/bootstrap path, succession/fallback, and actual grants are not verified or implemented.

## 2. Organizational roles and authority sources

The FRS v1.0 role list/matrix names President, Secretary, PRO, Financial Secretary, Provost, Welfare, Director of Socials, Faith Formator, Chaplain/Treasurer, and Member. The Project Charter identifies Parish Priest/Youth Chaplain and CYON Leadership as project sponsor/organizational authority. These project documents establish the organizational vocabulary and broad functional roles; their general module matrix is not a membership-review permission catalog or proof of current appointments.

The more specific owner-approved membership directions are in S3D-03/04/04A and MLD-11:

- President: full applicant-information access within authorized parish scope; oversight and final authority for escalated/disputed cases. Ordinary action authority still requires explicit action permission under MLD-11.
- Secretary: full applicant-information access within authorized parish scope; routine review and administration. Approval/rejection must be represented by explicit action permissions; exact assignment is part of the candidate design.
- PRO: contact-only communication access; no full application or sacramental/sensitive data, review, approval, rejection, outcome modification, or grant authority.
- Parish Priest: authorizes grants and revocations. This does not imply application-detail, review, or audit access.
- Technical administrator: may implement/maintain permissions but receives no applicant data automatically and cannot self-grant.
- Other executive positions and `PLATFORM_ADMIN`: no implied membership-review authority.

No canonical current officer roster or applicant-review assignment exists in the inspected schema. A title is not a permission, an Auth account is not an office appointment, and an active member/account status does not itself authorize review.

## 3. Proposed authority model

The candidate is **individual, explicit, action-specific and parish-scoped permission grants**, not title-inherited authority:

1. Authenticate each request with the current server-verified Auth identity (`getUser()`); do not accept actor IDs or roles from the browser.
2. Resolve the individual's current appointment/eligibility evidence from a source accepted by CYON. That source is not present in the repository and must be designed/verified.
3. Load the active, non-expired, non-revoked permission grant for that exact Auth principal and exact parish.
4. Check the requested action, persisted application scope, current application state, consent/match prerequisites, and data projection on every protected request.
5. Execute only the authorized operation. Database/RLS and transaction details are Stage 3.3; privileged server credentials do not replace step 4.

An office may inform eligibility for a grant, but does not automatically assign permissions. A grant does not create/activate an account or member, change membership status, or establish an officer appointment.

## 4. Permission catalog and matrix candidate

All permission names below are **proposals**, not approved identifiers or deployed privileges. The definitions and full matrix are in [MEMBERSHIP_REVIEW_RBAC_ARCHITECTURE.md](../architecture/MEMBERSHIP_REVIEW_RBAC_ARCHITECTURE.md).

Candidate actions separate queue/detail read, routine review, approve, reject, escalate, escalation resolution, match resolution, business-history read, minimized oversight summary, PRO communication projection, guidance-consent review, grant, revoke, grant-list read, and security-audit read. This separation prevents application access from automatically authorizing decisions, matching, or audit access. There is no broad admin or export permission.

| Authority / role                           | Queue and detail                                                                                                                      | Routine review                                                         | Approve / reject                                                                                                              | Escalate / resolve                                                                     | Oversight / history                                                                                                    | Grant / revoke                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Secretary                                  | Approved applicant-information boundary within explicit parish grant; minimal queue permission mapping is proposed; DOB always denied | Approved routine-review direction; explicit action permission required | Candidate separate `approve`/`reject` permissions; exact assignment requires confirmation                                     | Candidate `escalate`; no match resolution absent separate grant                        | History access is separate and scoped; no automatic security-audit read                                                | Denied                                                                                  |
| President                                  | Approved applicant-information boundary within explicit parish grant; DOB always denied                                               | Denied by default; ordinary action only when explicitly assigned       | Final authority on escalated/disputed cases is approved; candidate action-specific permissions; routine authority not implied | Candidate explicit escalation-resolution permission; match resolution remains separate | Approved oversight direction; candidate minimized summary/history permissions; oversight alone is not universal access | Denied                                                                                  |
| PRO                                        | Denied for queue/full detail; approved contact-only projection for communication                                                      | Denied                                                                 | Denied                                                                                                                        | Denied                                                                                 | Denied                                                                                                                 | Denied by S3D-03                                                                        |
| Parish Priest                              | Denied by title alone                                                                                                                 | Denied absent separate grant                                           | Denied absent separate grant                                                                                                  | Denied absent separate grant                                                           | Authority metadata only if needed; no applicant/audit access implied                                                   | Approved grant/revocation authorizer; distinct action permissions proposed              |
| Technical administrator / `PLATFORM_ADMIN` | Denied                                                                                                                                | Denied                                                                 | Denied                                                                                                                        | Denied                                                                                 | Denied                                                                                                                 | Cannot self-grant; cannot substitute platform authority for Parish Priest authorization |
| Other executive positions                  | Denied by default                                                                                                                     | Denied by default                                                      | Denied by default                                                                                                             | Denied by default                                                                      | Denied by default                                                                                                      | Denied by default                                                                       |
| Separately designated security auditor     | No application access                                                                                                                 | Denied                                                                 | Denied                                                                                                                        | Denied                                                                                 | Business history denied absent its own permission                                                                      | Security-audit read unresolved until a person and scope are designated                  |

“Approved” in this table identifies a policy boundary, not a runtime assignment. The matrix needs explicit design approval before Stage 3.3.

## 5. Parish scope

The initial deployment is one parish. Candidate grants name one exact parish organizational unit; each target application must match that persisted unit exactly. Missing, ambiguous, non-parish, stale, or mismatched scope denies access. Do not use applicant-entered parish history, client-supplied IDs, role titles, or platform administration to establish scope.

No ancestor/descendant or cross-parish access is proposed. ADR-007's broader hierarchy and `includes_descendants` remain unapproved. The exact physical authorization/RLS implementation is deferred to Stage 3.3.

## 6. Grant and revocation lifecycle

S3D-03 approves the Parish Priest as the grant/revocation authorizer. The design candidate proposes separate `grant` and `revoke` operations, addressed to one verified Auth principal, an explicit permission allowlist, a parish scope, effective start/expiry, actor, time, concise rationale/evidence reference, and operation ID. Store no applicant payload in grant records. Grant and revoke history should be append-only.

Recommend required expiry and renewal rather than indefinite grants, but no numeric term is chosen. Maximum duration, renewal, delegation, grant ceiling, self-grant handling, emergency revocation, acting authority, succession, and the current authorizer identity/bootstrap remain open. The approved self-grant prohibition for technical administrators remains binding; this candidate recommends no person self-grant, subject to explicit decision for bootstrap edge cases. Do not issue grants until the holder and controlled path are verified.

Revocation must deny subsequent protected requests. Authorization must re-read current grant state rather than rely on JWT role claims or cached UI state. Concurrent revocation and operation ordering, durable events, and database enforcement require Stage 3.3 design.

## 7. Privacy, oversight, and audit

- Queue metadata should be minimal and contain no DOB, raw consent evidence, sacramental details, full contact data, or application payload by default. Exact fields remain a design approval item.
- Secretary/President full applicant-information access is bounded by their explicit parish grant and S3D-04A: **DOB is never visible to any parish authority**.
- PRO receives only a minimum contact projection for communication, never a review queue or full application.
- Guidance consent is a separate application requirement. The candidate exposes only status/minimum verification metadata to an authorized reviewer. Missing/invalid consent blocks approval. Provider authority, verification process, evidence format, and additional safeguarding material remain unresolved; do not expose raw evidence by default.
- President oversight does not imply unrestricted sensitive-field, security-audit, export, or cross-parish access. Business history and security audit are separate; no security-audit reader is identified.
- Successful decisions and required business/security audit writes should commit atomically within the same database transaction. Denied-event logging needs a durable mechanism outside a rolled-back transaction. Audit values must exclude applicant PII.
- No raw Storage object access, photo lifecycle, bulk export, cleanup, or deletion permission is in this design.

## 8. Future authorization test strategy

Expected-deny cases include unauthenticated/unverified identity; no/unknown/expired/revoked grant; wrong parish or missing scope; title-only or `PLATFORM_ADMIN` access; technical-admin self-grant; PRO detail/decision access; President routine decision without explicit action grant; Secretary match resolution without separate permission; applicant cross-owner access; stale session after revocation; unappointed/changed officer; and audit read without designation. Positive tests must verify only permitted role-shaped projections, DOB exclusion, consent gate, current-scope filtering, and authorized Parish Priest grant/revoke metadata.

Integration/security cases must cover concurrent grant/revoke and application operations, rollback if required audit writes fail, durable denied-event behavior, scope/state rechecks inside the protected transaction, and no identity/account side effects. These are proposed expected outcomes; no Stage 3.2 application tests were run.

## 9. Open decisions before implementation

1. Confirm exact permission identifiers and role-to-action allocation, especially Secretary approve/reject and President ordinary actions. Preserve explicit action permission requirements.
2. Verify the currently appointed Parish Priest's Auth identity and the controlled one-time grant authority/bootstrap path; define successor/acting authority and unavailable-authority behavior.
3. Approve grant expiry duration, renewal, grant ceiling, delegation, self-grant/bootstrap, and emergency revocation rules.
4. Confirm appointment eligibility source, officer-change detection, and who performs/attests revocation.
5. Approve queue/detail/oversight/history projections and the separately designated security-audit reader.
6. Define conflict-of-interest handling and a fallback for conflicts involving the President or Parish Priest.
7. Resolve match evidence/authority and guidance-consent provider/process before those decisions can be completed; unknown/insufficient conditions remain fail-closed.
8. Stage 3.3 must turn the logical scope and request flow into a physical schema/RLS/function/server design, including concurrency and immediate revocation behavior.

## 10. Stage 3.2 decision

The design candidate is coherent enough for stakeholder review and gives no role implicit review access. The Parish Priest grant authority is supported by S3D-03; the current holder and grant mechanism are not. The permission identifiers and detailed action matrix remain proposed. No critical security weakness is hidden or resolved by assumption, but explicit design approval and the listed authority-lifecycle decisions are required before Stage 3.3 proceeds.

No ADR was created: this is a proposed, unapproved architecture candidate, and the existing ADR-007 covers organization hierarchy rather than membership-review permissions. Record a formal ADR only if the stakeholder-approved Stage 3.3 architecture selects a consequential technical alternative.


## Stage 3.2A disposition — candidate superseded in part

The project-owner-provided Stage 3.2A clarification supersedes the Parish Priest grant/revocation assignment described above. The Technical Admin / Technical Director is the apex executive role-assignment and authority-provisioning authority, including revocation. The Parish Priest has no automatic permission to grant/revoke other executives' permissions and receives only explicit application permissions. This clarification gives the Technical Director no application-data or membership-review access by title. The historical candidate text above is retained to show the design conflict; it is not current authority. See [Stage 3.2A decision closure](SPRINT_3_STAGE_3_2A_DECISION_CLOSURE_REPORT.md) and [the reconciled architecture](../architecture/MEMBERSHIP_REVIEW_RBAC_ARCHITECTURE.md).
