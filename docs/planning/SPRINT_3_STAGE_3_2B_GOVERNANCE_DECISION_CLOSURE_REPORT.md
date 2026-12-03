# Sprint 3 Stage 3.2B — Owner-Approved Governance Baseline & Formal Decision Closure

**Stage type:** Governance decision closure; documentation only  
**Decision source:** Explicit Project Owner / Technical Director confirmation in the CYON Connect project governance process  
**Repository baseline:** `development` at `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`  
**Disposition:** The governance decisions listed below are closed. Detailed permission mapping and technical identity/bootstrap requirements remain open. Stage 3.3 has not begun.

## 1. Objective and scope

This stage incorporates the Project Owner's explicit confirmation into the existing RBAC architecture and governance records. It reconciles Stage 3.2A's conditional status, updates the decision register, roadmap and traceability, and records implementation constraints. Work was limited to documentation. No database, migration, RLS, authorization middleware, service, API/RPC, frontend, application code, test, hosted Supabase resource, or account was changed or provisioned.

The approval source is recorded exactly as **“Explicit Project Owner / Technical Director confirmation in the CYON Connect project governance process.”** No meeting date, signed resolution, external appointment document, or approval reference is asserted. The current date is not represented as a meeting or resolution date.

## 2. Approved executive hierarchy

```text
TECHNICAL DIRECTOR
(legacy/technical designation: TECHNICAL ADMIN)
  └─ apex CYON Connect executive role assignment,
     permission provisioning and revocation
       ├─ Parish Priest
       ├─ President
       ├─ Secretary
       ├─ PRO
       ├─ Financial Secretary
       ├─ Provost
       ├─ Welfare
       ├─ Socials
       ├─ Faith Formator
       └─ other approved executives
```

**CLOSED — PROJECT OWNER APPROVED:** Technical Admin and Technical Director are the same position in this governance model. **Technical Director** is the canonical organizational title. Technical Admin is a legacy/technical designation for that same position, not a separate superior executive role. The Project Owner confirms that they are the Technical Director of CYON Connect.

The Technical Director assigns roles to all approved executives, including the Parish Priest and President; authorizes and provisions required executive permissions; revokes roles and permissions; oversees the provisioning structure; and ensures traceable changes with explicit parish scope where applicable. The Parish Priest and President do not sit above the Technical Director for role assignment or permission provisioning. Earlier S3D-03 Parish Priest grantor wording and the Stage 3.2/3.2A candidate are superseded where they conflict. Historical source text is retained and cross-referenced; it is not the current authority model.

## 3. Governance authority versus application authorization

```text
ORGANIZATIONAL APPOINTMENT
        ↓
CYON CONNECT EXECUTIVE ROLE ASSIGNMENT
        ↓
EXPLICIT PERMISSION POLICY / PROVISIONING
        ↓
PARISH-SCOPED GRANT
        ↓
AUTHENTICATED IDENTITY + SERVER-SIDE ACTION/SCOPE CHECK
        ↓
APPLICATION ACCESS
```

Appointment, role, permission, scope, authenticated identity, and application access are separate. Assigning an executive role does not automatically grant every action. The Technical Director's provisioning authority does not grant applicant data, review queue/detail access, approval/rejection, safeguarding data, business review history, security audit, or platform infrastructure access. No universal superuser permission is approved. `PLATFORM_ADMIN` is a separate platform role and does not establish organizational appointment, Technical Director status, or membership-review permission. The Technical Director does not automatically receive platform infrastructure privileges.

## 4. Reconciled role-permission matrix

These are governance boundaries, not live grants. “Explicit grant required” means the actor must have a verified identity, approved role/appointment, named action permission, exact parish scope where applicable, current authorization state, and a server-side check. Where exact role-action mapping is unresolved, it remains denied until a separate policy is approved.

| Role                      | Role assignment                                                                       | Review queue                    | Application detail              | Routine review                                           | Approve                             | Reject                              | Match resolution                    | Escalation                                                                     | Communication                                                                 | Audit                            |
| ------------------------- | ------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------- | -------------------------------------------------------- | ----------------------------------- | ----------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | -------------------------------- |
| Technical Director        | ALLOW — assigns approved executive roles and provisions/revokes executive permissions | DENY unless separately granted  | DENY unless separately granted  | DENY unless separately granted                           | DENY unless separately granted      | DENY unless separately granted      | DENY unless separately granted      | DENY unless separately granted                                                 | DENY unless separately granted                                                | DENY unless separately granted   |
| Parish Priest             | DENY — role assigned by Technical Director                                            | Explicit grant required         | Explicit grant required         | Explicit grant required                                  | Explicit grant required             | Explicit grant required             | Explicit grant required             | Explicit grant required                                                        | Explicit grant required                                                       | Explicit grant required          |
| President                 | DENY — role assigned by Technical Director                                            | Explicit grant required         | Explicit grant required         | Explicit grant required                                  | Explicit grant required             | Explicit grant required             | Explicit grant required             | Existing final authority for escalated/disputed cases; explicit grant required | Explicit grant required                                                       | Explicit grant required          |
| Secretary                 | DENY — role assigned by Technical Director                                            | Explicit mapping/grant required | Explicit mapping/grant required | Approved routine-review direction; scoped grant required | REQUIRES EXPLICIT PERMISSION POLICY | REQUIRES EXPLICIT PERMISSION POLICY | REQUIRES EXPLICIT PERMISSION POLICY | REQUIRES EXPLICIT PERMISSION POLICY                                            | Evaluate; explicit mapping required                                           | Explicit grant required          |
| PRO                       | DENY                                                                                  | DENY by default                 | DENY by default                 | DENY                                                     | DENY                                | DENY                                | DENY                                | DENY                                                                           | Communication-only, minimum necessary data; projection/assignment policy open | DENY absent explicit designation |
| Financial Secretary       | DENY                                                                                  | DENY by default                 | DENY by default                 | DENY                                                     | DENY                                | DENY                                | DENY                                | DENY                                                                           | DENY by default                                                               | DENY                             |
| Provost                   | DENY                                                                                  | DENY by default                 | DENY by default                 | DENY                                                     | DENY                                | DENY                                | DENY                                | DENY                                                                           | DENY by default                                                               | DENY                             |
| Welfare                   | DENY                                                                                  | DENY by default                 | DENY by default                 | DENY                                                     | DENY                                | DENY                                | DENY                                | DENY                                                                           | DENY by default                                                               | DENY                             |
| Socials                   | DENY                                                                                  | DENY by default                 | DENY by default                 | DENY                                                     | DENY                                | DENY                                | DENY                                | DENY                                                                           | DENY by default                                                               | DENY                             |
| Faith Formator            | DENY                                                                                  | DENY by default                 | DENY by default                 | DENY                                                     | DENY                                | DENY                                | DENY                                | DENY                                                                           | DENY by default                                                               | DENY                             |
| Other approved executives | DENY                                                                                  | DENY by default                 | DENY by default                 | DENY                                                     | DENY                                | DENY                                | DENY                                | DENY                                                                           | DENY by default                                                               | DENY                             |
| `PLATFORM_ADMIN`          | DENY as organizational role                                                           | DENY                            | DENY                            | DENY                                                     | DENY                                | DENY                                | DENY                                | DENY                                                                           | DENY                                                                          | DENY                             |

This matrix preserves the approved Secretary routine-review direction and President final authority for escalated/disputed cases. It does not claim that the Project Owner's confirmation approved every action-to-role mapping. Queue/detail projection, Secretary approve/reject grant semantics, match resolution, Parish Priest action mapping, President action-specific permissions, and audit readers require explicit policy where existing requirements do not settle them. DOB remains excluded from parish-authority views. Raw guidance-consent/safeguarding evidence is not implicitly accessible to any role.

## 5. Initial appointment, identity linkage and bootstrap

**Governance fact closed:** the Project Owner states that they are the Technical Director; the initial appointment is established in this governance process by the Project Owner's explicit confirmation.

**Technical implementation remains open/blocking:** the corresponding Supabase Auth identity has not been identified, verified, or linked in this stage. No email, Auth UUID, account ID, credential, or grant is supplied or inferred. Before technical provisioning, the architecture must define a controlled process that links a verified identity to the approved Technical Director position and records the first authority grant. Normal users cannot self-assign; client metadata cannot confer authority; `PLATFORM_ADMIN` is not a substitute. Bootstrap must be attributable and must not depend on the unverified authority of the account being created. Existing initial identity provisioning creates account/member rows, and the separate platform-admin bootstrap has its own environment and HMAC boundaries; neither is evidence of Technical Director appointment or a suitable CYON role grant. No bootstrap was executed.

For other executives, retain an appropriate reference to the underlying organizational appointment. The official parish appointment evidence source and verification procedure are not established in repository records and remain an implementation/governance input; an arbitrary application administrator action is not proof of appointment.

## 6. Succession and emergency replacement

**CLOSED — PROJECT OWNER APPROVED principle:** a replacement must arise from a legitimate organizational appointment and a controlled authority transfer. Neither the Parish Priest nor President automatically inherits Technical Director authority; no other automatic successor is established. A transfer must revoke the previous authority, verify the successor, record appointment/approval evidence, assign the new role, provision authority and retain history. Conflicting simultaneous apex assignments are prohibited unless an explicitly approved transitional process exists.

**OPEN — GOVERNANCE / OPERATIONAL PROCEDURE:** who supplies and verifies appointment evidence; who performs account recovery; exact absence/incapacity/resignation/removal/compromise procedure; transition timing; emergency operation and approving authority. No successor, person or date is invented.

## 7. Conflict of interest and escalation

**CLOSED — baseline safeguards:** a reviewer must not decide their own application. A reviewer with a conflict must recuse and may not use their normal permission on the affected case. An independent authorized decision-maker or escalation path is required. Technical Director provisioning authority does not make the Technical Director a universal membership conflict resolver.

Existing policy direction remains: Secretary handles routine review; President has final authority for escalated/disputed cases, subject to explicit action and parish-scoped authorization. Do not extend that to routine President decisions or every escalation category. Safeguarding concerns, potential identity matches, policy exceptions, technical incidents, conflicts, and permission administration are distinct routes.

**OPEN — GOVERNANCE DECISION REQUIRED:** exact independent fallback for a conflict involving the Technical Director or designated decision-maker; close-relative/significant-conflict criteria and recusal reporting; final routing owner for safeguarding concerns, unresolved identity ambiguity, policy exceptions, technical incidents, or cases with no independent reviewer. Until resolved, affected decisions remain pending and fail closed.

## 8. Privacy, audit and parish scope

- Keep applicant access, reviewer access, business review history, role/permission history and security audit as separate access domains.
- No executive title grants unrestricted personal or safeguarding data. Technical Director receives no applicant access by title; DOB remains excluded from parish-authority views.
- PRO access remains communication-only and minimum necessary; approved contact/status fields and task assignment conditions need explicit mapping.
- Guidance-consent information is separately protected. Missing/invalid required consent blocks approval; provider, verification process, evidence format and raw evidence access remain unresolved under safeguarding requirements.
- Business review history and security audit remain separate. No security-audit reader or retention policy is designated. Technical Director, Parish Priest, President and `PLATFORM_ADMIN` receive no automatic audit access.
- Initial scope is SS Joachim and Anne Catholic Church, Ijegun Parish. Exact parish scope must be validated against an approved appointment/organization source; missing or ambiguous scope denies. No cross-parish or ancestor/descendant permission is inferred; design must allow later approved expansion.
- RLS is defense in depth. Any server operation using a privileged credential must independently validate current actor, action, scope and state; service-role status is not proof of authorization.

The existing eligibility policy is unchanged: under 16 is ineligible; ages 16–17 may apply subject to required guidance consent; ages 18 and above have no maximum-age limit; exact birthday comparison applies; and missing or invalid required consent blocks approval. The consent provider, verification method, evidence format and any additional safeguarding process remain unresolved. No application code, consent schema or age validation was changed.

## 9. Decision register

| Decision                                                       | Status                              | Current disposition                                                                                                                                                                                          |
| -------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Technical Admin = Technical Director; canonical title          | CLOSED — PROJECT OWNER APPROVED     | Same position in this governance model; Technical Director is canonical.                                                                                                                                     |
| Project Owner is Technical Director                            | CLOSED — PROJECT OWNER APPROVED     | Owner-confirmed governance fact; Auth identity linkage unverified.                                                                                                                                           |
| Apex executive role assignment authority                       | CLOSED — PROJECT OWNER APPROVED     | Technical Director assigns roles to all approved executives, including Parish Priest and President.                                                                                                          |
| Permission provisioning/revocation                             | CLOSED — PROJECT OWNER APPROVED     | Technical Director provisions/revokes executive permissions and roles with traceability and scope. Individual application permissions remain separate.                                                       |
| No automatic application/platform access                       | CLOSED — PROJECT OWNER APPROVED     | No applicant/PII/review/safeguarding/history/audit/infrastructure access by Technical Director title; `PLATFORM_ADMIN` is separate.                                                                          |
| Parish Priest as grantor under prior S3D-03 wording            | CLOSED — SUPERSEDED                 | Historical wording retained; Technical Director is current provisioning authority.                                                                                                                           |
| Role assignment vs permission vs access                        | CLOSED — PROJECT OWNER APPROVED     | Distinct concepts; role does not automatically grant every permission.                                                                                                                                       |
| Auth account verification and technical bootstrap              | OPEN — IMPLEMENTATION BLOCKER       | No email/UUID or linked account; safely design and verify before provisioning.                                                                                                                               |
| Appointment source for other executive roles                   | OPEN — GOVERNANCE / IMPLEMENTATION  | Need reliable evidence and verification procedure.                                                                                                                                                           |
| Succession principle                                           | CLOSED — PROJECT OWNER APPROVED     | Legitimate appointment and controlled transfer; no automatic Priest/President successor.                                                                                                                     |
| Operational succession/emergency procedure                     | OPEN — GOVERNANCE DECISION REQUIRED | Responsible actors and detailed steps not specified.                                                                                                                                                         |
| Action-to-role permission mapping                              | PARTIALLY CLOSED / OPEN             | Preserve approved Secretary routine-review and President escalated/disputed authority; uncovered action grants remain open.                                                                                  |
| Technical Director self-provisioning an application permission | OPEN — GOVERNANCE DECISION REQUIRED | Provisioning authority does not itself grant application access; whether the Technical Director may provision an application permission to their own identity is not approved. Deny pending explicit policy. |
| Conflict baseline                                              | PARTIALLY CLOSED / OPEN             | No self-review; conflicted reviewer recuses and independent authorized route is required. Exact criteria/fallback remain open.                                                                               |
| Escalation routing                                             | PARTIALLY CLOSED / OPEN             | Secretary/President boundaries preserved; no universal resolver; special-case routes remain open.                                                                                                            |
| PRO projection, audit reader/retention, safeguarding access    | OPEN — GOVERNANCE DECISION REQUIRED | Keep denied/minimized pending explicit policy.                                                                                                                                                               |
| Parish scope representation/appointment source                 | OPEN — IMPLEMENTATION / GOVERNANCE  | Exact scope validation source and implementation remain to be designed.                                                                                                                                      |

No requirement identifiers are added. Existing references include S3D-03/04/04A, MLD-11, FR-MEM-004, FR-MEMA-001–004, FR-SEC-002/008/010, and FR-AUD-001–004.

## 10. Roadmap and Stage 3.3 entry

Sprint 3 remains Membership Application Review. Stages 3.1, 3.1A, 3.2, and 3.2A are prior stages. Stage 3.2B is complete as a documentation-only governance closure. Stage 3.3, Parish Scope & Authorization Architecture, is the next planned stage. It has **not** begun and requires explicit Project Owner approval.

Stage 3.3 must use this approved hierarchy and keep unresolved action policies denied. It should design exact parish scope, identity binding, current permission checks, role/permission history, safe bootstrap, revocation, and audit boundaries. Before protected operations can be enabled, the Technical Director Auth identity must be verified/linked, appointment source must be defined, and each operation must have approved action permissions. This report does not authorize deployment or actual role provisioning.

## 11. ADR evaluation

No ADR was created. The Project Owner has resolved governance policy, which is recorded in the existing owner-approved requirements and decision register. Stage 3.3 has not selected a technical schema, middleware/RLS division, or provisioning mechanism; creating an ADR now would prematurely decide implementation details. ADR-007 remains a proposed organizational hierarchy artifact and does not supersede this explicit owner confirmation. `DATABASE_AUTHORIZATION.md` and the initial provisioning runbook describe `PLATFORM_ADMIN`/identity provisioning boundaries, not Technical Director appointment.

## 12. Original RBAC plan reconciliation

The untracked `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md` was inspected and left unchanged. Its parish-priest-as-grantor and Parish Priest bootstrap assumptions are superseded by the Project Owner-approved Technical Director authority baseline. Its claim that Sprint 2 already supplies membership reviewer assignments, immutable assignment history, scoped review RPCs and a full-read permission boundary conflicts with the inspected Stage 3.1 baseline/source evidence; the plan is not implementation evidence. Its useful default-deny, explicit scope, server-side authorization, audit and staged implementation concerns remain design inputs, subject to the current approved governance baseline. The roadmap and this report are authoritative for current scope/status.

## 13. KILL-CRITIC

- Closed the previously unresolved Technical Admin/Director equivalence and Project Owner position, while leaving Auth identity linkage distinct.
- Closed executive assignment, permission provisioning/revocation and authority separation without turning those powers into applicant access or a universal permission.
- Left self-provisioning of application permissions by the Technical Director explicitly undecided; provisioning authority does not itself grant access, and self-provisioning remains denied pending policy.
- Preserved the earlier Parish Priest grantor record as history and marked it superseded in current planning.
- Closed the no-automatic-successor principle while leaving operational succession steps open.
- Established no-self-review and recusal requirements without inventing a named fallback.
- Preserved Secretary routine-review and President escalated/disputed boundaries; uncovered action mappings remain explicit-policy items.
- Kept `PLATFORM_ADMIN`, Technical Director and application access separate.
- Kept sensitive data, audit, parish scope, safeguarding and service-role boundaries fail-closed.
- No implementation, hosted operation, test result, or independent review is claimed.

No critical contradiction remains in the owner-approved governance baseline. Open policy and implementation details are explicitly bounded and do not invalidate the closed hierarchy.

## 14. Files created or modified

Created:

- `docs/planning/SPRINT_3_STAGE_3_2B_GOVERNANCE_DECISION_CLOSURE_REPORT.md` — this formal closure.

Modified:

- `docs/architecture/MEMBERSHIP_REVIEW_RBAC_ARCHITECTURE.md` — current approved hierarchy and closure status; action-level permissions remain distinct.
- `docs/planning/STAGE_3_OWNER_APPROVED_REQUIREMENTS.md` — owner-approved Stage 3.2B addendum; Stage 3.2A uncertainty retained as history.
- `docs/planning/OPEN_DECISIONS.md` — prior register labeled historical; decisions closed and remaining items classified.
- `docs/planning/SPRINT_ROADMAP.md` — Stage 3.2B recorded complete; Stage 3.3 next, not started, awaiting explicit approval.
- `docs/planning/REQUIREMENTS_TRACEABILITY.md` — governance closure mapped to existing requirement identifiers.
- `docs/planning/SPRINT_3_STAGE_3_2A_DECISION_CLOSURE_REPORT.md` — append-only superseding status note.
- `docs/planning/SPRINT_3_STAGE_3_2_RBAC_DESIGN_REPORT.md` — append-only notice that the conflicting grantor proposal is historical/superseded.

Preserved without modification: original untracked `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md`, Stage 3.1 baseline report, source, tests, migrations, and historical decision text. No ADR was created.

## 15. Verification

- Branch and HEAD inspected before edits: `development`, `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`.
- New report path confirmed absent before creation.
- Inspected current architecture, Stage 3.2/3.2A reports, decision register, owner requirements, roadmap, traceability, ADR list, identity provisioning runbook, platform authorization documentation, and original RBAC proposal.
- `git diff --check` passed.
- Prettier check passed for the new Stage 3.2B report. The broader check reports formatting warnings in six existing/legacy documents; they were not globally reformatted to avoid broad document churn. The Stage 3.2B edits in those files remain reviewable.
- No source, test, migration, API, UI, hosted resource, or account was modified/provisioned.
- Application tests and quality gates were not run because this is documentation-only work.
- No Git staging, commit, push, or deployment occurred.

## 16. Stage conclusion

Stage 3.2B closes the Project Owner-approved governance hierarchy and role/permission provisioning authority. The Technical Director is the Project Owner's confirmed position, with Technical Admin as a legacy/technical designation. Technical identity linkage, bootstrap, operational succession, appointment evidence sources, uncovered action mappings, audit readers, safeguarding access, and special-case escalation remain visible as implementation or governance work. Stage 3.3 has not begun; wait for explicit Project Owner approval.
