# Membership Review RBAC — Design Candidate

**Status:** Project-owner-approved governance baseline recorded in Stage 3.2B; action-level permission and technical implementation details remain open  
**Scope:** Initial single-parish membership application review  
**Related stage:** [Sprint 3 Stage 3.2 design report](../planning/SPRINT_3_STAGE_3_2_RBAC_DESIGN_REPORT.md)

This document defines an authorization design candidate. It does not describe an implemented permission catalog, reviewer assignment, database schema, route, or runtime behavior. Permission strings below are proposed identifiers only. No RBAC, review, or database implementation is authorized by this design.

## 1. Evidence and current baseline

- The FRS v1.0 role matrix lists President, Secretary, PRO, Financial Secretary, Provost, Welfare, Director of Socials, Faith Formator, Chaplain/Treasurer, and Member. It describes broad module-level access; it is not a precise membership-review permission catalog.
- Owner-approved Stage 3 requirements S3D-03/04 provide membership applicant-data boundaries: President and Secretary have applicant-information access within authorized parish scope; PRO has minimized communication access and no review/decision authority; DOB is excluded from every parish-authority view by S3D-04A. The Project Owner's explicit Stage 3.2B confirmation places executive role assignment and permission provisioning with the Technical Director, the canonical title for the same position previously designated Technical Admin. This supersedes the earlier S3D-03 Parish Priest grantor designation where conflicting. It does not give the Technical Director applicant-data access.
- MLD-11 records Secretary routine review and President final authority for escalated/disputed cases, action-specific permission, server-side checks, default deny, explicit scope, and no implied authority for other executives or `PLATFORM_ADMIN`. Ordinary President actions and match resolution require explicit action permission; exact permission identifiers and assignment mechanics are not established.
- The Charter identifies the Parish Priest/Youth Chaplain and CYON Leadership as Project Sponsor/Organisational Authority. The Project Owner has now confirmed that they are the Technical Director and that Technical Admin and Technical Director are the same governance position. Technical Director is the canonical organizational title; Technical Admin is a legacy/technical designation for that same position, not a separate superior role.
- `authorization_private` in `20261014090000_platform_admin_bootstrap.sql` contains platform-role/permission/assignment and bootstrap structures. It is a platform-admin mechanism, not a membership-review grant model. The current authorization module answers a current caller's platform-admin status only.
- The identity baseline supports `org_units`, members, and Auth-linked accounts. ADR-007's broader executive hierarchy/scope proposal remains unapproved; no review assignments or membership-review permission checks were found in the baseline migrations or application routes.
- Applicant application tables are private/RLS-protected and broad direct grants are revoked. Existing applicant routes use server-verified Auth identity and selected privileged RPCs. `service_role` bypasses RLS and cannot stand in for application authorization.

**Historical Stage 3.2A reconciliation:** S3D-03 historically assigned grant/revocation authorization to the Parish Priest. The Stage 3.2B Project Owner confirmation supersedes that assignment for executive role assignment and permission provisioning. The current approved baseline and its verification limits are recorded in §12 below.

## 2. Authorization principles

1. **An office is not a permission.** A verified Auth principal must have a current, explicit grant for a named action and exact parish scope. No access is inferred from title, `members.membership_status`, account creation, or platform role.
2. **Default deny.** Missing, expired, revoked, ambiguous, stale, unsupported, or out-of-scope grants deny the operation. Unknown permission codes deny.
3. **Separate read from decision.** Queue metadata, full application detail, routine review, approval, rejection, match resolution, escalation resolution, business-history read, communication projection, authority management, and security-audit read are distinct capabilities.
4. **Scope every application operation.** The initial candidate scope is exactly one parish. A grant must match the application's trusted server-side parish scope; client-supplied parish IDs are not authority.
5. **Recheck current authority on every protected request.** Do not rely on client flags, long-lived JWT role claims, stale session state, or a prior queue read. Revocation must affect the next authorization decision.
6. **RLS is defense in depth.** Applicant tables remain inaccessible by direct browser-role grants. A server operation using `service_role` must independently validate actor, action, current grant, scope, target state, and data projection.
7. **Keep account, membership, office, and review permission separate.** A grant does not create/activate an Auth account, create a member, change membership status, or appoint an officer.
8. **No bulk export or unnecessary sensitive fields.** Access is purpose-shaped and minimal. DOB is never returned to a reviewer or Parish Priest. Audit events exclude applicant values.

## 3. Proposed permission catalog

The following identifiers are a coherent candidate, not approved codes or implemented grants. Final names and any removals/additions require explicit review.

| Candidate identifier                             | Meaning and boundary                                                                                                                                                   |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `membership_application.queue.read`              | Read a minimal, scoped queue projection; no full applicant payload.                                                                                                    |
| `membership_application.details.read`            | Read permitted application fields in the actor's exact parish scope; always excludes DOB and unrestricted export.                                                      |
| `membership_application.review.record`           | Record an attributed routine review action permitted by the approved lifecycle; does not imply approve/reject.                                                         |
| `membership_application.approve`                 | Approve only when lifecycle, screening, match-resolution, consent, concurrency, and scope prerequisites pass.                                                          |
| `membership_application.reject`                  | Reject with approved rationale/transition rules; does not change membership status.                                                                                    |
| `membership_application.escalate`                | Refer an application with an attributable reason; does not decide the escalated case.                                                                                  |
| `membership_application.escalation.resolve`      | Record the authorized final outcome of an escalated/disputed case; does not override unresolved identity evidence or required consent.                                 |
| `membership_application.match.resolve`           | Record an authorized human disposition of a potential match using only approved evidence; never merges or mutates an existing identity.                                |
| `membership_application.history.read`            | Read append-only business review history in scope. Separate from security-audit read.                                                                                  |
| `membership_application.review_summary.read`     | Read a minimized in-scope oversight summary; not a shortcut to application detail or unrestricted history.                                                             |
| `membership_application.communication.read`      | Read only the minimum contact projection needed for applicant communication.                                                                                           |
| `membership_application.guidance_consent.review` | Read the consent status and minimum verification metadata needed for a decision. Raw evidence access is not included by default.                                       |
| `membership_review_authority.grant`              | Authorize one explicit, parish-scoped grant from the approved permission catalog. Candidate implementation remains subject to authority bootstrap and a grant ceiling. |
| `membership_review_authority.revoke`             | Authorize revocation; takes effect on subsequent protected operations.                                                                                                 |
| `membership_review_authority.list`               | Read grant/revocation metadata for authority administration; no applicant data.                                                                                        |
| `membership_review_security_audit.read`          | Read a separately designated, scoped security-audit view. No role is assigned this capability in this design.                                                          |

No `hold`, withdrawal, delete, cleanup, retention, photo access/deletion, general `admin`, or bulk-export permission is proposed here. Their policies and/or operational scope are separate. A review permission never grants raw Storage access. `membership_application.details.read` and `membership_application.guidance_consent.review` do not expose DOB.

## 4. Permission matrix candidate

Every entry is conditioned on a verified current Auth identity and the exact parish scope. “Approved policy boundary” does not mean a permission assignment exists. “Candidate” means proposed mapping needing design approval. All unlisted capabilities are denied.

| Actor/authority                                                                                                      | Queue                                         | Application detail                                                                               | Routine review                                                                | Approve / reject                                                                                                                         | Escalate / resolve                                                                         | Oversight / business history                                                                                                                 | Grant / revoke                                                                                                 | Security audit                                                                  |
| -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Secretary**                                                                                                        | Candidate: explicit scoped `queue.read` grant | S3D-03/04 approved information-access boundary; explicit grant required; DOB excluded            | Approved policy direction for routine review; candidate `review.record` grant | REQUIRES EXPLICIT PERMISSION POLICY; routine-review direction does not create an implicit approve/reject grant                               | May escalate under candidate explicit grant; no match resolution unless separately granted | Candidate `history.read` only as needed for assigned work; no automatic security-audit read                                                  | Denied                                                                                                         | Denied absent separate designation                                              |
| **President**                                                                                                        | Candidate scoped `queue.read` grant           | S3D-03/04 approved information-access boundary; explicit grant required; DOB excluded            | Denied by default; ordinary action only if separately assigned under MLD-11   | Final authority for escalated/disputed cases is approved policy direction; candidate distinct action grants; no implied routine approval | Candidate explicit `escalation.resolve`; `match.resolve` remains separate explicit action  | Approved oversight direction; candidate minimized summary and scoped history; oversight alone does not grant every detail/history/audit view | Denied                                                                                                         | Denied absent separate designation                                              |
| **PRO**                                                                                                              | Denied                                        | Denied; no full application/sacramental/sensitive record                                         | Denied                                                                        | Denied                                                                                                                                   | Denied                                                                                     | Denied                                                                                                                                       | Denied; S3D-03 expressly prohibits granting access                                                             | Denied                                                                          |
| **Parish Priest**                                                                                                    | Denied by title alone                         | Denied by title alone; no implied applicant-data access                                          | Denied unless separately granted                                                | Denied unless separately granted                                                                                                         | Denied unless separately granted                                                           | No automatic applicant/history/audit read                                                                                                    | Role/permission provisioning is assigned to the Technical Director; no automatic grant/revoke authority       | Denied absent separate designation                                              |
| **Technical Director (legacy designation: Technical Admin)**                                                        | Denied                                        | Denied                                                                                           | Denied                                                                        | Denied                                                                                                                                   | Denied                                                                                     | Denied                                                                                                                                       | Executive role/permission provisioning only; no applicant access or technical privileges inferred              | Denied                                                                          |
| **`PLATFORM_ADMIN`**                                                                                                 | Denied                                        | Denied                                                                                           | Denied                                                                        | Denied                                                                                                                                   | Denied                                                                                     | Denied                                                                                                                                       | Denied; platform administration is separate                                                                    | Denied                                                                          |
| **Financial Secretary, Provost, Welfare, Director of Socials, Faith Formator, Chaplain/Treasurer, other executives** | Denied by default                             | Denied by default                                                                                | Denied by default                                                             | Denied by default                                                                                                                        | Denied by default                                                                          | Denied by default                                                                                                                            | Denied by default                                                                                              | Denied by default                                                               |
| **Separately designated security auditor**                                                                           | Denied                                        | Denied                                                                                           | Denied                                                                        | Denied                                                                                                                                   | Denied                                                                                     | Business-history read denied absent separate permission                                                                                      | Denied                                                                                                         | Unresolved person/appointment; candidate scoped audit-only grant after approval |
| **Applicant**                                                                                                        | No staff queue                                | No staff detail endpoint; existing own-application read is a separate applicant-owned capability | Denied                                                                        | Denied                                                                                                                                   | Denied                                                                                     | Applicant-safe own status only through existing applicant path                                                                               | Denied                                                                                                         | Denied                                                                          |
| **System operation**                                                                                                 | Not a human authority                         | Not a human authority                                                                            | No independent review                                                         | Executes only a fully authorized recorded decision                                                                                       | No independent escalation judgment                                                         | Writes required records atomically where in one transaction                                                                                  | No discretionary grant decisions                                                                               | Writes only; not a reader                                                       |

### Matrix interpretation

- The existing policy gives Secretary and President applicant-information access within their authorized parish scope, but it does not create automatic grants. The role-to-permission assignment and exact application detail projection require design approval.
- Secretary routine review and President final authority for escalated/disputed cases are policy direction, not implemented permission IDs. Approval and rejection remain separate candidate actions. Whether Secretary's routine authority includes both actions is to be expressly confirmed against MLD-11 and the approved workflow before implementation.
- President's escalated/disputed authority does not resolve matches automatically. Match resolution requires its own explicit authority and approved evidence procedure. An unresolved/insufficient match continues to block approval.
- The Technical Director's provisioning authority does not grant applicant access. No role or person receives application permissions merely because the role appears in the FRS.
- PRO communication access is limited to the approved minimal contact projection; it cannot be implemented as general queue/detail access.
- Business review history and security audit have different purposes, contents, and readers. The audit-reader identity remains unresolved; no executive or platform role is assumed to be that reader.

## 5. Parish-scope model candidate

For the current one-parish deployment, bind each review grant to exactly one parish organizational unit and each application to its trusted persisted parish unit. Authorization requires exact equality between the active grant's parish and the application's parish. Resolve application scope from persisted server-side data, never from a request parameter.

- Missing, malformed, ambiguous, non-parish, or mismatched scope denies access.
- Do not infer a parish from applicant-entered parish history, an executive title, `PLATFORM_ADMIN`, or Auth metadata.
- Do not traverse parent/descendant scope or allow cross-parish access in this stage. ADR-007's hierarchy/`includes_descendants` proposal remains unapproved.
- A later approved multi-parish design can add explicit scope semantics; this candidate does not pre-authorize it.

The physical enforcement mechanism, database constraints, grant lookup, RLS relationship, and resolution of the configured operational parish belong to Stage 3.3. This section is a logical policy candidate only.

## 6. Grant, revocation, expiry, and conflict candidate

### Grant and revocation authority

The Stage 3.2A owner clarification supersedes the Parish Priest grantor position in S3D-03. A future role/permission change must be attributable to a verified Technical Director authority identity. The repository has no appointment/identity mapping or provisioning bootstrap; do not reuse the platform-admin bootstrap without a separately approved design.

Candidate grant contents are: one grantee Auth principal; an explicit allowlisted permission set; one exact parish scope; effective start and expiry; grantor identity; decision time; concise reason/evidence reference; and an operation/correlation ID. Do not store applicant PII in grant records. A grant does not confer onward grant authority.

Recommend separate `grant` and `revoke` actions, append-only grant/revoke events, and no update/delete of historical authorization evidence. Revocation should invalidate the active grant immediately for subsequent requests. The next authorized operation must re-read current grant state, not trust a cached token claim. Duplicate, expired, revoked, unsupported, and out-of-scope grants deny.

### Expiry and administration

Recommend requiring an explicit expiry on every grant rather than defaulting to indefinite access. No grant duration, officer term, renewal process, emergency revocation authority, or acting/successor authority is specified by approved sources. Do not choose a numeric lifetime. These require approval; until expiry/renewal rules exist, do not issue operational grants. Delegation is denied by default.

The Project Owner confirms they hold the Technical Director position, but no corresponding Auth identity is identified, verified, or linked in the repository. The Technical Director receives no implicit application permission. Bootstrap controls and technical identity linkage remain open; any initial authorization process must be separately approved and independently attributable.

### Officer change and conflicts of interest

The system should require grant revocation when the relevant authority ends, as S3D-03 directs. The authoritative appointment roster, officer start/end evidence, monitoring owner, and change-notification process are not represented in the current schema. Access should be suspended when appointment validity is unknown rather than inferred from a role label.

The Stage 3.2B governance baseline prohibits self-review and requires a conflicted reviewer to recuse and an independent authorized decision-maker/path. Exact conflict criteria and fallback for conflicts involving the President, Secretary, Parish Priest, or Technical Director remain unresolved. Do not infer family/close-relationship matches from data or invent thresholds.

## 7. Privacy, guidance consent, and audit

### Data projections

- **Queue:** propose opaque application reference, current status, submission time, and a minimal “review required” indicator. No name, DOB, address, sacramental data, raw consent evidence, or full applicant payload in a default queue projection. Exact queue fields await approval.
- **Secretary/President details:** full applicant-information access is an approved policy boundary within a current explicit parish grant, except DOB, which S3D-04A bars from every parish authority. Exclude unnecessary values and all unrestricted bulk export.
- **PRO:** contact-only communication projection; no full application, sacramental data, DOB, review actions, or outcomes.
- **Guidance consent:** expose only the consent state and minimum verification metadata needed for the authorized review. Do not expose a raw document or evidence payload until an approved consent process, evidence format, retention rule, and reviewer need are established.
- **Technical administrators and `PLATFORM_ADMIN`:** no applicant-data access by title/platform role.

### Business history and security audit

Business review history records the decision process and remains distinct from security audit. Candidate successful review event fields are actor, action, exact parish, target application, before/after state or version, concise rationale/evidence reference, time, and operation ID. Required history and security-audit writes commit with successful business state when they share a PostgreSQL transaction. Denied-attempt logging cannot rely on an insert rolled back with the denied operation; its reliable mechanism/failure behavior remains an implementation design requirement.

Grant/revoke events and sensitive-access/denied events should record actor, action, target/scope, time and outcome without applicant field values. The security-audit reader must be separately designated and scoped. Audit retention and reader identity remain unresolved; business-history read does not grant security-audit read.

## 8. Server and database enforcement candidate

```mermaid
flowchart TD
    A[Request] --> B[Validate current Supabase Auth identity with getUser]
    B -->|missing or invalid| D[Deny]
    B --> C[Load current individual grant and verified office eligibility]
    C -->|missing, expired, revoked, ambiguous| D
    C --> E[Check exact action and parish scope against persisted application]
    E -->|not allowed| D
    E --> F[Select approved data projection]
    F --> G[Protected server operation]
    G --> H[Database rechecks state, grant and scope]
    H -->|invalid or stale| D
    H --> I[Commit business history and required audit atomically]
```

For a future implementation, authorization must be checked on every protected read and write at the server boundary, with the database operation binding actor/action/scope/current state so a stale pre-check cannot authorize a different target. Use transaction/locking or compare-and-set controls to serialize a decision against revocation and competing decisions. The precise DB mechanism is Stage 3.3/3.5 design work.

Keep direct browser table access denied. RLS remains defense in depth, not the role/permission model. Since server `service_role` bypasses RLS, no service-role call may accept client-supplied actor, grant, scope, or role as proof. Restrict server-only secrets and do not expose service-role credentials to reader/client processes. Use a fixed data projection; never return photo bytes or give reviewer identities Storage credentials. Secure function owner/search-path/grant details remain for Stage 3.3.

## 9. Future test strategy (not executed)

| Case                                                                                        | Expected outcome                                                                                                               |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| No session, invalid/expired session, or unverifiable `getUser()`                            | Deny before accessing application PII.                                                                                         |
| Authenticated user with no grant, unknown permission, or only platform-admin role           | Deny.                                                                                                                          |
| Grant with wrong parish, missing scope, non-parish scope, or client-substituted scope       | Deny; never fall back to another parish.                                                                                       |
| Expired, revoked, stale, duplicate, or unsupported grant                                    | Deny; current grant state controls every request.                                                                              |
| President attempts routine action without that action grant                                 | Deny; oversight is not routine decision authority.                                                                             |
| Secretary attempts match resolution without the separate permission                         | Deny.                                                                                                                          |
| Secretary/President detail response                                                         | Only approved scoped fields; DOB absent in success, error, logs, and audit.                                                    |
| PRO requests details, sacramental data, consent evidence, or decision action                | Deny or return only the authorized contact projection; no sensitive-field leakage.                                             |
| Technical Director lists or provisions executive roles/permissions                    | Provisioning metadata only; no implicit application detail access.                                                            |
| Technical Director invokes a review path based only on provisioning authority          | Deny; provisioning authority is not membership-review permission.                                                              |
| Applicant requests another applicant's record or a staff queue                              | Deny; preserve existing applicant-owned access only.                                                                           |
| Security-audit read without separate designation                                            | Deny, including for reviewer and platform roles.                                                                               |
| Revoke races an application read/decision                                                   | Defined transaction ordering; after revocation takes effect, no subsequent protected operation succeeds.                       |
| Officer appointment ended/unknown or conflicting identity mapping                           | Fail closed; do not infer eligibility.                                                                                         |
| Reviewer is the applicant or declares conflict                                              | Deny/recuse and route according to approved conflict policy; unresolved fallback must not silently decide.                     |
| Successful decision but history/audit write fails                                           | Entire business transaction rolls back.                                                                                        |
| Denied operation rolls back                                                                 | Denial evidence uses the separately approved durable logging mechanism; no false claim that an in-transaction event persisted. |

These are design expectations, not test results. No Stage 3.2 application tests were run.

## 10. Unresolved decisions before implementation

1. Confirm the permission catalog and explicit role-to-action assignments, especially routine Secretary approval/rejection and President ordinary actions; preserve MLD-11's action-specific restrictions.
2. Verify the Technical Director authority holder, appointment evidence, verified Auth identity, initial bootstrap, succession/acting authority, and outage/fallback. Owner direction is recorded; holder/technical path are not verified.
3. Approve grant expiry duration, renewal, grant ceiling, self-grant rule, delegation prohibition, and emergency revocation handling.
4. Confirm exact queue fields and role-specific application projections, including business-history readers and whether any role needs consent verification metadata.
5. Identify a separate security-audit reader and its scope; do not infer it from Technical Director, Parish Priest, President, or `PLATFORM_ADMIN` status.
6. Confirm the authoritative source for officer appointments and how role change/departure triggers prompt revocation.
7. Define conflict-of-interest policy and a safe fallback when a President, Secretary, Parish Priest, or Technical Director has a conflict.
8. Keep unresolved match evidence and guidance-consent provider/process as fail-closed decision gates; this design invents neither.
9. Stage 3.3 must resolve physical representation, RLS, function grants/owners, exact parish comparison, and revocation-vs-operation concurrency before any code exists.

Until these points are explicitly accepted and translated into implementation requirements, all reviewer access, grants, decisions, and applicant intake remain disabled.

## 11. Stage 3.2A authority reconciliation — historical snapshot superseded by Stage 3.2B

The Project Owner has explicitly confirmed in the CYON Connect governance process that they are the Technical Director, that Technical Admin and Technical Director are the same position, and that the Technical Director is the apex executive role-assignment and permission-provisioning authority, including revocation. Technical Director is the canonical organizational title; Technical Admin is a legacy/technical designation for that position, not a separate superior role. This current approval supersedes conflicting Parish Priest grantor wording in S3D-03 and the earlier Stage 3.2 candidate; historical text is retained for traceability. The confirmation establishes the governance appointment but does not verify or link a Supabase Auth identity. The Technical Director receives no applicant-data, membership decision, safeguarding, business-history, security-audit, or platform-infrastructure access by title. `PLATFORM_ADMIN` remains distinct.

The Parish Priest's role is assigned through the Technical Director's provisioning authority. The Parish Priest receives only explicitly provisioned application permissions and does not grant roles/permissions to other executives by title. President oversight and final authority for escalated/disputed cases, Secretary routine review direction, and PRO's minimized communication boundary remain policy inputs; each protected operation still requires explicit action-specific permission and exact parish scope. No executive title alone grants queue, detail, decision, match-resolution, audit, or technical administration access.

### Reconciled decision matrix

`ALLOW` means an owner-provided or recorded policy decision, not a live grant. `CONDITIONAL` requires a verified identity, role/appointment, explicit per-action grant, exact parish scope, current state, and server-side check. `UNRESOLVED` means the action mapping/policy has not been closed. Unlisted privileges are denied.

| Role | Role assignment / permission provisioning | Review queue | Application detail | Routine review | Approve | Reject | Match resolution | Escalation | Communication | Security audit |
|---|---|---|---|---|---|---|---|---|---|---|
| Technical Director (legacy designation: Technical Admin) | ALLOW — role/permission provisioning authority; Auth identity linkage/bootstrap unresolved | DENY unless separately granted | DENY unless separately granted | DENY unless separately granted | DENY unless separately granted | DENY unless separately granted | DENY unless separately granted | DENY unless separately granted | DENY unless separately granted | DENY unless separately granted |
| Parish Priest | DENY; role is provisioned by Technical Director | CONDITIONAL, explicit grant only | CONDITIONAL, explicit grant only | CONDITIONAL, explicit grant only | UNRESOLVED per-action policy | UNRESOLVED per-action policy | UNRESOLVED | CONDITIONAL only if explicitly provisioned | CONDITIONAL, minimum projection only | UNRESOLVED, separate audit designation required |
| President | DENY by title | CONDITIONAL, explicit grant | CONDITIONAL, explicit grant | DENY by default; ordinary role mapping unresolved | CONDITIONAL for escalated/disputed final authority; scoped grant | CONDITIONAL for escalated/disputed final authority; scoped grant | UNRESOLVED | CONDITIONAL, escalation path | CONDITIONAL, minimum projection only | UNRESOLVED, separate designation required |
| Secretary | DENY by title | CONDITIONAL, explicit grant | CONDITIONAL, explicit grant | ALLOW as policy direction, subject to verified scoped grant | ALLOW as recorded policy direction, subject to action grant/scope | ALLOW as recorded policy direction, subject to action grant/scope | UNRESOLVED; insufficiently defined | CONDITIONAL, explicit escalation permission | CONDITIONAL, minimum projection only | UNRESOLVED, separate designation required |
| PRO | DENY | DENY | DENY | DENY | DENY | DENY | DENY | DENY | CONDITIONAL; only minimal, assigned-task communication projection | DENY absent separate approved designation |
| Financial Secretary, Provost, Welfare, Socials, Faith Formator, other executives | DENY by title | DENY by default | DENY by default | DENY by default | DENY by default | DENY by default | DENY by default | DENY by default | DENY by default | DENY by default |
| `PLATFORM_ADMIN` | DENY as CYON role authority | DENY | DENY | DENY | DENY | DENY | DENY | DENY | DENY | DENY |

No raw DOB access is allowed to any parish authority. Guidance-consent metadata remains limited to explicitly authorized reviewers; raw evidence access is unresolved and must fail closed. Business-history access is separate from audit access. The new hierarchy resolves who provisions executive roles; it does not resolve exact permission identifiers, bootstrap identity, succession, grant expiration, conflict of interest, audit reader, or every role-to-action mapping.

### Decision and implementation blockers

1. **TD-01 (closed):** Technical Admin and Technical Director are the same governance position; Technical Director is the canonical title. Auth identity linkage remains unverified.
2. **TD-02 (implementation blocker):** Establish appointment evidence, identity verification, initial Technical Director bootstrap, and durable attribution of the first technical authority. No public signup, client flag, or `PLATFORM_ADMIN` substitution is acceptable.
3. **TD-03 (principle closed; procedure open):** Replacement requires legitimate organizational appointment and controlled transfer; define absence/incapacity, emergency recovery, account compromise, removal and timing. No automatic Priest/President successor is approved.
4. **TD-04:** Confirm final role-to-action mappings, including Priest permissions, President escalation/oversight boundaries, Secretary match resolution, and whether Secretary approve/reject policy is represented as separate grants (owner/policy authority). No deployment until the permission catalog is approved.
5. **TD-05:** Define grant duration/renewal, revocation timing for active sessions/in-flight requests, delegation, and conflict-of-interest recusal/fallback (governance authority). No expiry duration is assumed.
6. **TD-06:** Confirm whether PRO communication access is limited to individually assigned communication tasks and what status fields are exposed (privacy/policy authority).
7. **TD-07:** Designate security-audit readers and approve their scope/retention; do not infer them from executive or platform roles (governance/privacy authority).

## 12. Stage 3.2B closure and current status

The hierarchy and role-provisioning policy in this addendum are approved governance decisions, not merely a proposal. The action-specific permission catalog and matrix remain a design baseline: they do not grant permissions unless the applicable role/action policy is approved and an explicit scoped grant is verified.

- **Closed — Project Owner approved:** Technical Admin = Technical Director; canonical title Technical Director; Project Owner is the Technical Director; apex executive role assignment; assignment of roles to approved executives including Parish Priest and President; permission provisioning and revocation; traceable changes; separation of appointment, CYON role, permission, parish scope, authenticated identity and application access; no automatic applicant, safeguarding, history, audit, or platform access; `PLATFORM_ADMIN` is separate; neither Parish Priest nor President automatically succeeds the Technical Director.
- **Open — implementation detail:** Secure verification/linkage of the Technical Director's Supabase Auth identity; controlled bootstrap and first authority record; appointment evidence source for other executives; exact parish-scope persistence and verification; expiry/renewal/revocation timing and active-session behavior.
- **Open — governance/policy:** exact action-to-role mappings where not in existing approved requirements; operational succession/emergency procedure; independent fallback for conflicts; PRO communication projection; safeguarding access; audit-reader designation and retention.
- Whether the Technical Director may provision an application permission to their own identity is not established. Provisioning authority itself grants no application access; self-provisioning of application permission remains denied pending explicit policy.

The owner-confirmed Technical Director appointment is a governance fact. No email, Auth UUID, account linkage, bootstrap execution, deployed role or permission is asserted. Existing platform-admin bootstrap is not a Technical Director bootstrap. Stage 3.3 may design the authorization architecture against this baseline after explicit stage approval, while leaving unresolved policy actions denied. No code, tests, migrations, RLS, API, frontend, account provisioning, or hosted change was made by Stage 3.2B.

## Stage 3.4A owner-approved authorization policy — current addendum

This addendum supersedes the candidate action matrix above only for decisions expressly resolved by the Project Owner. The earlier matrix remains a historical Stage 3.2/3.2B snapshot; it is not the current policy for these actions. See `docs/planning/SPRINT_3_STAGE_3_4A_OWNER_APPROVED_AUTHORIZATION_POLICY.md`.

**Policy conflict reconciliation:** Earlier owner-approved S3D-03/Stage 3.2 policy limited PRO to communication-only access and denied review decisions. The Stage 3.4A Project Owner instruction expressly grants PRO parish-scoped queue, ordinary detail, and independent approve/reject access. That latest explicit decision supersedes the earlier restriction only for those ordinary review actions; PRO remains excluded from consent evidence, safeguarding, audit, permission administration, and unrelated personal data. Earlier Stage 3.2B statements that the Technical Director lacks account-control authority are likewise superseded only by the new governance decision assigning sole CYON Connect Supabase account authority to the Technical Director. Actual platform ownership is not verified. This is recorded as a scoped supersession, not a silent reinterpretation.

**Field-level clarification resolved:** The Project Owner confirmed that S3D-03's exclusion of sacramental/sensitive fields remains in force for PRO. The new review/detail/decision permissions do not override it. Limit PRO to minimum nonsensitive review data; no escalation route or authority to override this boundary is inferred.

| Action | Approved positions | Status |
|---|---|---|
| Parish-scoped review queue | Secretary, President, PRO | Policy approved; runtime grant/evaluator absent |
| Ordinary application detail | Secretary, President, PRO | Policy approved; excludes separate evidence, safeguarding, audit |
| Independent approve/reject | Secretary, President, PRO | Policy approved; no two-person rule; rejection requires non-empty reason |
| Sensitive consent evidence | Technical Director, President, Secretary | Separate, scoped permission; no read path verified |
| Safeguarding information | Technical Director, President | Separate, scoped permission; Secretary/PRO/PLATFORM_ADMIN excluded |
| Read-only relevant CYON audit history | Technical Director, President | Separate scoped reader; Secretary/PRO excluded |
| Executive position assignment | Technical Director | Apex; President cannot alter TD authority or Supabase ownership |
| Provision/revoke other executive permissions | Technical Director; President below TD; PLATFORM_ADMIN only during active TD contingency | No self-grant; target-role ceiling; runtime/bootstrap absent |

The Project Owner approved these action/position semantics. Permission code strings in `docs/architecture/MEMBERSHIP_REVIEW_AUTHORIZATION_POLICY.md` are technical catalog choices, not verbatim owner-provided names or existing grants. Technical identity bootstrap, actual parish UUID, persistence, RLS, and effective grants remain unimplemented/unverified. This addendum makes no source or database change.
