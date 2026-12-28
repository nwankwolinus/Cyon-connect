# Sprint 3 — RBAC and Executive Administration Implementation Plan

**Status:** Prepared from the next listed roadmap scope; implementation not started.  
**Roadmap status:** Proposed, not stakeholder-approved.  
**Date:** 24 November 2026

## 1. Scope

The existing roadmap lists Sprint 3 as **RBAC and executive administration hardening** with explicit assignments, time-bounded permissions, and deny-by-default tests. This plan stays within that scope and does not add unrelated executive features.

The membership owner baseline defines these boundaries:

- Secretary and President receive applicant-information access only through explicit parish-scoped grants; Secretary handles routine review, and President decides escalated/disputed cases.
- PRO access is communication-only and must not return full application or sacramental data.
- Parish Priest authorizes grants and revocations.
- Technical administrators implement the system but do not receive applicant access automatically and cannot self-grant.
- `PLATFORM_ADMIN` does not imply membership, reviewer, applicant-data, or audit-reader permissions.

## 2. Entry prerequisites

- A sprint-level approval/re-baseline, because the current roadmap explicitly remains proposed.
- The verified Auth identity representing the Parish Priest grant authority, plus the controlled first-authority bootstrap procedure. Do not substitute platform-admin authority or seed an assumed person.
- A verified development database connection and an approved migration execution window before hosted development migration; production reference `bpooqfgadtbyeduapwyi` is excluded.
- Preserve the current default-off review feature flag and do not provision reviewer assignments until the grant workflow is enforced.
- Keep applicant intake, cleanup, retention enforcement, photo deletion, and production deployment disabled until their separate acceptance conditions are satisfied.

## 3. Implementation slices

1. **Permission catalog and scope contract** — define action codes, target resource scopes, expiry semantics, delegation rules, and role response profiles from the owner-approved boundaries. Keep unknown actions denied.
2. **Grant authority and assignment lifecycle** — add immutable grant/revoke events; permit the verified Parish Priest authority to issue/revoke scoped, time-bound assignments; prevent self-grant, escalation, duplicate active grants, and post-revocation use. No technical-admin applicant-data permission.
3. **Server and database enforcement** — bind actor identity to verified Auth session; enforce current assignment, permission, scope, expiry, and application state in every protected operation; keep direct DML and browser-role access denied.
4. **Role-shaped applicant access** — require separate full-read and communication-only contracts; exclude DOB from all authority views; prevent bulk export; audit sensitive-record access without sensitive values.
5. **Administration surface** — implement only the grant/revoke and assignment-inspection UI/API necessary for the approved authority. Do not expose applicant records through the assignment interface.
6. **Verification and hostile review** — unit, database, route, cross-parish, expiry, revoked-session, no-self-grant, role-matrix, PII-shaping, audit-failure, and time-bound grant tests; local KILL-CRITIC; then development-hosted parity after the target connection is verified.

## 4. Dependencies and limits

Sprint 2 now supplies `membership_private.membership_reviewer_assignments`, its immutable append-only assignment history, the scoped review RPCs, and a full-read permission boundary. There are no assignments and no grant/revoke endpoint. Sprint 3 must integrate these artifacts rather than create a second assignment model.

Member records currently contain no profile fields or approved duplicate comparison dataset. Do not implement a matcher or infer unique person identity from foreign keys. DOB remains outside review APIs; the missing KMS implementation and verified guardian-consent method remain prerequisites for accepting the affected data. The professional privacy assessment and category retention evidence remain operational deployment requirements.

## 5. First implementation stage decision

The technical prerequisites are not yet all satisfied: no Sprint 3 approval/re-baseline is recorded in the existing roadmap, and no Parish Priest Auth identity or initial-authority bootstrap is configured. This plan is prepared, but no Sprint 3 code or reviewer grants are started by this report.
