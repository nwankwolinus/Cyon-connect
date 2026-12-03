# Sprint 3.4A — Owner-Approved Authorization Policy

**Status:** Owner-approved policy record; design only, not runtime implementation.  
**Decision source:** Explicit Project Owner decisions supplied for Sprint 3.4A in the CYON Connect governance process. No meeting date, signed resolution, external appointment document, or approval reference is asserted.

## Relationship to earlier decisions

This record supplements and supersedes earlier Stage 3.2B / Stage 3.3 records only where the new explicit decisions below add or change policy. Stage 3.2B correctly recorded the Technical Director as apex provisioning authority and no automatic application access; Stage 3.4A now adds delegated permission-provisioning authority for the President and explicit access assignments for several review/security functions. Historical reports are preserved as snapshots. Technical implementation and identity verification remain separate.

### Explicit conflict and supersession record

Earlier owner-approved S3D-03 / Stage 3.2 records restricted PRO to communication-only data and denied review/decision authority. Stage 3.4A expressly grants PRO parish-scoped queue access, ordinary application detail, and independent approve/reject authority. This is a direct policy change, not an inference from title. The latest explicit Project Owner instruction supplies the clarification for Sprint 3 review; the earlier approval remains preserved as historical and is superseded only for these review actions. PRO remains excluded from consent evidence, safeguarding, audit, permission provisioning, and non-review personal information.

**Resolved field-level clarification:** The Project Owner confirmed in the follow-up conversation that sacramental/sensitive fields remain excluded for PRO. Stage 3.4A grants PRO queue, ordinary detail, and independent decision authority, but does not override the S3D-03 sensitive-field boundary. Limit PRO detail to nonsensitive, minimum review fields. This may constrain PRO's ability to decide cases requiring those fields; no routing or override process is inferred.

Earlier Stage 3.2B stated that Technical Director authority did not itself include platform infrastructure privileges. Stage 3.4A now establishes the Technical Director as sole governance authority over the CYON Connect Supabase account. This specifically supersedes the earlier governance boundary on account ownership/control. It does not technically verify current dashboard ownership, grant service-role credentials, or equate `PLATFORM_ADMIN` with the Technical Director. The Project Owner's explicit Stage 3.4A statement is the clarification source; no additional approval is inferred.

Stage 3.2B assigned executive role/permission provisioning to the Technical Director. Stage 3.4A adds the President as a subordinate permission grant/revocation delegate for other executives, within a ceiling and without authority over the Technical Director. This does not transfer apex authority or executive position assignment. These specific additions supersede earlier text that implied the President had no provisioning authority.

## Executive positions and provisioning hierarchy

Technical Director is the canonical title; Technical Admin is the same position's legacy/technical designation. The Project Owner is the Technical Director. The Technical Director is apex authority for assigning executive positions and provisioning/modifying/revoking executive permissions, including controlling the CYON Connect Supabase account under the approved governance model. The actual Supabase project ownership metadata and the Technical Director's Auth identity have not been technically verified by this documentation stage.

The President has delegated, subordinate authority to grant and revoke approved permissions for other executives within the President's own authority ceiling. The President cannot grant themselves additional permission, alter the Technical Director's authority or Supabase ownership, or grant authority above their own approved level. The Technical Director can revoke the President's delegated provisioning authority. The Secretary and PRO have no permission-provisioning authority from their review duties.

Organizational appointment, role assignment, permission grant, identity verification, parish scope, and application data access remain separate. The Technical Director's provisioning authority does not itself grant ordinary application details, review queue access, approval/rejection authority, or platform infrastructure privileges. The office does receive the specific audit, safeguarding, and consent-evidence access stated below, subject to explicit scoped runtime authorization.

## Approved review policy

Secretary, President, and PRO each have parish-scoped review queue and ordinary application detail access. Each may independently approve or reject an application; two-person approval is not required. These are policy authorizations, not proof that an account is provisioned or that runtime access exists. The ordinary detail projection excludes sensitive consent evidence, safeguarding data, and audit history. For PRO, the S3D-03 sacramental/sensitive-field exclusion remains in force. Ordinary application fields remain purpose-limited; DOB is excluded under existing policy.

Every decision must retain application ID, decision, authenticated reviewer identity, timestamp, parish scope, and optional comment. Rejection requires a non-empty reason. Approval comment is optional. Decisions are not overwritten; any correction/reversal preserves prior history. This defines policy only and does not implement review decisions or business history in Stage 3.4A.

## Permission identifier design

The owner approved the actions and office mapping, not a specific string syntax. This architecture adopts the existing Stage 3.2 candidate identifiers where semantically equivalent and adds distinct identifiers where the newly approved data class requires them. These are canonical design identifiers for future implementation; they are not present in a runtime catalog or live grants.

| Identifier                                              | Policy meaning                                                                 | Authorized position(s)                                                                                                                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `membership_application.queue.read`                     | Read parish-scoped minimum queue projection                                    | President, Secretary, PRO                                                                                                             |
| `membership_application.details.read`                   | Read role-specific ordinary detail; PRO excludes sacramental/sensitive fields  | President, Secretary, PRO                                                                                                             |
| `membership_application.approve`                        | Independently approve subject to lifecycle/privacy gates                       | President, Secretary, PRO                                                                                                             |
| `membership_application.reject`                         | Independently reject with mandatory non-empty reason                           | President, Secretary, PRO                                                                                                             |
| `membership_application.guidance_consent.evidence.read` | Read only consent evidence needed for the approved purpose                     | Technical Director, President, Secretary                                                                                              |
| `membership_application.safeguarding.read`              | Read purpose-limited parish safeguarding information                           | Technical Director, President                                                                                                         |
| `membership_review_security_audit.read`                 | Read-only, parish-scoped CYON audit history in the approved event classes      | Technical Director, President                                                                                                         |
| `executive.role.assign`                                 | Assign/revoke CYON executive position after appointment verification           | Technical Director only                                                                                                               |
| `executive.role.revoke`                                 | Revoke CYON executive position; no President authority over Technical Director | Technical Director only                                                                                                               |
| `executive.permission.grant`                            | Provision approved executive permissions within authority ceiling              | Technical Director; President for other executives within delegated ceiling; PLATFORM_ADMIN only during valid TD activation and scope |
| `executive.permission.revoke`                           | Revoke approved executive permissions within authority ceiling                 | Technical Director; President for other executives within delegated ceiling; PLATFORM_ADMIN only during valid TD activation and scope |
| `executive.contingency.activate`                        | Activate a pre-authorized, bounded PLATFORM_ADMIN provisioning delegation      | Technical Director only                                                                                                               |

The identifier `membership_application.guidance_consent.review` from the earlier candidate catalog remains distinct: it refers to a minimal consent-status/verification projection if later approved, not raw evidence. It does not substitute for the evidence permission above. Whether the three ordinary reviewers may receive a derived consent-gate status, without evidence, is an implementation projection question; until specified, ordinary detail omits consent data and the server must still enforce the consent gate.

No permission grants Supabase ownership, arbitrary database access, broad export, or service-role use. Permission assignments must be explicit, parish-scoped, current, attributable, and subject to revocation. The policy matrix does not imply all positions have been technically provisioned.

## Authority matrix

`ALLOW` below is an approved policy assignment for the named action, not evidence of an active technical grant. All application data operations are exact-parish scoped and purpose limited.

| Capability                                   | Technical Director                                    | President                                          | Secretary                     | PRO   | PLATFORM_ADMIN                                                          |
| -------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------- | ----------------------------- | ----- | ----------------------------------------------------------------------- |
| Assign/revoke executive position             | ALLOW — apex                                          | DENY                                               | DENY                          | DENY  | DENY                                                                    |
| Provision/revoke other executive permissions | ALLOW — apex                                          | ALLOW — subordinate; cannot self-grant or alter TD | DENY                          | DENY  | Conditional — only active TD delegation, limited to stated scope/period |
| Review queue                                 | No automatic grant; separate explicit grant only      | ALLOW                                              | ALLOW                         | ALLOW | DENY                                                                    |
| Ordinary application detail                  | No automatic grant; separate explicit grant only      | ALLOW                                              | ALLOW                         | ALLOW | DENY                                                                    |
| Independently approve                        | No automatic authority                                | ALLOW                                              | ALLOW                         | ALLOW | DENY                                                                    |
| Independently reject (reason required)       | No automatic authority                                | ALLOW                                              | ALLOW                         | ALLOW | DENY                                                                    |
| Consent evidence                             | ALLOW, scoped/purpose limited                         | ALLOW, scoped/purpose limited                      | ALLOW, scoped/purpose limited | DENY  | DENY                                                                    |
| Safeguarding information                     | ALLOW, scoped/purpose limited                         | ALLOW, scoped/purpose limited                      | DENY                          | DENY  | DENY                                                                    |
| Audit history (read only)                    | ALLOW, scoped                                         | ALLOW, scoped                                      | DENY                          | DENY  | DENY                                                                    |
| Activate contingency delegation              | ALLOW                                                 | DENY                                               | DENY                          | DENY  | Cannot activate itself                                                  |
| Supabase account ownership                   | Sole governance authority; technical state unverified | DENY                                               | DENY                          | DENY  | DENY; no ownership transfer                                             |

The matrix adds no application access for Technical Director solely from the provisioning role. Any separate ordinary application permission for the Technical Director would require an explicit independent grant path; self-grant behavior is not approved and remains denied. PLATFORM_ADMIN's temporary provisioning exception never grants applicant, consent, safeguarding, review, decision, or audit data access.

## Appointment evidence and identity linkage

The Technical Director obtains the executive list manually from the Youth Chaplain and records source and receipt date. The list is appointment evidence only, not authentication. For each person, the controlled provisioning operator verifies the actual application account and authenticated identity; name matching alone is insufficient. Record the position, parish scope, list/source reference, identity verification outcome, provisioning actor, effective time, permissions, and change history. Do not require a formal appointment document beyond the approved list, and do not infer its contents.

## Initial bootstrap, contingency and handover

The Project Owner approved a one-time Option A Technical Director bootstrap. The secure procedure, controls, and unresolved platform evidence requirements are specified in [Technical Director Identity Bootstrap](../architecture/TECHNICAL_DIRECTOR_IDENTITY_BOOTSTRAP.md). PLATFORM_ADMIN contingency delegation is specified separately in [Platform Admin Contingency Authority](../architecture/PLATFORM_ADMIN_CONTINGENCY_AUTHORITY.md).

For executive handover, the Technical Director controls transition. Revoke and verify predecessor permissions before provisioning the successor. Verify successor identity and appointment, record evidence, and retain history. Do not automatically expire permissions on appointment change and do not provision a successor merely because they are named. Emergency recovery and one-time bootstrap correction remain controlled, attributable operations.

## Data access, audit and privacy boundaries

- Ordinary application fields: President, Secretary, and PRO only, within their approved parish review purpose; exclude DOB, consent evidence, safeguarding information, and audit history. PRO's sacramental/sensitive-field exclusion remains in force.
- Consent evidence: Technical Director, President, Secretary only; explicit, parish-scoped, purpose-limited and audited. PRO and PLATFORM_ADMIN are excluded.
- Safeguarding information: Technical Director and President only; explicit, parish-scoped, purpose-limited and audited. Secretary, PRO, and PLATFORM_ADMIN are excluded.
- Audit history: Technical Director and President only, read-only and parish-scoped for the approved CYON event classes. Secretary and PRO receive no audit access through review permissions.
- PLATFORM_ADMIN: no applicant/consent/safeguarding/audit access under ordinary or contingency provisioning.
- Keep business review history distinct from security audit, even where both are visible to the same authorized positions. Do not log secrets or unnecessary personal data.

## Status

These policy decisions close the Stage 3.4A governance questions on queue/detail/decision positions, President's subordinate provisioning authority, Technical Director apex protections, audit/safeguarding/consent readership, manual executive-list evidence source, and activation-based PLATFORM_ADMIN contingency. They do not create tables, grants, verified identities, a known parish UUID, functions, RLS policies, or hosted configuration. See the Stage 3.4A report for remaining implementation prerequisites.

## Follow-up owner clarification — PRO sensitive-field boundary

The Project Owner clarified in the follow-up conversation that sacramental/sensitive fields remain excluded for PRO under S3D-03. The new queue/detail/independent decision authority does not override that data-class restriction. The PRO detail projection must remain limited to minimum nonsensitive review fields; do not infer a new routing or override process. This resolves the field-level policy conflict identified during Stage 3.4A review.
