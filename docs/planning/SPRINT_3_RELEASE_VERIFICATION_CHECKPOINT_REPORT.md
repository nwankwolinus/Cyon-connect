# CYON Connect — Sprint 3 Release Verification Checkpoint Report (Work Package 0)

**Project:** CYON Connect  
**Work Package:** WP-0 — Repository Preservation & Checkpoint Execution  
**Mode:** Checkpoint created & verified outside repository (no Git state or source files altered)  
**Date:** 3 December 2026  
**Status:** `WORK PACKAGE 0 — CHECKPOINT ARCHIVED AND VERIFIED`  

---

## 1. Actual Current Git Baseline

Inspected directly from the live checkout at `c:\Users\DELL\Desktop\CYON_Connect\cyon-connect-sprint1b1\cyon-1a`:

| Property | Observed Value |
| --- | --- |
| **Current branch** | `development` |
| **Current `HEAD`** | `7ff7ea381ea7e1082043dcebaa2e023dddf0d1dc` |
| **Upstream (`origin/development`)** | `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7` (`feat(ui): polish applicant journey and motion`) |
| **Tracking status** | `## development...origin/development [ahead 1]` |
| **Staged files (`git diff --cached --name-only`)** | `0` (clean index) |
| **Modified tracked files (`git diff --name-only`)** | `43` files (`1,485 insertions(+)`, `491 deletions(-)`) |
| **Untracked non-ignored files (`git ls-files --others --exclude-standard`)** | `128` prior to this report (`129` including this report; includes preserved `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md`) |

---

## 2. Local Commit Ahead of Upstream (`origin/development..HEAD`)

One local commit sits ahead of `origin/development` (`80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`):

- **Commit:** `7ff7ea381ea7e1082043dcebaa2e023dddf0d1dc`
- **Author:** `CYON Dev (sandbox) <dev@example.invalid>`
- **Date:** `2026-12-02 10:45:07 +0100`
- **Subject:** `docs: diagnose TD post-migration verification state`
- **Files added (`4 files, 541 insertions(+)`):**
  - `docs/planning/SPRINT_3_STAGE_3_4C_11_POST_MIGRATION_VERIFICATION_INVESTIGATION_REPORT.md` (+88)
  - `docs/runbooks/TD_MANUAL_HOSTED_DEPLOYMENT.md` (+118)
  - `docs/runbooks/TD_POST_MIGRATION_DIAGNOSTICS.sql` (+213)
  - `docs/runbooks/TD_POST_MIGRATION_READ_ONLY_VERIFICATION.sql` (+122)

This commit is preserved automatically by including all Git refs (`--all`) in the repository bundle.

---

## 3. Complete Modified Tracked & Untracked File Inventory

### 3.1 Modified Tracked Files (43 files)

1. `.env.example` *(non-secret template; safe to archive)*
2. `app/api/membership-applications/submit/route.ts`
3. `app/applicant/form/page.tsx`
4. `app/applicant/page.tsx`
5. `components/applicant/applicant-dashboard.tsx`
6. `components/applicant/public-membership-information.tsx`
7. `docs/architecture/APPLICANT_AUTHENTICATION_SPEC.md`
8. `docs/architecture/ARCHITECTURE_DECISIONS.md`
9. `docs/architecture/DATABASE_IDENTITY.md`
10. `docs/architecture/ERD_IDENTITY.md`
11. `docs/architecture/MEMBERSHIP_APPLICATION_DATA_MODEL.md`
12. `docs/planning/MEMBERSHIP_LIFECYCLE_CONTRACT_SPEC.md`
13. `docs/planning/MEMBERSHIP_LIFECYCLE_DECISION_RESOLUTION.md`
14. `docs/planning/OPEN_DECISIONS.md`
15. `docs/planning/REQUIREMENTS_TRACEABILITY.md` *(includes Stage 3.9 reconciliation addendum)*
16. `docs/planning/SPRINT_ROADMAP.md`
17. `docs/planning/STAGE_3_APPLICATION_SUBMISSION_IMPLEMENTATION_PLAN.md`
18. `docs/planning/STAGE_3_APPLICATION_SUBMISSION_REQUIREMENTS.md`
19. `docs/planning/STAGE_3_OWNER_APPROVED_REQUIREMENTS.md`
20. `infrastructure/config/schema.ts`
21. `infrastructure/config/server.ts`
22. `middleware.ts`
23. `modules/applicant-auth/infrastructure/applicant-eligibility.ts`
24. `modules/applicant-auth/presentation/auth-forms.tsx`
25. `modules/identity/infrastructure/supabase-identity-context-reader.ts`
26. `modules/membership-application/composition.ts`
27. `modules/membership-application/infrastructure/supabase-applicant-application-repository.ts`
28. `modules/membership-application/infrastructure/supabase-submission-repository.ts`
29. `package.json`
30. `tests/applicant-auth/eligibility.test.ts`
31. `tests/applicant-auth/routes.test.ts`
32. `tests/applicant/journey.test.ts`
33. `tests/database/erd.test.ts`
34. `tests/database/identity.test.ts`
35. `tests/database/initial-identity-provisioning.test.ts`
36. `tests/database/membership-application.test.ts`
37. `tests/database/migrations.test.ts`
38. `tests/database/org-units-policy-correction.test.ts`
39. `tests/database/platform-admin-bootstrap.test.ts`
40. `tests/identity/infrastructure/supabase-identity-adapters.test.ts`
41. `tests/membership-application/applicant-application-repository.test.ts`
42. `tests/membership-application/submit-route.test.ts`
43. `tests/support/db.ts`

### 3.2 Untracked Non-Ignored Files (128 prior + 1 WP-0 report = 129 files)

**Application routes & UI (14 files):**
- `app/api/membership-review/[reference]/decisions/route.ts`
- `app/api/membership-review/[reference]/route.ts`
- `app/api/membership-review/[reference]/screening/route.ts`
- `app/api/membership-review/route.ts`
- `app/api/technical-director/activation/diagnostic/route.ts`
- `app/api/technical-director/activation/route.ts`
- `app/auth/continue/loading.tsx`
- `app/auth/continue/page.tsx`
- `app/membership-review/[reference]/page.tsx`
- `app/membership-review/page.tsx`
- `app/technical-director/activate/page.tsx`
- `app/technical-director/loading.tsx`
- `app/technical-director/page.tsx`
- `components/technical-director/technical-director-workspace.tsx`

**Modules, shared, and security scripts (29 files):**
- `modules/membership-application/infrastructure/dob-envelope.ts`
- `modules/membership-application/infrastructure/dob-key-provider.ts`
- `modules/membership-application/infrastructure/eligibility-assertion.ts`
- `modules/membership-application/infrastructure/supabase-membership-approval-repository.ts`
- `modules/membership-review/application/review-contracts.ts`
- `modules/membership-review/composition.ts`
- `modules/membership-review/domain/review.ts`
- `modules/membership-review/infrastructure/supabase-review-decision-audit.ts`
- `modules/membership-review/infrastructure/supabase-review-session.ts`
- `modules/membership-review/presentation/queue-cursor.ts`
- `modules/membership-review/presentation/review-application-detail.tsx`
- `modules/membership-review/presentation/review-decision-panel.tsx`
- `modules/membership-review/presentation/review-queue.tsx`
- `modules/td-activation/application/owner-activation.ts`
- `modules/td-activation/application/owner-identity-diagnostic.ts`
- `modules/td-activation/composition.ts`
- `modules/td-activation/infrastructure/supabase-owner-activation.ts`
- `modules/td-activation/infrastructure/supabase-owner-identity-diagnostic.ts`
- `modules/td-activation/presentation/owner-activation-panel.tsx`
- `modules/td-workspace/application/workspace-access.ts`
- `modules/td-workspace/composition.ts`
- `modules/td-workspace/infrastructure/supabase-technical-director-workspace.ts`
- `modules/td-workspace/presentation/workspace-capabilities.ts`
- `scripts/security/existing-auth-identity-manifest.ts`
- `scripts/security/provision-existing-auth-identity.ts`
- `scripts/security/technical-director-bootstrap-manifest.ts`
- `scripts/security/technical-director-bootstrap-operator.ts`
- `shared/membership-age-eligibility.ts`
- `shared/technical-director-permissions.ts`

**Migrations & backups (14 files):**
- `supabase/backups/hosted-schema-before-td.sql` *(observed `0` bytes — empty placeholder file; preserve in inventory without treating as a schema dump)*
- `supabase/migrations/20261125100000_membership_guidance_consent_foundation.sql`
- `supabase/migrations/20261126090000_canonical_ijegun_parish_identity.sql`
- `supabase/migrations/20261126100000_executive_authorization_and_consent_verification.sql`
- `supabase/migrations/20261126110000_existing_auth_identity_linking_and_td_target_guard.sql`
- `supabase/migrations/20261126120000_membership_approval_member_lifecycle.sql`
- `supabase/migrations/20261126130000_membership_review_recusal.sql`
- `supabase/migrations/20261126140000_protected_dob_approval_eligibility.sql`
- `supabase/migrations/20261127100000_membership_review_queue_and_detail.sql`
- `supabase/migrations/20261127110000_membership_review_decision_authorization.sql`
- `supabase/migrations/20261201090000_non_member_executive_identity.sql`
- `supabase/migrations/20261201100000_owner_authorized_td_activation.sql`
- `supabase/migrations/20261202100000_bind_applicant_overview_to_auth_session.sql`
- `supabase/migrations/20261202110000_technical_director_workspace_context.sql`

**Tests (23 files):**
- `tests/database/application-identity-provisioning.test.ts`
- `tests/database/canonical-parish-identity.test.ts`
- `tests/database/executive-authorization-consent.test.ts`
- `tests/database/guidance-consent.test.ts`
- `tests/database/membership-approval-member-lifecycle.test.ts`
- `tests/database/membership-review-access.test.ts`
- `tests/database/td-owner-activation.test.ts`
- `tests/database/technical-director-workspace.test.ts`
- `tests/membership-application/dob-envelope.test.ts`
- `tests/membership-review/decision-routes.test.ts`
- `tests/membership-review/presentation.test.ts`
- `tests/membership-review/queue-cursor.test.ts`
- `tests/membership-review/routes.test.ts`
- `tests/security/existing-auth-identity-manifest.test.ts`
- `tests/security/technical-director-bootstrap-manifest.test.ts`
- `tests/td-activation/activation-route.test.ts`
- `tests/td-activation/owner-activation.test.ts`
- `tests/td-activation/owner-identity-diagnostic-route.test.ts`
- `tests/td-activation/owner-identity-diagnostic.test.ts`
- `tests/td-activation/supabase-owner-activation.test.ts`
- `tests/td-workspace/supabase-workspace.test.ts`
- `tests/td-workspace/workspace-access.test.ts`
- `tests/td-workspace/workspace-pages.test.ts`

**Architecture, security, runbooks & planning docs (48 prior + 1 WP-0 report = 49 files):**
- `docs/architecture/ADR-TECHNICAL-DIRECTOR-OWNER-ACTIVATION.md`
- `docs/architecture/DOB_ENVELOPE_ENCRYPTION_AND_ELIGIBILITY.md`
- `docs/architecture/ERD_PARISH_AUTHORIZATION.md`
- `docs/architecture/MEMBERSHIP_APPROVAL_TO_MEMBER_LIFECYCLE.md`
- `docs/architecture/MEMBERSHIP_REVIEW_AUTHORIZATION_POLICY.md`
- `docs/architecture/MEMBERSHIP_REVIEW_RBAC_ARCHITECTURE.md`
- `docs/architecture/ORGANIZATIONAL_SCOPE_ARCHITECTURE.md`
- `docs/architecture/PARISH_SCOPED_AUTHORIZATION_ARCHITECTURE.md`
- `docs/architecture/PLATFORM_ADMIN_CONTINGENCY_AUTHORITY.md`
- `docs/architecture/TECHNICAL_DIRECTOR_IDENTITY_BOOTSTRAP.md`
- `docs/runbooks/TD_BOOTSTRAP_OPERATOR.md`
- `docs/runbooks/TD_BOOTSTRAP_READ_ONLY_VERIFICATION.sql`
- `docs/security/MEMBERSHIP_REVIEW_AUTHORIZATION_THREAT_MODEL.md`
- `docs/security/PARISH_AUTHORIZATION_THREAT_MODEL.md`
- `docs/planning/SPRINT_3_CLOSURE_REPORT.md`
- **`docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md`** *(user-owned proposal — explicitly preserved)*
- `docs/planning/SPRINT_3_RELEASE_VERIFICATION_PLAN.md` *(Stage 3.9)*
- `docs/planning/SPRINT_3_STAGE_3_1A_DECISION_CLOSURE.md`
- `docs/planning/SPRINT_3_STAGE_3_1_BASELINE_ASSESSMENT.md`
- `docs/planning/SPRINT_3_STAGE_3_2A_DECISION_CLOSURE_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_2B_GOVERNANCE_DECISION_CLOSURE_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_2_RBAC_DESIGN_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_3_AUTHORIZATION_ARCHITECTURE_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4A_AUTHORIZATION_POLICY_DESIGN_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4A_OWNER_APPROVED_AUTHORIZATION_POLICY.md`
- `docs/planning/SPRINT_3_STAGE_3_4B_PREREQUISITE_VERIFICATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_1_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_2_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_3A_IDENTITY_RECONCILIATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_3B_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_4_DEPLOYMENT_READINESS_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_4_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_5_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_5_TD_BOOTSTRAP_OPERATOR_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_6_OWNER_ACTIVATION_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_7_HOSTED_DEPLOYMENT_ACTIVATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_8_MANUAL_HOSTED_DEPLOYMENT_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_9_EMAIL_REFERENCE_CORRECTION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_10_HOSTED_SCHEMA_RUNBOOK_RECONCILIATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4C_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4D_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_4_REVIEW_QUEUE_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_5_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_6_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_7_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_8_IMPLEMENTATION_REPORT.md`
- `docs/planning/SPRINT_3_STAGE_3_9_RELEASE_VERIFICATION_PREPARATION_REPORT.md` *(Stage 3.9)*
- `docs/planning/TECHNICAL_DIRECTOR_WORKSPACE_AND_ROUTING_REPORT.md`
- `docs/planning/SPRINT_3_RELEASE_VERIFICATION_CHECKPOINT_REPORT.md` *(this WP-0 report)*

---

## 4. Sensitive & Ignored Files — Secret-Exclusion Strategy

Inspection of `.gitignore` and `git ls-files --others --ignored --exclude-standard` identified the following **strictly excluded** paths (never read into logs and never copied into the checkpoint archive):

| Path / Pattern | Observed Size / Count | Sensitivity & Handling |
| --- | --- | --- |
| `.env.local` | `767 bytes` | **SECRET-BEARING — EXCLUDE.** Holds local/non-prod environment keys/secrets. Never copy or inspect. |
| `supabase/.temp/start-secrets/` (`docker.env` x2) | 2 files | **SECRET-BEARING — EXCLUDE.** Local Supabase edge runtime secrets (`cyon-connect` & `cyon-connect-security-test-local`). |
| `supabase/.temp/*` | 10 metadata files | **LOCAL CLI STATE — EXCLUDE.** Includes `linked-project.json`, `pooler-url`, `project-ref`, version caches. |
| `supabase/.branches/_current_branch` | 1 file | **LOCAL CLI STATE — EXCLUDE.** |
| `.env` / `.env.*` (except `!.env.example`) / `supabase/.env*` | Pattern-matched | **EXCLUDE** via explicit allowlist/denylist filter even if newly created later. |
| `node_modules/`, `.next/`, `tsconfig.tsbuildinfo`, `next-env.d.ts` | Build/vendor caches | **EXCLUDE** to keep archive compact and reproducible. |
| `.arch-fixture-QwQi1m/` | 28 fixture files | **TEST LEFTOVER — EXCLUDE.** Temporary fixture directory left by architecture boundary tests; leave untouched in workspace, exclude from source backup. |

**Mandatory secret-exclusion rules for archive execution:**
1. Construct the working-tree archive **only** from the explicit union of `git diff --name-only` + `git ls-files --others --exclude-standard` (never recursively zipping the repo root `.`), which naturally respects `.gitignore`.
2. Enforce an explicit denylist regex before copying any file: reject any relative path matching `(^\.env($|\.(?!example$))|^supabase/\.temp/|^supabase/\.branches/|^supabase/\.env|start-secrets|\.pem$|\.key$|\.p12$|\.pfx$|id_rsa|id_ed25519)`.
3. Execute `npm run secrets:scan` against the live repo and verify the destination snapshot contains zero `.env.local` or `supabase/.temp` paths before sealing the archive.

---

## 5. Backup Destination, Disk Space & Feasibility Assessment

| Metric | Observed Value |
| --- | --- |
| `.git/` directory size | **`6.59 MB`** |
| Working tree size (excluding `node_modules/`, `.next/`, `.git/`) | **`3.49 MB`** |
| Estimated total uncompressed checkpoint (`bundle` + `patch` + `worktree-snapshot`) | **`~10.1 MB`** (`< 5 MB` compressed) |
| Target drive (`C:\`) capacity | **`464.48 GB` total, `173.64 GB` free** |
| Existing backup path conflict check | `..\_backups` (`False`), `..\..\_backups` (`False`) — no existing checkpoint to overwrite |

**Recommended external backup destination (outside repository root):**
`C:\Users\DELL\Desktop\CYON_Connect\cyon-connect-backups\sprint-3-checkpoint-YYYYMMDD-HHMMSS\`

- Using a **timestamped** subdirectory guarantees an existing backup can never be overwritten.
- `173.64 GB` free space provides >17,000x headroom for the `~10.1 MB` checkpoint.
- Note on execution environment: when running the approved archive step, execute outside the restricted sandbox (`BypassSandbox: true` or user terminal) because the terminal sandbox restricts writes outside the repository workspace.

---

## 6. Safe Checkpoint Strategy (Zero `git stash`, Zero Index Mutation)

Once authorized by the Project Owner, execute the checkpoint in four non-destructive layers:

1. **Layer 1 — Full Git Refs Bundle (`cyon-1a-refs.bundle`):**
   - `git bundle create "<DEST>\cyon-1a-refs.bundle" --all`
   - Preserves `HEAD` (`7ff7ea3`), `development`, `origin/development` (`80da1cb`), and every commit/branch/tag in `.git` as a single verifiable binary without modifying `.git`, staging, or committing.
2. **Layer 2 — Patch Export (`tracked-modifications.patch`) + Byte-Exact Worktree Snapshot (`worktree-snapshot/`):**
   - `git diff --binary > "<DEST>\tracked-modifications.patch"`
   - Copy every file listed in `git diff --name-only` (43 files) and `git ls-files --others --exclude-standard` (129 files, explicitly including `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md`) preserving relative paths into `"<DEST>\worktree-snapshot\"`, after passing the secret-exclusion filter in §4.
   - *Why copy exact files in addition to `.patch`?* Git on Windows emits LF-to-CRLF warnings on 32 modified files; copying exact working-tree bytes preserves line endings and untracked files verbatim without touching `git stash` or `git add`.
3. **Layer 3 — Metadata & Integrity Manifest (`MANIFEST.txt`, `SHA256SUMS.txt`):**
   - Record `git rev-parse HEAD`, `git rev-parse origin/development`, `git branch --show-current`, `git status --short`, and SHA-256 digests (`Get-FileHash -Algorithm SHA256`) for every backed-up file and the Git bundle.
4. **Layer 4 — Optional Compressed Archive (`cyon-1a-sprint3-checkpoint-YYYYMMDD-HHMMSS.zip`):**
   - Compress `<DEST>` after verification (never deleting the uncompressed `<DEST>` until hash checks pass, and never copying `.env.local` or `supabase/.temp/`).

---

## 7. Preservation Verification Procedure

Run these read-only checks immediately after creating the authorized checkpoint:

1. **Bundle integrity:** `git bundle verify "<DEST>\cyon-1a-refs.bundle"` exits `0` and lists `refs/heads/development` at `7ff7ea381ea7e1082043dcebaa2e023dddf0d1dc` and `refs/remotes/origin/development` at `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`.
2. **File-count & hash parity:** Count files under `<DEST>\worktree-snapshot\` equals `43 + 129 = 172` (or current exact `modified + untracked` count) and all SHA-256 digests match the live working tree; specifically verify `<DEST>\worktree-snapshot\docs\planning\SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md` hash matches live file.
3. **Secret-exclusion audit:** Verify zero files matching `.env` (other than `.env.example`), `.temp`, `start-secrets`, `.pem`, `.key` exist inside `<DEST>`.
4. **Live repo non-interference:** Confirm `git rev-parse HEAD`, `git diff --cached --name-only` (`0`), `git diff --name-only` (`43`), and `git ls-files --others --exclude-standard` are unchanged.

---

## 8. Unresolved Risks

1. **Uncommitted worktree exposure until checkpoint executes:** Until Project Owner authorizes running the WP-0 checkpoint (and/or committing a clean checkpoint branch), 43 modified + 129 untracked files remain only in the local working directory.
2. **Untracked 0-byte `supabase/backups/hosted-schema-before-td.sql`:** The file is currently 0 bytes locally; it is preserved as-is, but it does **not** serve as a hosted database backup.
3. **Sandbox write boundary:** Because the backup destination sits outside the workspace root (`C:\Users\DELL\Desktop\CYON_Connect\cyon-connect-backups\...`), creating the archive requires explicit Project Owner authorization and execution outside the workspace-confined sandbox.
4. **CRLF normalization on future `git add`:** 32 modified tracked files currently have LF working-copy content that Git warns will convert on future staging; copying exact bytes in Layer 2 avoids altering them prematurely.

---

**HARD STOP:** Do not begin WP-1 or any subsequent work package without explicit Project Owner authorization.

---

## 9. Checkpoint Execution & Verification Record (3 December 2026)

| Item | Verified Result |
| --- | --- |
| **Archive destination** | `C:\Users\DELL\Desktop\CYON_Connect\cyon-connect-backups\sprint-3-checkpoint-20261203-101351` |
| **Creation / verification timestamp** | `2026-12-03T10:14:11+01:00` |
| **Git bundle (`cyon-1a-refs.bundle`)** | `1,186,791` bytes; `git bundle verify` exited `0`; `20` refs listed including `7ff7ea381ea7e1082043dcebaa2e023dddf0d1dc refs/heads/development` and `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7 refs/remotes/origin/development` |
| **Binary patch (`tracked-modifications.patch`)** | `972,767` bytes (non-empty) |
| **Snapshot files (`worktree-snapshot/`)** | `172` files (`43` modified tracked + `129` untracked non-ignored, including `docs/planning/SPRINT_3_RBAC_IMPLEMENTATION_PLAN.md`) |
| **Manifest & SHA-256 verification (`MANIFEST.txt`, `SHA256SUMS.txt`)** | `175` SHA-256 entries (`3` root artifacts + `172` snapshot files); `0` hash mismatches against both archive files and live repository sources |
| **Mandatory exclusions check** | `0` excluded paths present (`.env.local`, `supabase/.temp/`, `supabase/.branches/`, `node_modules/`, `.next/`, `tsconfig.tsbuildinfo`, `next-env.d.ts`, `.arch-fixture-QwQi1m/` all excluded) |
| **Source repository post-check** | Branch `development`, `HEAD` `7ff7ea381ea7e1082043dcebaa2e023dddf0d1dc`, `0` staged, `43` modified tracked, `129` untracked (`git stash` not used; nothing staged/committed/pushed) |
| **Exceptions / notes** | Section 9 was appended to this report *after* archive creation and verification, so the snapshot copy inside `worktree-snapshot/docs/planning/SPRINT_3_RELEASE_VERIFICATION_CHECKPOINT_REPORT.md` reflects the pre-execution baseline version of this report. |

