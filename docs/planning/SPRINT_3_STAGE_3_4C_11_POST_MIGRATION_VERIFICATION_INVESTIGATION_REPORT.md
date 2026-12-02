# Stage 3.4C.11 — Post-migration verification investigation and remediation

**Status:** PARTIAL — aggregate hosted output establishes an incomplete target state, but row-level cause and Vault/security readiness still require read-only hosted diagnostics.  
**Target:** `cyon-connect-security-test` / `crfcglxcsnmeovnipnko`  
**Approved identity:** `5cb21e18-b2db-4729-a981-d080b52f936c` / `nwankwolinus9@gmail.com`  
**Parish:** `3f1937e0-5f82-44d9-b919-7189649763b2`

## 1. Evidence and limits

The owner reports that `supabase db push --linked` applied 11 migrations and `supabase migration list --linked` then showed 24 local/24 remote, zero pending and zero unmatched. This is recorded as **owner-reported hosted evidence**, not independently checked by this agent. The only subsequent database output supplied is the five-boolean aggregate from `TD_POST_MIGRATION_READ_ONLY_VERIFICATION.sql`.

I attempted read-only Supabase project listing using the local CLI. Inside the sandbox the CLI could not write its telemetry file under `C:\Users\DELL\.supabase` (`EPERM`). Retrying outside the sandbox failed with `ProjectsListNetworkError` / HTTP transport error to `https://api.supabase.com/v1/projects`. No hosted SQL was executed and no hosted row-level evidence was obtained.

## 2. Root cause analysis of the returned assertions

The aggregate query's `target` CTE selects `public.user_accounts` rows by the fixed Auth UID only. Therefore `exactly_one_account = false` proves the query saw a target-account cardinality other than one. It does **not**, by itself, distinguish zero rows from multiple rows. The local foundation has a unique Auth-user linkage constraint, and no local migration removes it; nevertheless, the actual hosted constraint was not re-read after deployment, so this report does not claim a directly observed zero-row count.

The appointment CTE joins to that target-account CTE, so `exactly_one_active_td_appointment = false` can be a downstream consequence of no matching target account. The grant CTE joins through the appointment; its false results can likewise follow from the absent join path. These aggregate booleans do not reveal whether there is a TD appointment for a different account, wrong parish, duplicate/expired/revoked grants, or other orphan/conflicting state. The separate row-level diagnostics added for this purpose expose these possibilities without writes.

`no_unapproved_live_grants = true` in the prior version was vacuously true when there were no joined live grants. That is a verification presentation defect: it could be misread as positive ceiling evidence without an actual grant set. The final read-back now requires one active appointment and exactly eight live grants before that “no unapproved” assertion can be true, and its header states it is a **post-activation** check. This does not alter authorization or grant data.

The supplied output is consistent with the owner workflow not having run yet: migration deployment alone intentionally creates neither account nor appointment nor grants. However, no row-level state or operation history was supplied, so “not yet activated” is not declared the verified root cause. The diagnostic SQL below is the required discriminating evidence.

## 3. Local implementation trace

- `20261201090000_non_member_executive_identity.sql` adds non-member classification and the dedicated non-member provisioning/activation RPCs. Its constraints require `member_id IS NULL` for `non_member_executive`.
- `20261201100000_owner_authorized_td_activation.sql` defines `public.activate_initial_technical_director_as_owner(uuid,text,uuid)`. In a single database transaction it verifies the fixed owner/target, project, Auth confirmation and parish; provisions an account only if absent; activates a pending eligible account; then performs the existing Vault/HMAC TD bootstrap. Bootstrap creates one appointment, the eight fixed grants, state/operation, authority history and audit evidence. Its already-active path verifies existing appointment, grants, consumed state and bootstrap operation before returning idempotently.
- `public.verify_initial_technical_director_owner_activation(uuid,text)` returns a row only through joins to the subject, account, active TD appointment and bootstrap state; it also reports the grant list and provenance booleans. This is not an activation function.
- The server adapter calls those two RPCs and only reports `verified` after read-back checks fixed UID/email/project/parish, account type/status/member-null shape, TD position, consumed bootstrap, all histories/audit and exact eight permissions.
- Synthetic local tests cover no Vault material rollback, correct end-to-end provisioning/activation/bootstrap, idempotent retry, exact permission set, no member, no PLATFORM_ADMIN, and denial of direct authenticated RPC invocation.

No local migration defect or RPC implementation defect was demonstrated by the supplied aggregate. No forward migration is justified from current evidence.

## 4. Identity confirmation

The active local owner configuration and fixed-subject migration seed use the approved email exactly:

```text
Approved email: nwankwolinus9@gmail.com
Incorrect email rejected: nwankwolin9@gmail.com
```

Repository search in the active owner implementation and subject migration found the approved string and no use of the incorrect address. The earlier hosted Auth query supplied in Stage 3.4C.10 reported the expected UID, approved email, confirmation and unbanned state as true; this was not freshly queried in Stage 3.4C.11. Do not change hosted identity or email.

## 5. Artifacts changed

- `docs/runbooks/TD_POST_MIGRATION_DIAGNOSTICS.sql` — added independent read-only result sets for Auth, target account, constraints/indexes, owner/parish binding, all TD appointments, all grants including expired/revoked, permission definitions/ceiling, provisioning history, bootstrap state/operations, authority/audit history, PLATFORM_ADMIN exclusion, RPC owner/security/ACL, private RLS/grants, and Vault booleans only.
- `docs/runbooks/TD_POST_MIGRATION_READ_ONLY_VERIFICATION.sql` — clarified that it is post-activation, explains why migration deployment alone should not pass, and removes the vacuous success on the no-unapproved-grants assertion.
- `docs/runbooks/TD_MANUAL_HOSTED_DEPLOYMENT.md` — directs operators to diagnostics after migration deployment but before activation, and reserves final assertions for after owner workflow success.
- This investigation report.

No migration, schema, security policy, Auth record, account, appointment, grant, Vault secret, or hosted data was changed. No activation was invoked.

## 6. Diagnostic SQL interpretation and next action

Run `docs/runbooks/TD_POST_MIGRATION_DIAGNOSTICS.sql` in the Dashboard SQL Editor for the exact project ref. Its result sets are independent and read-only. Verify the Auth check first. Then inspect:

1. Target account result: one row with the required account type/status/member linkage, or zero/multiple/conflicting rows.
2. All TD appointments and their scope/account linkage, not just appointments reached by target UID joins.
3. All grants, including revoked and expired rows, for all TD appointments.
4. Provisioning, bootstrap operation/state, authority and owner audit rows.
5. Function owner/search path/SECURITY DEFINER/EXECUTE grants, private schema/table privileges and RLS.
6. Vault `secret_exists`, and if supported, the boolean-only structure/project/key-length checks. Never return the key or decrypted value.

If there is exactly one eligible target account and no conflicting/replayed bootstrap state, but no TD appointment/bootstrap operation, and all security/Vault prerequisites pass, the next operation is the owner confirming the existing deployed `/technical-director/activate` workflow. Do not call an RPC from SQL Editor. If there is a conflicting account, appointment, consumed state, incomplete history, or any security/Vault discrepancy, stop and reconcile that evidence before any owner activation. Do not repair with SQL mutations.

The previous scalar output cannot prove these latter conditions, so the stage is not yet ready to authorize the next operation.

## 7. Validation

- `npx vitest run tests/td-activation/owner-activation.test.ts tests/td-activation/supabase-owner-activation.test.ts tests/td-activation/activation-route.test.ts --pool=threads --maxWorkers=1 --minWorkers=1` — passed, 3 files / 21 tests.
- `npx vitest run tests/database/td-owner-activation.test.ts --pool=threads --maxWorkers=1 --minWorkers=1` — blocked by Node fatal process out-of-memory before test results.
- `npx vitest run tests/database/canonical-parish-identity.test.ts --pool=threads --maxWorkers=1 --minWorkers=1` — blocked by the same fatal process out-of-memory.
- Full test suite in the previous stage-10 run also terminated with Node out-of-memory after one database test file; it was not repeated in this stage.
- Supabase project CLI read — failed because of sandboxed telemetry write, then external API transport error after escalation. No successful hosted catalog/read query.
- SQL changes are SELECT-only. Static check found no top-level write statements. PostgreSQL did not parse/execute these files in this environment.

## 8. KILL-CRITIC and status

The prior aggregate is insufficient to distinguish absent account from duplicate linkage or to identify appointment/grant conflicts. Its no-extra-grants result was vacuous; that false assurance was corrected. The activation RPC is transactionally designed to provision/activate/bootstrap together and synthetic unit coverage passed. Hosted function behavior, row state, RLS/ACL and Vault contract still require the supplied diagnostic read-back.

```text
Hosted database changes: NONE
TD account activation: NOT PERFORMED
TD permission grants: NOT PERFORMED
```

**KILL-CRITIC: CONDITIONAL PASS — run the row-level hosted diagnostics and reconcile their results before controlled owner activation.**
