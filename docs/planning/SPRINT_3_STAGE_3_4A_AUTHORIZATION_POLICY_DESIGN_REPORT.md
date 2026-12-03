# Sprint 3.4A — Authorization Policy Approval & Reviewer Bootstrap Design Report

**Stage:** Sprint 3 — Membership Application Review, Stage 3.4A  
**Status:** Design and governance reconciliation complete; no implementation.  
**Decision source:** Explicit Project Owner decisions supplied for Stage 3.4A. No meeting date, signature, external appointment evidence, or approval reference is asserted.  
**Repository baseline inspected:** Branch `development`, HEAD `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`.

## Objective and scope

Stage 3.4A reconciles owner-approved membership-review authority, executive permission provisioning, Technical Director bootstrap, contingency authority, handover, audit, safeguarding, and consent-evidence access into a consistent technical design. It is documentation/design only. No application, test, migration, RLS, API, UI, Auth user, hosted Supabase, or production change was made.

## Repository findings

- `public.org_units` has typed Archdiocese/Deanery/Parish rows, stable UUID IDs, and parent references in `supabase/migrations/20261008090000_identity_foundation.sql`. The Ijegun seed has no literal UUID: `id` defaults to `gen_random_uuid()`. Exact runtime parish UUID must be looked up in the authorized environment before implementation; none is invented here.
- Existing identity chain is Auth → `public.user_accounts` → `public.members`. The repository has no executive appointment, CYON role/grant, Technical Director bootstrap, President provisioning-delegation, or PLATFORM_ADMIN contingency model.
- `authorization_private` in `supabase/migrations/20261014090000_platform_admin_bootstrap.sql` is for platform administration, not CYON review grants or TD identity.
- `membership_private` application tables in `supabase/migrations/20261109100000_membership_application_foundation.sql` have RLS enabled, direct grants revoked, and no application policies/grants. Reviewer access remains unimplemented.
- The Stage 3.2 RBAC document's permission strings were candidates. This decision now approves the permission semantics and role mappings below; technical identifiers are selected in the new authorization design and remain design catalog entries, not live grants.
- ADR-007 remains proposed/unapproved regarding descendant inheritance, transfer semantics, and broad organizational scope. Stage 3.4A preserves exact parish scope for this initial deployment and does not approve inherited access.

## Owner-approved decisions consolidated

### Explicit conflicts and supersession

This Stage 3.4A Project Owner instruction directly changes prior approved policy in two areas: (1) S3D-03 / Stage 3.2 restricted PRO to communication-only and denied review/decision access; the new directive expressly grants PRO parish-scoped queue, ordinary detail, and independent approve/reject authority. The change is limited to those ordinary review responsibilities; PRO remains excluded from consent evidence, safeguarding, audit, provisioning, and unrelated PII. (2) Stage 3.2B denied Technical Director platform infrastructure access by title; Stage 3.4A now makes the Technical Director the sole governance authority over the CYON Connect Supabase account. This is an explicit policy supersession, but current dashboard ownership is not technically verified and no credentials or service-role access are granted by this documentation. The President's subordinate permission provisioning authority is also a new explicit delegation below the unchanged Technical Director apex. The latest Project Owner instruction supplies the needed clarification; historical decisions remain intact and are not silently rewritten.

The follow-up Project Owner clarification confirms that S3D-03's exclusion of sacramental/sensitive application fields remains in force for PRO. Stage 3.4A's ordinary-detail and independent decision authority does not override it. Keep PRO's projection to minimum nonsensitive review data; no route or override is invented. This resolves the policy conflict, though the narrower view may limit PRO's ability to decide some cases.

### Review, detail, and decisions

Secretary, President, and PRO each have parish-scoped review queue and ordinary application detail access. Each may independently approve or reject; there is no two-person approval requirement. Rejection requires a non-empty reason; approval comments are optional. Every decision records application, decision, reviewer, timestamp, parish, and optional comment. Historical decisions cannot be overwritten; correction/reversal must preserve history. This is policy, not runtime implementation.

Ordinary details exclude separately protected consent evidence, safeguarding information, and audit history. The technical catalog reuses candidate spellings `membership_application.queue.read`, `membership_application.details.read`, `.approve`, and `.reject`. Distinct evidence/safeguarding/audit permissions are specified in `docs/architecture/MEMBERSHIP_REVIEW_AUTHORIZATION_POLICY.md`.

### Executive provisioning hierarchy

Technical Director is the canonical title; Technical Admin is the same position's legacy/technical designation. The Project Owner is the Technical Director and apex executive role/permission authority. The President has subordinate authority to provision/revoke approved permissions for other executives within the approved target-role ceiling. The President cannot self-grant, exceed the President's own approved level, alter/revoke TD authority, or change Supabase ownership. The Technical Director may revoke the President's provisioning authority. The Secretary and PRO receive no provisioning authority by virtue of review permissions.

The Project Owner also confirms the Technical Director is the sole governance authority over the CYON Connect Supabase account. This is an owner-provided governance statement; Stage 3.4A did not inspect hosted project ownership metadata or change account ownership. This specifically supersedes earlier Stage 3.2B wording that the Technical Director had no platform infrastructure authority, but only for governance authority over the account. It does not assert current provider ownership metadata, grant a service-role credential, or give `PLATFORM_ADMIN` account ownership. Application permissions, Supabase ownership, platform administration, and executive appointment remain separate.

### Technical Director bootstrap

Option A is approved: a controlled, one-time, server-side administrative bootstrap links a separately verified existing Auth identity to the approved Technical Director appointment and records only its approved scoped grants. No Auth identity value or account is present in repository evidence. The bootstrap design prevents ordinary self-assignment, client-supplied identity, repeated bootstrap, and accidental replacement, and specifies failure/recovery behavior. No bootstrap is executed.

### Contingency, handover, audit and protected data

- TD may pre-authorize, activate, scope, time-bound, renew, or revoke limited PLATFORM_ADMIN executive permission-provisioning contingency. PLATFORM_ADMIN cannot self-activate, renew, extend, grant itself, obtain ownership, change TD authority, or access application/sensitive data. Expiry automatically disables it. This is not standing access.
- Handover: TD manages the process; predecessor permissions are revoked and verified before successor identity/appointment verification and provisioning. No automatic expiry or successor inheritance is created.
- Relevant CYON audit history is read-only and restricted to TD and President; it includes role/grant changes, application decisions, reviewer/time, contingency events, and handover. Business review history remains a distinct record from security audit.
- Safeguarding access is TD and President only, scoped/purpose-limited/audited. Sensitive consent evidence is TD, President, and Secretary only, separately scoped/purpose-limited/audited. PRO and PLATFORM_ADMIN have neither access.

## Authority matrix

`ALLOW` is a policy assignment, not proof of a live account grant.

| Capability                                        | Technical Director                                    | President                   | Secretary | PRO                                 | PLATFORM_ADMIN                          |
| ------------------------------------------------- | ----------------------------------------------------- | --------------------------- | --------- | ----------------------------------- | --------------------------------------- |
| Assign/revoke executive position                  | ALLOW — apex                                          | DENY                        | DENY      | DENY                                | DENY                                    |
| Provision/revoke permissions for other executives | ALLOW — apex                                          | ALLOW — subordinate ceiling | DENY      | DENY                                | Conditional — active TD delegation only |
| Review queue                                      | No automatic application grant                        | ALLOW                       | ALLOW     | ALLOW                               | DENY                                    |
| Ordinary detail                                   | No automatic application grant                        | ALLOW                       | ALLOW     | ALLOW — minimum nonsensitive fields | DENY                                    |
| Approve/reject independently                      | No automatic authority                                | ALLOW                       | ALLOW     | ALLOW                               | DENY                                    |
| Consent evidence                                  | ALLOW                                                 | ALLOW                       | ALLOW     | DENY                                | DENY                                    |
| Safeguarding information                          | ALLOW                                                 | ALLOW                       | DENY      | DENY                                | DENY                                    |
| Audit history, read-only                          | ALLOW                                                 | ALLOW                       | DENY      | DENY                                | DENY                                    |
| Activate contingency                              | ALLOW                                                 | DENY                        | DENY      | DENY                                | Cannot self-activate                    |
| Supabase ownership                                | Sole governance authority; technical state unverified | DENY                        | DENY      | DENY                                | DENY                                    |

Ordinary review access for TD is not inferred from provisioning authority. If TD application access is needed beyond the explicitly approved sensitive/audit categories, an independent grant mechanism must be resolved; self-grant is not authorized. PLATFORM_ADMIN does not gain data access under its provisioning contingency.

## Authorization and RLS design

The evaluator must verify Auth identity server-side, active application account, executive appointment/role, explicit action permission, exact persisted parish ID/type, active grant/delegation and expiry/revocation, target scope, and field projection. Unclear/missing states deny. The system must enforce server-side and in RLS/controlled functions, with separate ordinary-detail, consent, safeguarding, audit, and provisioning paths. No broad authenticated policies; no browser service-role credentials; service-role bypass is never authorization. See the policy design for function-owner, search-path, least-privilege, and audit requirements.

## Remaining technical dependencies

- Verify actual Technical Director Auth identity and account linkage; no UUID/email is documented.
- Confirm actual Supabase project owner metadata and authorized administrative operator; the owner statement is not technical verification.
- Resolve actual seeded parish UUID from a verified database because repository seed uses generated UUID.
- Implement one-time bootstrap, assignment/grant/delegation persistence, grantor ceilings, immutable history, evaluator, and RLS in separately authorized implementation work.
- Implement a minimum nonsensitive PRO detail projection that preserves the confirmed S3D-03 exclusion for sacramental/sensitive fields; no override/routing behavior is authorized.
- Resolve minimum consent-gate status projection visible to PRO without evidence exposure; approval must always fail closed if consent is missing/invalid.
- Define physical data classification, technical storage/evidence reference, retention, and denial logging within their applicable approved policy boundaries.
- Test session disable/revocation, transaction races, Supabase managed roles/RLS, and all listed threat cases in authorized implementation/security stages.

## Artifacts and reconciliation

Created:

- `docs/planning/SPRINT_3_STAGE_3_4A_OWNER_APPROVED_AUTHORIZATION_POLICY.md`
- `docs/architecture/MEMBERSHIP_REVIEW_AUTHORIZATION_POLICY.md`
- `docs/architecture/TECHNICAL_DIRECTOR_IDENTITY_BOOTSTRAP.md`
- `docs/architecture/PLATFORM_ADMIN_CONTINGENCY_AUTHORITY.md`
- `docs/security/MEMBERSHIP_REVIEW_AUTHORIZATION_THREAT_MODEL.md`
- `docs/planning/SPRINT_3_STAGE_3_4A_AUTHORIZATION_POLICY_DESIGN_REPORT.md`

Updated:

- `docs/architecture/ERD_PARISH_AUTHORIZATION.md`
- `docs/architecture/MEMBERSHIP_REVIEW_RBAC_ARCHITECTURE.md`
- `docs/architecture/PARISH_SCOPED_AUTHORIZATION_ARCHITECTURE.md`
- `docs/architecture/ARCHITECTURE_DECISIONS.md`
- `docs/planning/STAGE_3_OWNER_APPROVED_REQUIREMENTS.md`
- `docs/planning/SPRINT_3_STAGE_3_3_AUTHORIZATION_ARCHITECTURE_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4_REVIEW_QUEUE_IMPLEMENTATION_REPORT.md`
- `docs/planning/OPEN_DECISIONS.md`
- `docs/planning/REQUIREMENTS_TRACEABILITY.md`
- `docs/planning/SPRINT_ROADMAP.md`

Stage 3.2B/3.3 reports remain historical; the new owner decisions supersede conflicting policy only where specified, without rewriting historical assessments. ADR-007 remains unapproved for broad/descendant scope. No requirement IDs are added. Open technical prerequisites remain in `docs/planning/OPEN_DECISIONS.md`.

## Verification

Documentation consistency review only. No application or database tests were run, and no runtime authorization or RLS claim is made. `git diff --check`, focused Markdown formatting checks, and source/migration/test change inspection are reported after edits.

## KILL-CRITIC

The proposed policy separates governance, permissions, account identity, data classes, parish scope, platform ownership, and temporary delegation. It prevents President escalation over the Technical Director; limits PLATFORM_ADMIN to an activated provisioning interval; separates ordinary details from consent/safeguarding/audit; requires rejection reasons and append-only outcomes; and denies self-grant and missing scope. No critical design contradiction remains. Technical bootstrap, actual parish UUID, managed Supabase behavior, and PRO's minimal consent-gate projection must be verified/settled before implementation. Stage 3.4 is not started and the Stage 3.4A hard stop applies.

**KILL-CRITIC: CONDITIONAL PASS — verify Technical Director Auth linkage and generated parish UUID; resolve PRO consent-gate projection before Stage 3.4 implementation**
