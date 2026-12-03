# PLATFORM_ADMIN Contingency Authority

**Status:** Owner-approved activation model; design only. No delegation has been provisioned or activated.

## Authority boundary

The Technical Director remains the sole governance authority for the CYON Connect Supabase account and the apex executive permission authority. The Technical Director may pre-authorize limited permission-provisioning contingency for a specifically identified PLATFORM_ADMIN account. The President's delegated provisioning authority remains subordinate and does not alter this platform contingency hierarchy.

PLATFORM_ADMIN is not an executive appointment and does not automatically provide membership application, consent evidence, safeguarding, audit, Storage, or business data access. It cannot acquire Supabase ownership or revoke/change TD apex authority. Existing `authorization_private.platform_role_assignments` are platform admin structures, not this contingency record. Actual platform ownership and identities are not technically verified here.

## Lifecycle

`TD pre-authorizes → TD activates a named eligible PLATFORM_ADMIN identity → active fixed interval/scope → expiry or TD revocation → explicit TD renewal if needed`

The Technical Director sets every activation's start time, expiry, parish scope, permitted provisioning action set, target-role ceiling, activation reason/reference, and named platform identity. No default duration is invented. The record retains pre-authorizer, activator, activation time, scope, grant ceiling, expiry, renewal (new explicit interval), revocation actor/time/reason, and immutable history.

Only the Technical Director may activate, specify/extend the interval, renew, or revoke this delegation. PLATFORM_ADMIN cannot activate itself, extend or renew itself, change its ceiling/scope, grant to itself, grant above the approved role-policy ceiling, or alter TD authority/ownership. The President cannot activate or extend it. A delegated platform administrator can provision/revoke only other executives' approved permissions within the live interval, action allowlist, scope, and grantor ceiling. Delegation does not confer executive role assignment.

## Enforcement and expiry

Each provisioning operation re-verifies the platform identity and current delegation in the same transaction as the change. Require `now()` within `[starts_at, expires_at)`, no revocation, an allowed action, exact parish, an eligible other-executive target, and no escalation above the target-role matrix. Serialize activation/revocation/expiry against concurrent actions. At expiry or revocation, new actions deny automatically; do not trust cached JWT claims. Missing, ambiguous, clock-invalid, stale, or scope-mismatched delegation denies.

No delegated operation can query applicant records or read consent/safeguarding/audit data. Privileged credentials remain server-side and are not the delegation mechanism. No browser endpoint may activate/extend the delegation.

## Audit and failure behavior

Append events for pre-authorization, activation, each delegated permission grant/revocation, denial, expiry, explicit renewal, and TD revocation. Include authenticated actor, target, exact action/scope, delegation reference, timestamp, outcome, and minimal reason/evidence reference. Successful changes and required audit write atomically. If authority evidence or audit persistence fails, the provisioning transaction denies/rolls back. Audit read remains separately restricted to Technical Director and President.

## Implementation requirements

Use a delegation record and evaluator separate from platform-admin role assignments, a fixed provisioning function/operation, time-window enforcement, immutable history, concurrency control, and negative tests for self-activation/renewal, out-of-window use, cross-parish scope, over-ceiling grant, and data access. Verify managed Supabase role behavior through authorized evidence. Stage 3.4A makes no schema, policy, grant, or setting changes.
