# Stage 3.4C.9 — Incorrect email reference removal

**Status: LOCAL IDENTITY REFERENCES CORRECTED AND VERIFIED. Hosted identity/deployment not performed.**

## Confirmed identity

**APPROVED TD EMAIL:** `nwankwolinus9@gmail.com`  
**ERRONEOUS EMAIL:** `nwankwolin9@gmail.com` — historical erroneous reference or explicit negative test input only; never an accepted alias.

Fixed Auth UID: `5cb21e18-b2db-4729-a981-d080b52f936c`  
Project: `crfcglxcsnmeovnipnko`  
Parish: `3f1937e0-5f82-44d9-b919-7189649763b2`  
Account: `non_member_executive`, `member_id = NULL`, active after the separately controlled activation.

## Repository inspection and occurrence inventory

Searched the repository, including hidden project files, while excluding generated/dependency outputs (`node_modules`, `.next`, `dist`, `coverage`, and `supabase/.temp`). The inventory below classifies every remaining exact occurrence after correction. The search found no erroneous value in active application identity enforcement, configuration, SQL migrations, or deployment SQL. The original fixed-subject migration and active code consistently use the approved address.

| Classification                                        | File and line(s)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Finding                                                                                                                                                                                                  |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Active identity enforcement                           | `modules/td-activation/application/owner-activation.ts:2`; `scripts/security/technical-director-bootstrap-manifest.ts:6`                                                                                                                                                                                                                                                                                                                                                                                                                                       | Both fixed constants use the approved email; owner authorization is strict on UID, email confirmation, block status, environment and project.                                                            |
| Fixed database subject                                | `supabase/migrations/20261126110000_existing_auth_identity_linking_and_td_target_guard.sql:199`                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Migration seed uses the approved email. No migration change is required; no migration was deployed or edited.                                                                                            |
| Test positive assertion                               | `tests/td-activation/owner-activation.test.ts:23`; `tests/security/technical-director-bootstrap-manifest.test.ts:68`; `tests/database/td-owner-activation.test.ts:6`; `tests/database/application-identity-provisioning.test.ts:38,47,95,143`; `tests/database/executive-authorization-consent.test.ts:139,146`                                                                                                                                                                                                                                                | Synthetic tests bind to the approved target.                                                                                                                                                             |
| Test negative assertion                               | `tests/td-activation/owner-activation.test.ts:40`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Explicitly verifies the erroneous address is denied.                                                                                                                                                     |
| Operational deployment instructions                   | `docs/runbooks/TD_MANUAL_HOSTED_DEPLOYMENT.md:14,20,22,23,63,159,182,290,383`; `docs/runbooks/TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql:26`                                                                                                                                                                                                                                                                                                                                                                                                                      | SQL checks use the approved address. Runbook lines 20 and 23 identify the erroneous value only as a superseded historical reference.                                                                     |
| Current architecture and decisions                    | `docs/architecture/TECHNICAL_DIRECTOR_IDENTITY_BOOTSTRAP.md:57,71`; `docs/planning/OPEN_DECISIONS.md:331`                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Approved address is explicit. The erroneous spelling appears only in a note identifying it as incorrect and not an alias.                                                                                |
| Historical reports, annotated as corrected/superseded | `docs/planning/SPRINT_3_STAGE_3_4C_1_IMPLEMENTATION_REPORT.md:29`; `docs/planning/SPRINT_3_STAGE_3_4C_2_IMPLEMENTATION_REPORT.md:18,67`; `docs/planning/SPRINT_3_STAGE_3_4C_3A_IDENTITY_RECONCILIATION_REPORT.md:16`; `docs/planning/SPRINT_3_STAGE_3_4C_4_DEPLOYMENT_READINESS_REPORT.md:19,94`; `docs/planning/SPRINT_3_STAGE_3_4C_5_TD_BOOTSTRAP_OPERATOR_REPORT.md:7`; `docs/planning/SPRINT_3_STAGE_3_4C_7_HOSTED_DEPLOYMENT_ACTIVATION_REPORT.md:48`; `docs/planning/SPRINT_3_STAGE_3_4C_8_MANUAL_HOSTED_DEPLOYMENT_REPORT.md:38`; this report `:7,8,32` | Historic approved-address references are aligned. Where the erroneous spelling remains for traceability, its text expressly calls it erroneous/superseded. Stage 3.4C.8's mismatch finding is withdrawn. |

The exact repository search is reproducible with:

```powershell
rg -n --no-ignore --hidden -g '!.git/**' -g '!node_modules/**' -g '!.next/**' -g '!dist/**' -g '!coverage/**' -g '!supabase/.temp/**' -g '!build/**' -g '!.turbo/**' 'nwankwolinus9@gmail.com|nwankwolin9@gmail.com' .
```

## Correction plan and implementation

The initial Stage 3.4C.8 runbook/report interpreted a later erroneous spelling as the approved address. Inspection showed the active owner constant, bootstrap operator constant, fixed-subject seed, and synthetic DB fixtures already matched the owner-confirmed email and UID. Accordingly:

- No application identity constant or SQL migration needed changing.
- Updated the Stage 3.4C.8 runbook and its read-only verification SQL to use the approved address, removed the false deployment blocker, and corrected the application-account query so it selects only columns present on `public.user_accounts`.
- Updated current architecture, open-decision, and readiness/verification documentation. Historical reports retain their record only with explicit erratum/superseded wording.
- Added a strict owner-email assertion, a bootstrap-constant alignment assertion, and a negative test proving the erroneous value is rejected.
- Kept Auth UID, project/parish binding, non-member account shape, TD permission ceiling, provisioning/activation/bootstrap path, RLS, and service-role protections unchanged.

## Files modified

- `docs/runbooks/TD_MANUAL_HOSTED_DEPLOYMENT.md`
- `docs/runbooks/TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql`
- `docs/architecture/TECHNICAL_DIRECTOR_IDENTITY_BOOTSTRAP.md`
- `docs/planning/OPEN_DECISIONS.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_2_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_3A_IDENTITY_RECONCILIATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_4_DEPLOYMENT_READINESS_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_5_TD_BOOTSTRAP_OPERATOR_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_7_HOSTED_DEPLOYMENT_ACTIVATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_8_MANUAL_HOSTED_DEPLOYMENT_REPORT.md`
- `tests/td-activation/owner-activation.test.ts`
- `tests/security/technical-director-bootstrap-manifest.test.ts`
- `docs/planning/SPRINT_3_STAGE_3_4C_9_EMAIL_REFERENCE_CORRECTION_REPORT.md` (new)

## Migration impact

No erroneous email reference exists in the local Supabase migration chain. `20261126110000_existing_auth_identity_linking_and_td_target_guard.sql` seeds the approved email. No migration was created, rewritten, applied, or reconciled against hosted history. No hosted SQL, Auth, account, appointment, permission, or Vault operation was performed.

## Tests and quality gates

| Check                                                                                                                                                                                                                                | Result                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                                                                                                                                                                                                                       | PASS: 0 errors; 11 existing warnings in `tests/membership-application/photo-cleanup.test.ts`                                           |
| `npm run typecheck`                                                                                                                                                                                                                  | PASS                                                                                                                                   |
| Focused identity/manifest tests (`node ./node_modules/vitest/vitest.mjs run tests/td-activation/owner-activation.test.ts tests/security/technical-director-bootstrap-manifest.test.ts --pool=threads --maxWorkers=1 --minWorkers=1`) | PASS: 2 files, 17 tests                                                                                                                |
| Full serial suite (`npm test -- --pool=threads --maxWorkers=1 --minWorkers=1`)                                                                                                                                                       | BLOCKED by Node/V8 fatal process out-of-memory (`Zone`) before suite results                                                           |
| Focused DB bootstrap test (`node ./node_modules/vitest/vitest.mjs run tests/database/td-owner-activation.test.ts --pool=threads --maxWorkers=1 --minWorkers=1`)                                                                      | BLOCKED by the same Node/V8 fatal out-of-memory failure                                                                                |
| `npm run arch:check`                                                                                                                                                                                                                 | PASS: 145 modules, 374 dependencies; no violations                                                                                     |
| `npm run security:bundle-scan`                                                                                                                                                                                                       | PASS: 48 client files                                                                                                                  |
| `npm run secrets:scan`                                                                                                                                                                                                               | PASS: 261 files                                                                                                                        |
| `npm run build`                                                                                                                                                                                                                      | FAILS due Node/V8 fatal out-of-memory during Next.js lint/type-check after compilation succeeded                                       |
| Prettier check (changed runbook, correction report and both changed TypeScript test files)                                                                                                                                           | PASS                                                                                                                                   |
| Broader Prettier check                                                                                                                                                                                                               | Reports existing style issues in the Stage 3.4C.5 and 3.4C.7 historical Markdown reports; those reports were not wholesale reformatted |
| `git diff --check`                                                                                                                                                                                                                   | PASS; only existing LF/CRLF notices on unrelated dirty files                                                                           |

The full test and build limitations are environmental memory failures, not passing results. The Stage 3.4C.8 runbook has been formatted. No test output indicates a TD identity assertion failure.

## Security and KILL-CRITIC

- Owner access remains bound to the exact Auth UID and approved email; an alternate email is denied.
- Manifest target, server-side identity check, migration seed, and SQL read-back target are aligned.
- The erroneous email appears only in a negative test or annotated historical correction notes; no fallback or alias exists.
- Fixed project and parish scope, non-member/no-member-link model, eight-permission ceiling, HMAC/Vault controls, and service-role-only RPC boundary are unchanged.
- No applied migration was rewritten, no migration-history manipulation occurred, no secrets were added, and no hosted state was changed.

Hosted Auth status, hosted migration history, Vault readiness, server deployment, and actual TD activation remain outside this correction stage and are not verified here.

**KILL-CRITIC: PASS — READY FOR MANUAL HOSTED DEPLOYMENT REVIEW**

This PASS confirms the local repository identity references only. It does not mean hosted deployment or TD activation succeeded.
