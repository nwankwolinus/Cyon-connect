# Sprint 3 Stage 3.2A — RBAC Decision Closure & Authority Validation

**Date:** 25 November 2026  
**Stage type:** Governance and authorization design reconciliation; no implementation  
**Baseline:** `development` at `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`  
**Disposition:** Owner-provided hierarchy recorded; several policy, identity, bootstrap and permission decisions remain open. Stage 3.3 is not authorized by this report.

## 1. Objective and scope

Reconcile Stage 3.2's RBAC candidate with the project-owner clarification that the Technical Admin / Technical Director provisions executive roles and authorities. This review inspected the Stage 3.1 baseline and 3.1A closure, Stage 3.2 architecture/report, owner-approved requirements, lifecycle decisions, open-decision register, roadmap, traceability, existing RBAC proposal, relevant platform-admin migration and current authorization module. It did not implement RBAC or review functionality.

No source code, migration, test, RLS, API, UI, authentication, hosted resource, or original RBAC proposal was changed. No ADR was created: the governance hierarchy is a project-owner policy clarification, while a technical ADR should wait until implementation architecture alternatives are selected. Existing ADR-007 addresses proposed organizational hierarchy and does not establish this permission model.

## 2. Repository and evidence status

The branch is `development`; HEAD is `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`, matching the reported baseline. The working tree contained prior Stage 3.1A and Stage 3.2 documentation changes, the untracked user-owned `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md`, and the prior reports. These were preserved. The new report path was confirmed absent before creation.

The Stage 3.1 assessment and repository source establish applicant submission/status capabilities but no membership reviewer assignments, review permission resolver, staff review queue/detail route, decision operation, or review-history writer. The platform authorization migration/module is limited to platform-admin status and is not evidence of executive role provisioning or membership-review authorization. The original RBAC proposal asserts Sprint 2 reviewer objects/RPCs, but those claims conflict with inspected repository evidence; the proposal remains untouched and is not treated as implementation evidence.

### Evidence classification

- **Project-owner clarification:** Technical Admin / Technical Director is apex authority for executive role assignment and permission/authority provisioning, including revocation. This is supplied direction, not independently authenticated authority evidence.
- **Approved policy in existing records:** Secretary routine review and approval/rejection direction; President oversight/final authority for escalated or disputed cases; explicit parish scope and default deny; no authority inferred for other executives or `PLATFORM_ADMIN`; PRO's restricted communication role; DOB exclusion from parish-authority views.
- **Proposed design:** Action-specific permission names, minimal projections, grants tied to a verified identity and exact parish, request-time authorization, revocation-aware checks, and separation of business history from security audit.
- **Unresolved:** Technical Admin/Director equivalence, appointment and identity source, initial bootstrap, succession, detailed role-to-action mapping, grant lifecycle, conflict policy, PRO projection, audit readers and some escalation routes.
- **Implementation blocker:** No protected staff operation or grant may be enabled until the provisioning authority can be safely identified/bootstrap-bound and the role-to-action matrix and parish scope are approved and enforced.

## 3. Authority hierarchy and governance boundary

The owner-provided hierarchy is:

```text
Technical Admin / Technical Director
  └─ executive role assignment and authority provisioning
     ├─ Parish Priest
     ├─ President
     ├─ Secretary
     ├─ PRO
     └─ other approved executives
```

The Technical Director assigns executive roles, approves/provisions authorities under the approved governance model, revokes roles and authorities, and must leave traceable records. The Parish Priest and President do not sit above the Technical Director for executive assignment/provisioning. This is not membership decision authority and does not give the Technical Director applicant information, safeguarding information, review/approval/rejection, matching, history, audit, or platform infrastructure access.

The role terms are not yet proven equivalent. The repository uses “Technical Administrator” in prior requirements and the new clarification uses “Technical Admin / Technical Director.” It remains open whether these mean one position, an organizational office plus technical account designation, or separate positions. `PLATFORM_ADMIN` is a separate platform mechanism; neither its assignment nor a deployment identity proves appointment as Technical Director. Authentication proves an account identity, not organizational appointment or application permission.

## 4. Reconciled role and permission matrix

Matrix terms: **ALLOW** means a policy direction is recorded, not that a live grant exists. **CONDITIONAL** means access requires verified identity/appointment, an explicit action grant, exact parish scope, current state and server-side enforcement. **DENY** is the default boundary. **UNRESOLVED** requires a policy decision; fail closed meanwhile.

| Role                                                                             | Role assignment / authority provisioning                         | Queue                              | Details                            | Routine review                                             | Approve                                                                   | Reject                                                                    | Match resolution | Escalation                                                           | Communication                                                                     | Security audit                          |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------- | ---------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------- |
| Technical Admin / Technical Director                                             | ALLOW as owner-provided hierarchy; identity/bootstrap unresolved | DENY by title                      | DENY by title                      | DENY by title                                              | DENY by title                                                             | DENY by title                                                             | DENY by title    | DENY by title                                                        | DENY by title                                                                     | DENY by title                           |
| Parish Priest                                                                    | DENY; role is assigned through Technical Director                | CONDITIONAL, explicit scoped grant | CONDITIONAL, explicit scoped grant | CONDITIONAL, explicit scoped grant                         | UNRESOLVED                                                                | UNRESOLVED                                                                | UNRESOLVED       | CONDITIONAL only if specifically granted; authority route unresolved | CONDITIONAL, minimum projection                                                   | UNRESOLVED; separate audit designation  |
| President                                                                        | DENY by title                                                    | CONDITIONAL, explicit scoped grant | CONDITIONAL, explicit scoped grant | DENY by default                                            | CONDITIONAL for escalated/disputed final authority, explicit action grant | CONDITIONAL for escalated/disputed final authority, explicit action grant | UNRESOLVED       | CONDITIONAL, approved escalation path                                | CONDITIONAL, minimum projection                                                   | UNRESOLVED; separate audit designation  |
| Secretary                                                                        | DENY by title                                                    | CONDITIONAL, explicit scoped grant | CONDITIONAL, explicit scoped grant | ALLOW as recorded policy direction, subject to grant/scope | ALLOW as recorded policy direction, subject to action grant/scope         | ALLOW as recorded policy direction, subject to action grant/scope         | UNRESOLVED       | CONDITIONAL, explicit permission                                     | CONDITIONAL, minimum projection                                                   | UNRESOLVED; separate audit designation  |
| PRO                                                                              | DENY                                                             | DENY                               | DENY                               | DENY                                                       | DENY                                                                      | DENY                                                                      | DENY             | DENY                                                                 | CONDITIONAL, minimum contact/status projection; task assignment policy unresolved | DENY absent separate policy designation |
| Financial Secretary, Provost, Welfare, Socials, Faith Formator, other executives | DENY by title                                                    | DENY by default                    | DENY by default                    | DENY by default                                            | DENY by default                                                           | DENY by default                                                           | DENY by default  | DENY by default                                                      | DENY by default                                                                   | DENY by default                         |
| `PLATFORM_ADMIN`                                                                 | DENY as organizational authority                                 | DENY                               | DENY                               | DENY                                                       | DENY                                                                      | DENY                                                                      | DENY             | DENY                                                                 | DENY                                                                              | DENY                                    |

No raw DOB is exposed to parish authorities. Guidance-consent status/verification metadata may be available only to the reviewer with an approved purpose and explicit permission; raw evidence and safeguarding data remain restricted pending policy. Business review history, role/permission history, and security audit are distinct access domains. No role receives blanket “admin” or bulk-export access.

## 5. Role assignment and authority provisioning lifecycle

Proposed sequence, pending the open decisions below:

1. An approved organizational appointment is evidenced by the designated governance source.
2. The person's identity is verified and linked to an authenticated principal.
3. The Technical Director assigns the executive role; role assignment does not itself grant application permissions.
4. Each permission is provisioned explicitly for a defined parish and purpose after the role/action policy is approved.
5. The system records actor, subject, role/permission, scope, effective time, outcome and correlation/evidence reference, without applicant payload.
6. Expiration, renewal, role changes and revocation are enforced against current state; revocation must prevent subsequent protected operations. Exact in-flight ordering remains to be designed.
7. A replacement is separately appointed and verified; historical assignments remain traceable.

No numeric grant lifetime, tenure dates, delegation rule, expiry default or emergency approver is invented. The data model should separate role assignment events from permission grant/revoke events, but its technical form belongs to a later approved architecture stage.

## 6. Bootstrap and succession

The first Technical Director cannot be derived from public signup, client metadata, a self-asserted role, or `PLATFORM_ADMIN`. A controlled initial appointment, identity verification, authorization and immutable/attributable record are required. No such source/flow or verified holder was established by this repository inspection. This is a blocking dependency.

No automatic fallback to Parish Priest or President is approved. Absence, incapacity, resignation, removal, compromise, vacancy, recovery, and replacement require an explicit succession and emergency-recovery decision that distinguishes technical account recovery from organizational appointment and permission provisioning.

## 7. Conflict and escalation

The existing direction supports Secretary routine review and President final authority for escalated/disputed cases, but does not make the President the universal escalation authority. Technical provisioning authority is not membership decision authority. Safeguarding concerns, identity ambiguity, conflicts, policy exceptions, and technical incidents require distinct routing.

No formal recusal or conflict policy was established for self-review, close relationships, significant conflicts, conflicts involving the Secretary/President/Parish Priest/Technical Director, or cases with no independent reviewer. No fallback executive or automatic Technical Director decision is assumed. Until an approved route exists, affected decisions must fail closed and remain pending without exposing unnecessary data.

## 8. Parish scope and privacy

Initial review authority is for the approved single parish, SS Joachim and Anne Catholic Church, Ijegun Parish. Future expansion must remain possible, but no deanery/archdiocese ancestor access or cross-parish authority is assumed. A parish ID alone is not authorization: the future operation must validate authenticated identity, current explicit permission, approved appointment, exact persisted application scope and current state server-side. Missing, ambiguous, stale or mismatched scope denies access.

Minimum necessary projections are required. DOB remains excluded from every parish-authority view. Contact data is available only for approved communication purposes. Address, declarations, guidance consent, safeguarding material, match evidence, application history and reviewer rationale require purpose-specific access. The Technical Director does not get these fields through role provisioning authority. PRO does not get full application access. Existing-member identity similarity is not a decision. Do not permit client-side permission claims or treat RLS alone as the authorization system; any service-role operation must independently authorize the current actor and action.

## 9. Audit access governance

Business review history, security audit, role assignment history, permission grant/revocation history, and sensitive-access events require separate projections and permissions. Record actor, action, target, scope, timestamp, outcome, and minimal rationale/evidence reference as appropriate; avoid duplicating applicant PII. Successful business writes and required audit writes should be atomic within one database transaction. Denial logging that must survive rollback needs a separately reliable mechanism. The Technical Director does not automatically receive unrestricted audit read. No audit reader, retention period, or incident-review owner is established; access remains denied until designated.

## 10. Decision register and Stage 3.3 blockers

Each item below is classified as **UNRESOLVED**; the impacted operation remains blocked/default-deny.

| ID    | Decision / current position                                                                                                                              | Why / owner                                                                                            | Evidence needed                                                                   | Stage 3.3 and implementation impact                  | Status                     |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------- |
| TD-01 | Are Technical Admin and Technical Director one office, a system designation and office, or distinct roles? No equivalence assumed.                       | Needed to identify authority; CYON governance/project owner.                                           | Approved role definition and appointment record.                                  | Cannot bind provisioning authority to Auth identity. | Blocking                   |
| TD-02 | What appoints/verifies the first Technical Director and bootstraps the initial authority?                                                                | Prevents circular/self-issued authority; CYON governance/project owner.                                | Approved appointment and identity process; attributable initial authority record. | No role/permission provisioning.                     | Blocking                   |
| TD-03 | What succession/emergency replacement applies to vacancy, absence, incapacity, compromise, removal or resignation? No Priest/President fallback assumed. | Organizational governance; CYON governance.                                                            | Approved successor, recovery and revocation process.                              | Cannot safely replace/revoke provisioning authority. | Blocking                   |
| TD-04 | Final role-to-action mapping, including Parish Priest, President escalation, Secretary match resolution and separate approve/reject grants.              | Authority boundaries; policy owner.                                                                    | Approved permission matrix and semantics.                                         | Cannot grant protected review operations.            | Blocking                   |
| TD-05 | Grant expiry, renewal, delegation, self-provisioning constraints and revocation ordering for active sessions/in-flight operations. No durations assumed. | Stale authority/concurrency risk; CYON governance.                                                     | Approved grant lifecycle.                                                         | Grant/revocation consistency cannot be finalized.    | Open; blocking for grants  |
| TD-06 | Is PRO communication restricted to individually assigned tasks; which minimum status/contact fields?                                                     | Privacy/purpose; CYON privacy/policy owner.                                                            | Approved communication purpose/projection.                                        | Communication access remains denied until defined.   | Open                       |
| TD-07 | Who reads security audit, role/permission history and sensitive-access events, and under what retention/scope?                                           | Separation of duties/privacy; CYON governance/privacy owner.                                           | Named designation, scope and retention decision.                                  | Audit views remain denied.                           | Open                       |
| TD-08 | Conflict/recusal policy and independent fallback for conflicts involving reviewer, Secretary, President, Priest or Technical Director.                   | Decision integrity; CYON governance.                                                                   | Approved recusal and reassignment policy.                                         | Conflicted decision cannot proceed.                  | Open; blocks affected case |
| TD-09 | Trusted parish appointment/scope source and officer-change detection/revocation.                                                                         | Prevents stale/cross-parish authority; CYON governance/parish authority.                               | Approved appointment record source and change procedure.                          | Exact scope checks cannot be implemented safely.     | Blocking                   |
| TD-10 | Escalation ownership for safeguarding concern, identity ambiguity, policy exception and technical incident.                                              | Different escalation classes require different accountable owners; CYON policy/safeguarding authority. | Approved routing/decision authority.                                              | Affected case remains fail-closed.                   | Open; blocks affected case |

The age policy is preserved from Stage 3.1A: under 16 is ineligible; 16–17 is eligible subject to required linked guidance consent; 18+ has no maximum; exact birthday comparison; missing/invalid consent blocks approval. Consent provider, verification method and evidence format remain unresolved under safeguarding policy. No age or consent code change occurred here.

## 11. Existing RBAC proposal reconciliation

`SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md` remains user-owned and unchanged. Useful design concerns include explicit grants, parish scope, default deny, server-side authorization, audit and sequencing. Its Parish Priest grantor/bootstrap premise is superseded by the new hierarchy. Its claims that Sprint 2 already supplies reviewer assignments/history/scoped review RPCs conflict with the verified Stage 3.1 source/migration inventory and are not implementation evidence. The plan remains a proposal, not an authoritative source for current code or approved policy.

## 12. KILL-CRITIC

- **Privilege conflation:** Separated executive provisioning authority from applicant-data access, membership decisions, audit access and platform administration. No automatic Technical Director permission is proposed.
- **Authority contradiction:** Identified S3D-03/Stage 3.2 Parish Priest grantor wording and recorded the newer owner-provided direction as superseding that specific position; historical text remains traceable.
- **Bootstrap/circular authority:** No self-signup, client flag, or platform-admin substitution. Initial authority remains a blocker.
- **Unverified role identity:** Technical Admin and Technical Director equivalence is explicitly unresolved.
- **Title inheritance:** Other executives and `PLATFORM_ADMIN` remain default-deny. Secretary/President policy direction is separated from a live grant.
- **Conflict and escalation:** No invented successor, universal escalation officer, or conflict fallback; affected cases fail closed.
- **Privacy/audit:** DOB stays excluded; consent/safeguarding and audit access remain purpose-limited and unresolved where evidence is missing.
- **Proposal/code confusion:** Original plan claims were compared to source evidence; no unverified Sprint 2 reviewer feature is claimed.
- **Scope:** No implementation or external operation occurred.

There is no critical flaw in the reconciled design direction, but unresolved governance/identity decisions prevent a full pass or Stage 3.3 authorization.

## 13. Files updated

- `docs/architecture/MEMBERSHIP_REVIEW_RBAC_ARCHITECTURE.md` — reconciled authority statement, matrix, decision blockers, and separation boundaries.
- `docs/planning/STAGE_3_OWNER_APPROVED_REQUIREMENTS.md` — append-only §21 recording the owner-provided hierarchy while preserving S3D-03 history.
- `docs/planning/SPRINT_3_STAGE_3_2_RBAC_DESIGN_REPORT.md` — Stage 3.2 candidate supersession notice.
- `docs/planning/SPRINT_3_STAGE_3_1A_DECISION_CLOSURE.md` — append-only superseding clarification; earlier statement retained as history.
- `docs/planning/OPEN_DECISIONS.md` — TD-01 through TD-09 decision register entries.
- `docs/planning/SPRINT_ROADMAP.md` — Stage 3.2A added; Stage 3.3 explicitly blocked pending approval and decisions.
- `docs/planning/REQUIREMENTS_TRACEABILITY.md` — traceability addendum using existing identifiers only.
- `docs/planning/SPRINT_3_STAGE_3_2A_DECISION_CLOSURE_REPORT.md` — this report.

No ADR was necessary. No requirement identifier was invented. The untracked RBAC plan and Stage 3.1 baseline report were not edited.

## 14. Verification and acceptance

- Baseline branch/HEAD verified: `development`, `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`.
- New report absence verified before creation; existing report created at requested path.
- Original RBAC proposal was read and preserved.
- Age, safeguarding and lifecycle boundaries carried forward without code changes.
- No application source, migration, test, API, RLS, auth, UI or hosted project was changed.
- No ADR was created because no technical implementation alternative was selected.
- Documentation checks: `git diff --check` passed. Prettier check was run; it reports formatting warnings in modified legacy Markdown files, which were not globally reformatted to avoid broad unrelated edits.
- Application quality gates and tests: not run; no application code changed. No hosted tests or independent review are claimed.

## 15. Stage conclusion

The Technical Director provisioning hierarchy is recorded as the current owner-provided governance direction, with explicit separation from application authorization. The prior Parish Priest grantor proposal is superseded where it conflicts. Identity equivalence, bootstrap, succession, role/action mapping, and other decision register items remain unresolved. Stage 3.3 must wait for explicit review/approval and the blocking governance inputs. No automatic transition is authorized.

## Stage 3.2B superseding decision closure

The preceding disposition is the Stage 3.2A snapshot. The Project Owner has since confirmed that Technical Admin and Technical Director are the same position, Technical Director is the canonical title, and the Project Owner is the Technical Director and apex executive role/permission provisioning authority. These governance questions are closed. Auth identity linkage/bootstrap, operational succession detail, appointment evidence sources, uncovered action mappings, audit readers, safeguarding access, and special-case conflict/escalation routing remain open. Current status is in [the Stage 3.2B governance decision closure report](SPRINT_3_STAGE_3_2B_GOVERNANCE_DECISION_CLOSURE_REPORT.md). No meeting date, signature, or external approval reference is inferred.
