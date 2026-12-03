# Stage 3.4C.10 — Hosted schema / runbook reconciliation and A1–A7 correction

**Status:** LOCAL RECONCILIATION COMPLETE; HOSTED DEPLOYMENT BLOCKED PENDING CONTROLLED MIGRATION REVIEW  
**Target project:** `crfcglxcsnmeovnipnko` (owner-supplied project name: `cyon-connect-security-test`)  
**Approved TD:** `5cb21e18-b2db-4729-a981-d080b52f936c` / `nwankwolinus9@gmail.com`  
**Parish:** `3f1937e0-5f82-44d9-b919-7189649763b2`

## 1. Scope and evidence

Inspected the actual local 24-file migration chain, the existing manual deployment runbook, the TD read-only verification SQL, the authorization/identity/non-member/owner-activation migration definitions, the Stage 3.4C.8 report, the Stage 3.4C.9 email correction report, the TD bootstrap architecture, owner activation ADR, and open decisions. The current branch is `development`. The pre-existing worktree is extensively dirty with unrelated tracked and untracked work; it was preserved.

The hosted findings in this report are the A1–A7 output supplied by the project owner in the Stage 3.4C.10 request. I did not connect to or query hosted Supabase in this execution. Therefore hosted facts are reported as **owner-supplied snapshot**, not independently verified by this agent. No hosted writes were made.

## 2. A1–A7 findings

- **A1 — Migration history:** supplied snapshot reports 13 versions recorded through `20261117100000` and the 11 later local versions unrecorded. This establishes history status only, not the complete schema state or safe deployability. The runbook now lists all 24 local migrations and separates history evidence from schema evidence.
- **A2 — Auth:** supplied read-only output says expected UID, approved email, confirmation, and not-banned checks are true. It does not establish an application account, project reference by itself, or owner activation.
- **A3 — Account schema:** supplied hosted columns show member-only shape, `member_id NOT NULL`, no `account_type`, and no application account for the UID. This is consistent with `20261201090000_non_member_executive_identity.sql` not being recorded, but partial application/equivalent DDL still needs inspection before deployment.
- **A4 — Private access:** supplied evidence reports platform authorization tables RLS-enabled but not forced; legacy identity audit/state tables without RLS; no direct API role schema/table grants and no policies/triggers in inspected private schemas. These are not reasons to add grants or force RLS. Compare actual post-migration security against each migration, especially the newly introduced TD tables' RLS/revokes and append-only/immutability triggers.
- **A5 — Functions:** supplied inventory reports the PLATFORM_ADMIN bootstrap and legacy member identity RPC, but no TD functions. The legacy functions must not be substituted for TD provisioning/activation/bootstrap.
- **A6 — State and authorization:** supplied evidence reports open `platform_bootstrap_state` and existing platform role/permission objects, but no TD account, bootstrap operation, executive appointment/grant, or target audit. Platform state and its four permissions are a separate model and do not indicate TD readiness.
- **A7 — SQL errors:** the named relations are present in the local intended schema, so their names are not incorrect. `executive_position_permission_ceiling`, appointments, grants, executive history/audit, and TD bootstrap state/operations are created in `20261126100000_executive_authorization_and_consent_verification.sql`; `technical_director_bootstrap_subject` and identity operation history are created in `20261126110000_existing_auth_identity_linking_and_td_target_guard.sql`. Their reported absence is consistent with those migrations not appearing in hosted history. The queries failed because post-migration relations were queried against a pre-migration/partially migrated host.

## 3. Migration-to-schema reconciliation

The full migration matrix is in [`TD_MANUAL_HOSTED_DEPLOYMENT.md`](../runbooks/TD_MANUAL_HOSTED_DEPLOYMENT.md#3-local-migration-reconciliation-matrix). It contains all 24 actual local filenames, purpose, dependency notes, hosted history status from the supplied snapshot, and separate schema evidence. No missing migration is declared safe to apply solely from the history output.

Direct sources of specific missing objects:

| Missing hosted finding                                                     | Local source migration                                                                                                                                  | Intended shape / conclusion                                                                                                                                      |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `authorization_private.executive_position_permission_ceiling`              | `20261126100000_executive_authorization_and_consent_verification.sql`                                                                                   | `(position_code text, permission_code text)`, composite PK, permission-definition FK; seeds the exact eight TD ceiling entries. Correct object and column names. |
| `authorization_private.executive_appointments`                             | `20261126100000_executive_authorization_and_consent_verification.sql`                                                                                   | Parish-scoped appointment, references account and org unit, active uniqueness constraints.                                                                       |
| `authorization_private.executive_permission_grants`                        | `20261126100000_executive_authorization_and_consent_verification.sql`                                                                                   | Appointment-scoped, explicit permission grant/revocation, unique active permission per appointment.                                                              |
| `authorization_private.technical_director_bootstrap_state`                 | `20261126100000_executive_authorization_and_consent_verification.sql`                                                                                   | Singleton, project-bound, one-time replay state. Separate from platform bootstrap state.                                                                         |
| `authorization_private.technical_director_bootstrap_operations`            | `20261126100000_executive_authorization_and_consent_verification.sql`                                                                                   | Unique operation/digest/appointment provenance bound to target, scope and project.                                                                               |
| `authorization_private.executive_authority_history`, `authorization_audit` | `20261126100000_executive_authorization_and_consent_verification.sql`                                                                                   | Append-only authority and authorization evidence.                                                                                                                |
| `identity_private.technical_director_bootstrap_subject`                    | `20261126110000_existing_auth_identity_linking_and_td_target_guard.sql`; owner UID binding added by `20261201100000_owner_authorized_td_activation.sql` | Fixed project/UID/email/parish subject; owner-auth column exists only after owner migration.                                                                     |
| `identity_private.application_identity_provisioning_operations`            | `20261126110000_existing_auth_identity_linking_and_td_target_guard.sql`; non-member shape added by `20261201090000_non_member_executive_identity.sql`   | Initial schema is member-only; account type/member nullability extensions are migration-dependent.                                                               |
| `public.user_accounts.account_type` and nullable `member_id`               | `20261201090000_non_member_executive_identity.sql`                                                                                                      | Adds `non_member_executive` classification and check requiring its `member_id` null; no member creation.                                                         |
| Owner activation and read-back RPCs                                        | `20261201100000_owner_authorized_td_activation.sql`                                                                                                     | Service-only owner wrapper/readback, fixed owner binding, immutable ceiling.                                                                                     |

The canonical parish migration `20261126090000_canonical_ijegun_parish_identity.sql` is data-sensitive: it examines/rebinds foreign-key references and may retire a generated predecessor. Its safe applicability cannot be concluded from the supplied hosted findings. The later migrations also have their own dependency and extension/key requirements; the runbook does not recommend applying all 11 wholesale.

## 4. SQL/runbook corrections

The old `TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql` queried `account_type` on the old hosted account table and directly selected missing TD relations. Those statements could fail with undefined-column/relation errors before completing later verification. It also grouped predeployment inspection and postdeployment assumptions in one file.

Corrections made:

- Replaced that file with **predeployment-only read-only checks**. Account shape uses `information_schema`; baseline account lookup selects only legacy-compatible columns; TD structures are discovered via catalog joins, avoiding dereferences to absent tables. Added a safe parish/FK preflight for the canonical identity migration. Vault checks reveal presence only.
- Added [`TD_POST_MIGRATION_READ_ONLY_VERIFICATION.sql`](../runbooks/TD_POST_MIGRATION_READ_ONLY_VERIFICATION.sql), with actual local post-migration column/table names and no writes. It is explicitly gated on confirming all referenced relations exist.
- Rewrote the manual runbook to show the owner-supplied 13+11 history snapshot; distinguish history from schema; list all 24 migrations and dependencies; classify A1–A7; separate preflight from post-migration verification; and require special data review for canonical parish migration.
- Corrected its previous assertion that hosted state was wholly unverified: the runbook now records the owner's supplied observations while clearly saying they were not independently re-read here.
- Clarified that the A7 ceiling name/columns are valid local definitions, and the error is premature query timing for the supplied host. It must not be replaced with platform permission tables.

No schema migration was edited. No migration history was changed. No application account, member, appointment, grant, Vault secret, policy, or function ACL was changed.

## 5. Security and deployment blockers

The supplied snapshot indicates TD schema/function prerequisites are absent. The local migrations provide the intended mechanisms, but this stage did not and must not deploy them. Migration reconciliation remains incomplete because hosted schema output for the other missing-history migrations, detailed parish/FK state, migration-specific extensions/configuration, and possible partial changes was not provided.

Before any separate deployment approval, the operator must reconcile every intended migration against both history and objects, review sensitive data effects, capture the approved recovery point, and verify Vault/extension prerequisites. Then verify owner/function/EXECUTE ACLs, RLS, grants, triggers, and post-migration schema. The app workflow requires a deployed server using the exact development project and server-only credentials; SQL Editor does not invoke owner activation.

Open decisions were not changed because the owner-supplied A1–A7 results give concrete diagnostic state but do not resolve the remaining migration/data-safety questions. The erroneous email remains superseded only; approved email remains `nwankwolinus9@gmail.com`.

## 6. Validation

Validation performed:

- `npm run typecheck` — passed.
- `npm run lint` — passed with 11 existing unused-parameter warnings in `tests/membership-application/photo-cleanup.test.ts`.
- `npm run arch:check` — passed (145 modules, 374 dependencies).
- `npm run secrets:scan` — passed (264 files).
- `npm run security:bundle-scan` — passed (48 client files).
- Prettier check for the Markdown runbook/report — passed. Prettier has no configured SQL parser, so it cannot validate SQL formatting.
- `git diff --check` — passed; Git emitted existing LF/CRLF working-copy warnings for unrelated dirty files.
- `npm test -- --pool=threads --maxWorkers=1 --minWorkers=1` — started and passed `tests/database/membership-application.test.ts` (17 tests), then Node terminated with fatal process out-of-memory before the suite completed.
- Focused database test batch — `tests/database/executive-authorization-consent.test.ts` passed (7 tests); Node then terminated with fatal process out-of-memory before the next file.
- Isolated `tests/database/canonical-parish-identity.test.ts` — could not start because Node terminated with the same fatal process out-of-memory.
- Initial parallel lint/typecheck/test/format attempt also hit `VirtualAlloc failed` / worker process launch errors; serial lint and typecheck succeeded afterward.

No hosted database query or write was executed by this agent. SQL files were manually checked for SELECT-only statements and against local migration definitions; no live PostgreSQL parser was available in this verification run.

## 7. KILL-CRITIC

Review confirmed that the A7 references point to intended local objects, but are premature for the supplied hosted snapshot; the preflight’s old direct table references were unsafe to execute predeployment. The split query packages address this without weakening access controls. Migration history is not fabricated, platform-admin objects are not treated as TD objects, and no hosted action is suggested as already completed. Full automated tests remain incomplete because of repeatable Node memory failure, and hosted schema reconciliation plus canonical parish data review remain prerequisites.

**KILL-CRITIC: CONDITIONAL PASS — hosted migration/schema reconciliation and canonical parish data preflight remain outstanding before any deployment review.**

```text
Hosted database changes: NONE
TD account activation: NOT PERFORMED
TD permission grants: NOT PERFORMED
```
