# Sprint 3 Stage 3.1A — Baseline Reconciliation & Decision Closure

**Date:** 25 November 2026  
**Stage type:** Planning and documentation only  
**Repository:** `development`, baseline `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`  
**Status:** Decisions recorded; no application, database, test, or hosted implementation changed.

## 1. Purpose and scope

This record closes the discrepancies found in [Sprint 3 Stage 3.1](SPRINT_3_STAGE_3_1_BASELINE_ASSESSMENT.md). It establishes the current age policy and Sprint 3 planning baseline, identifies the preserved RBAC proposal's status, and maps decisions to future implementation and verification. It does not implement the decisions or assert deployment, operational readiness, or acceptance.

The existing Stage 3.1 assessment remains intact as the historical read-only report. Its conditional findings about the then-current age/sprint mismatch are superseded by the decisions in this document and the updated controlling planning documents. The untracked [SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md](SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md) remains user-owned and unchanged.

## 2. Decisions closed

### Age eligibility

The Technical Director's explicit Stage 3.1A direction establishes the current working rule:

| Age at the applicable application date | Current policy                                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Under 16                               | Ineligible under the age rule.                                                                  |
| 16–17                                  | Eligible to apply, subject to applicable guidance consent.                                      |
| 18 and above                           | Eligible with no maximum age. An applicant must not be rejected solely for being older than 40. |

Retain exact birthday comparison on the relevant application date. This decision supersedes only the maximum-age portion of the prior S3D-05 rule; it does not remove DOB confidentiality or other age-handling controls.

### Guidance consent

For applicants aged 16–17, the application must capture whether required consent has been provided and associate that consent status/record with the relevant application. It must be reviewable and verifiable during application review, access-protected, and auditable. Approval must fail closed while required consent is missing or invalid.

The prior requirements document records parent/legal guardian consent at a high level. Stage 3.1A does not expand or independently determine who is legally or organizationally authorized. Confirm the consent provider against authoritative CYON/parish safeguarding requirements before implementation. The exact verification procedure, evidence format, any additional safeguarding documents, and consent-data retention details not already covered by an approved schedule remain open. Do not infer them.

### Sprint 3 scope and sequence

Sprint 3 is **Membership Application Review**. The approved working sequence is:

1. **Stage 3.1 — Read-only Inspection & Baseline Assessment:** complete.
2. **Stage 3.1A — Baseline Reconciliation & Decision Closure:** this stage.
3. **Stage 3.2 — RBAC & Membership Review Authority Design.**
4. **Stage 3.3 — Parish Scope & Authorization Architecture.**
5. **Stage 3.4 — Review Queue & Protected Application Detail Access.**
6. **Stage 3.5 — Review Decisions, Business History & Security Audit.**
7. **Stage 3.6 — Staff-Facing Review Interface.**
8. **Stage 3.7 — Security, Concurrency & Database Testing.**
9. **Stage 3.8 — KILL-CRITIC, Corrections & Final Verification.**

RBAC/reviewer-authority design must precede any staff queue, protected reviewer access, or review decision implementation. The sequence does not authorize operational activation or change the existing applicant workflow.

Secretary routine review and President oversight/escalation remain previously recorded policy/design inputs. Stage 3.2 must validate the precise authority model, actors, actions, scope, and lifecycle before implementation. Exact permission identifiers and their enforcement are not established by this decision. Other executive titles do not imply review access, and `PLATFORM_ADMIN` does not automatically confer membership-review authority.

## 3. Existing RBAC plan reconciliation

The original untracked plan is preserved and was not made authoritative by being present in the repository. It was inspected but not intentionally changed; its untracked status remains.

| Plan content                                                                                                                                                                                   | Disposition                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Default deny; explicit action and parish scope; server/database enforcement; no implied `PLATFORM_ADMIN` applicant access; separate communication-only access; revocation and negative testing | Useful proposal inputs, consistent in direction with existing lifecycle privacy/security boundaries. Validate and detail them in Stage 3.2/3.3. They are not proof of implementation.                                                            |
| Secretary and President boundaries                                                                                                                                                             | Prior lifecycle direction identifies Secretary routine review and President oversight/final escalated or disputed authority. The plan may be used as a design input, but Stage 3.2 must validate and formalize precise actor/action/scope rules. |
| Parish Priest as grant/revocation authority; a verified authority identity/bootstrap                                                                                                           | Proposed in the plan, not confirmed as an implemented or provisioned authority in the baseline. Keep the exact identity and controlled grant path open for Stage 3.2. Do not use `PLATFORM_ADMIN` as a substitute.                               |
| Time-bounded assignments, permission catalog, API/UI slices and detailed role response profiles                                                                                                | Proposed mechanisms. Select only after Stage 3.2 requirements and Stage 3.3 authorization architecture; no permission IDs are approved here.                                                                                                     |
| “Sprint 3 — RBAC and Executive Administration” as its scope                                                                                                                                    | Superseded by the current Sprint 3 Membership Application Review scope and sequence. The document remains an older proposal, not a competing roadmap.                                                                                            |
| Claim that Sprint 2 supplied reviewer assignments, append-only assignment history, scoped review RPCs and a full-read permission boundary                                                      | Contradicted by the Stage 3.1 repository evidence. The inspected baseline contains no reviewer assignment migration, review RPC, staff review route or review decision service. Do not rely on this claim.                                       |
| Prerequisite that no Sprint 3 re-baseline/approval exists                                                                                                                                      | Superseded by the current Stage 3.1A project direction and this closure record. The Parish Priest identity/bootstrap and hosted prerequisites remain unverified/open.                                                                            |

The plan was not edited. This separate record and the updated roadmap provide the reconciliation while preserving its history and ownership.

## 4. Lifecycle decisions preserved

The current working baseline retains these existing decisions: applications remain durable records distinct from members and Auth accounts; no member is created before authorized approval; existing-member association requires authorized review; similarity alone is insufficient; unresolved/insufficient potential matches block approval and identity creation; rejection is an application outcome and resubmission is a new linked application preserving history; review decisions are attributable and timestamped; personal information is minimized; approval/member association/history/required audit are atomic where they share a PostgreSQL transaction; account activation remains separate; business history is append-only and distinct from security audit; stale-state protection and operation-scoped idempotency are required; and RLS plus server authorization remain default deny.

No matching algorithm, evidence source, permission identifier, escalation threshold, reviewer assignment mechanics, identity merge, or account-activation rule is introduced here.

## 5. Documents reconciled

| File                                                                  | Change                                                                                                                                                                      |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/planning/SPRINT_ROADMAP.md`                                     | Rebased Sprint 3 to Membership Application Review and added the complete Stage 3.1–3.8 working sequence. Other sprint allocations remain proposed.                          |
| `docs/planning/STAGE_3_OWNER_APPROVED_REQUIREMENTS.md`                | Preserved original S3D-05 text and added §20 with the Technical Director's no-maximum amendment, consent requirements, open safeguarding details and implementation status. |
| `docs/planning/STAGE_3_APPLICATION_SUBMISSION_REQUIREMENTS.md`        | Updated applicable age/consent acceptance language and made current local implementation mismatch explicit.                                                                 |
| `docs/planning/STAGE_3_APPLICATION_SUBMISSION_IMPLEMENTATION_PLAN.md` | Added a Stage 3.1A policy correction distinguishing the former code/policy snapshot from current policy.                                                                    |
| `docs/planning/MEMBERSHIP_LIFECYCLE_CONTRACT_SPEC.md`                 | Marked MLD-16 age language historical and aligned the operative Stage 3 summary with the current amendment.                                                                 |
| `docs/planning/MEMBERSHIP_LIFECYCLE_DECISION_RESOLUTION.md`           | Preserved historical MLD/S3D decisions and appended the Stage 3.1A age-policy update.                                                                                       |
| `docs/planning/OPEN_DECISIONS.md`                                     | Removed age threshold selection from open future decisions; retained the safeguarding-provider/process questions as open.                                                   |
| `docs/planning/REQUIREMENTS_TRACEABILITY.md`                          | Added an addendum mapping existing S3D-05/S3D-05B and existing review/security/audit references to later stages and verification. No new requirement IDs were created.      |
| `docs/architecture/APPLICANT_AUTHENTICATION_SPEC.md`                  | Distinguished current 16–40 implementation behavior from the new no-maximum policy and recorded missing consent flow.                                                       |
| `docs/architecture/MEMBERSHIP_APPLICATION_DATA_MODEL.md`              | Updated policy summary and identified the remaining age/consent implementation gap.                                                                                         |
| `docs/planning/SPRINT_3_STAGE_3_1A_DECISION_CLOSURE.md`               | New controlled reconciliation and decision record.                                                                                                                          |

The original [Stage 3.1 baseline report](SPRINT_3_STAGE_3_1_BASELINE_ASSESSMENT.md), the untracked RBAC proposal, all application source, migrations and tests were left unchanged. No ADR was added or edited: the existing ADRs do not contain the age policy or Sprint 3 stage sequence, and this stage selects no technical authorization architecture. The planning decision belongs in the controlling requirements, roadmap, traceability and this closure record.

## 6. Traceability and future verification

No requirement identifier was invented. Existing references are used as follows:

| Existing requirement/policy reference                                     | Decision and future implementation stage                                                                                    | Required verification                                                                                                                                                                                          |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `S3D-05`                                                                  | Minimum age 16, no maximum; exact birthday calculation. Policy is established; application code remains unchanged.          | Before operational acceptance, verify below-16 rejection, exact 16/18 birthdays, age 40/41, and substantially older applicants. The current implementation and tests still enforce an age-40 cap.              |
| `S3D-05B`                                                                 | Ages 16–17 may apply subject to application-linked, reviewable consent; no approval if required consent is missing/invalid. | Confirm provider/process/evidence through authoritative safeguarding requirements. Later submission/review work must test linkage, authorization to review, missing/invalid consent denial, audit and privacy. |
| `FR-MEM-004`, `FR-MEMA-001–004`, `FR-SEC-002`, `FR-SEC-008`, `FR-SEC-010` | Review authority and access contract in Stage 3.2; enforceable parish scope in Stage 3.3.                                   | Verify server-side actor/action/scope/expiry/revocation checks and denied cross-scope access before queue/detail/decision implementation.                                                                      |
| `FR-PRI-003–005`, `FR-AUD-001–004`                                        | Privacy shaping and audit design in Stages 3.2–3.5.                                                                         | Verify data minimization, restricted access, sensitive-value exclusion, atomic successful audit, and separately reliable denied-attempt handling.                                                              |

Later implementation must retain application/member/Auth separation, match-resolution gate, append-only business history, stale-state/idempotency protection, transactional approval/member association, and separate account activation. Those are acceptance boundaries, not proof of current implementation.

## 7. Open policy questions and dependencies

- Confirm against authoritative CYON/parish safeguarding requirements who may provide the guidance consent and what verification process is acceptable. The prior S3D-05B text mentions parent/legal guardian consent, but the source establishing the safeguarding authority and process was not located in this repository.
- Confirm what minimal evidence, if any, is retained, the consent record’s privacy/access rules, any correction/withdrawal handling, and applicable approved retention schedule. Do not invent documentary evidence requirements.
- Stage 3.2 must establish precise review authority, grant/revocation authority, action names, scope, eligibility, assignment duration, officer departure/change behavior, escalation/dispute handling, and audit-reader separation. Existing titles are not permissions.
- Stage 3.3 must specify parish-scope enforcement and relationship between RLS and explicit server-side authorization.
- The local age implementation still rejects ages above 40 and blocks ages 16–17 without a consent path. This document-only stage did not fix source or tests. Plan the correction before accepting the revised policy as implemented or enabling affected intake.
- Previously identified professional privacy assessment, KMS/security assessment/configuration, retention schedule and hosted configuration evidence remain distinct deployment dependencies. This stage did not verify or alter them.

## 8. Verification and scope boundary

Documentation consistency checks performed by inspection:

- Current operative age rule is stated as minimum 16/no maximum; 16–17 consent is separate from age eligibility and blocks approval when missing/invalid.
- Consent provider, process and evidence format remain explicitly unresolved pending authoritative safeguarding material.
- The tracked roadmap consistently names Sprint 3 Membership Application Review and sequences authority design before protected review implementation.
- The untracked RBAC plan remains unchanged and is explicitly treated as proposed, non-authoritative planning with a contradicted implementation claim.
- The Stage 3.1 assessment remains a historical report; no claim is made that its previous age cap/scope mismatch remains unresolved after this record.
- Implementation facts and policy decisions are distinct; the existing age cap and missing consent workflow remain implementation gaps.

No tests, lint, typecheck, build, application quality gates, hosted tests or production checks were run: only planning/documentation changed. The earlier Stage 3.1 test record remains as reported there: the default Vitest run OOMed, and a constrained run showed the membership application migration test file passing 16/16 before the overall run was interrupted. No full-suite pass is claimed.

`npx prettier --check` across the 11 inspected/updated Markdown documents reported formatting warnings for all 11; no broad reformat was applied. The new closure report alone was formatted and `npx prettier --check docs/planning/SPRINT_3_STAGE_3_1A_DECISION_CLOSURE.md` passed. `git diff --check` passed for tracked changes.

No source code, database migration/schema/RLS, test, hosted resource, production resource, feature flag, applicant workflow, cleanup schedule, retention enforcement, or photo deletion behavior was modified. No Git stage, commit, push, deploy or branch change was made.

## 9. KILL-CRITIC

- **Age ambiguity:** closed as policy. No maximum is explicit; exact birthday logic remains. Existing implementation mismatch is stated and not disguised as fixed.
- **Consent/safeguarding invention:** no authority or evidence format was invented. Existing high-level parent/legal guardian wording is preserved and its authoritative source/process confirmation remains open.
- **Sprint scope conflict:** closed in the tracked roadmap and this record. The RBAC plan remains preserved as a proposal and is explicitly subordinated to the current scope decision.
- **Implementation claims:** the plan's claimed Sprint 2 reviewer objects are explicitly contradicted by the verified migration/source inventory; no feature is claimed implemented.
- **Lifecycle/security boundaries:** prior policy remains visible; no reviewer role mapping, permission ID, matching rule, or production access was added.
- **Stage boundary:** no Stage 3.2 or later design/implementation was started.

No unresolved critical planning or scope contradiction remains within Stage 3.1A. Safeguarding details and Stage 3.2 authority decisions are deliberate inputs to the next design stage, not silently assumed facts.

**Stage 3.1A conclusion:** decision closure and documentation reconciliation complete. Wait for explicit user review and approval before Stage 3.2.

## Stage 3.2 clarification — approved grant/revocation authority

**Append-only clarification, 25 November 2026:** S3D-03 in the controlling [Stage 3 owner-approved requirements](STAGE_3_OWNER_APPROVED_REQUIREMENTS.md) explicitly states that the Parish Priest authorizes applicant-access grants and revocations. The Stage 3.1A §3 row that characterized this authority as only proposed was inaccurate. The approved policy authority is the Parish Priest; this does not verify the current holder's identity, appointment, Auth account, bootstrap/issuance path, fallback/succession, or any actual grant. The Stage 3.2 design uses S3D-03 as the policy source and keeps those technical/identity items unresolved. This clarification does not alter any other Stage 3.1A decision or implement authorization.

## Stage 3.2A superseding authority clarification — 25 November 2026

The following Stage 3.1A §3.2 clarification is retained as historical context only and is superseded to the extent it states that the Parish Priest is the current grant/revocation authorizer. The project-owner-provided Stage 3.2A direction makes the Technical Admin / Technical Director apex executive role assignment and authority provisioning authority, including revocation. The Parish Priest's role is provisioned through that structure and does not by itself confer application access or permission grant authority. This does not establish that Technical Admin and Technical Director are the same office, verify a holder/identity, define bootstrap/succession, or implement grants. Current detailed treatment is in [Stage 3.2A decision closure](SPRINT_3_STAGE_3_2A_DECISION_CLOSURE_REPORT.md).
