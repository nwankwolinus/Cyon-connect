# Technical Director Workspace & Post-Login Routing Correction

**Status:** IMPLEMENTATION COMPLETE (LOCAL VERIFICATION PASSED; HOSTED MIGRATION DEPLOYMENT PENDING AUTHORIZATION)

## 1. Initial repository state

- Branch `development` at `7ff7ea3` (`docs: diagnose TD post-migration verification state`), with pre-existing unstaged and untracked Sprint 3 / Stage 3.4C work preserved intact.
- Hosted state was not queried or modified.

## 2. Codex partial implementation recovered

Codex had started implementing the Technical Director workspace and post-login router across 13 files before context exhaustion, leaving several defects and incomplete integrations:

- **Reused & strengthened:** `supabase/migrations/20261202110000_technical_director_workspace_context.sql` (added confirmed-email enforcement in SQL), `modules/td-workspace/*`, `app/auth/continue/page.tsx`, `app/technical-director/page.tsx`, `components/technical-director/technical-director-workspace.tsx`, `modules/applicant-auth/presentation/auth-forms.tsx` (`/auth/continue` redirect), and `tests/database/identity.test.ts` (RPC inventory update).
- **Fixed architecture violations (`npm run arch:check`):**
  - Extracted `TD_PERMISSION_CEILING` to `shared/technical-director-permissions.ts` so `modules/td-workspace` does not import `modules/td-activation` internals (`no-cross-module-internals`).
  - Exported `postLoginDestination` from `modules/td-workspace/composition.ts` and `describeTechnicalDirectorPermissions` via `modules/td-workspace/presentation/workspace-capabilities.ts` so `app/` and `.tsx` components respect module entrypoints (`app-via-module-entrypoints`).
- **Fixed TypeScript compilation error (`npm run typecheck`):**
  - Added explicit `return redirect(...)` in `app/technical-director/page.tsx` and `app/auth/continue/page.tsx` for proper control-flow narrowing.
- **Fixed partial-grant rejection & misleading review-queue check:**
  - Updated `supabase-technical-director-workspace.ts` to allow any valid subset (0..8) within the immutable eight-permission ceiling while still failing closed on any unapproved permission (`z.enum(TD_PERMISSION_CEILING)` and `has_unapproved_live_permissions: false`).
  - Replaced `context.permissionCodes.includes("membership_application.queue.read")` (a permission outside the TD ceiling) with an independent server-side `canReadMembershipReviewQueue()` check in `app/technical-director/page.tsx`.
- **Completed UI, middleware, loading/error states, and Applicant Portal cross-navigation:**
  - Added `<ParishCyonBrand />`, `<ApplicantSignOutButton />`, authenticated user email, account status (`Active · Non-member executive account`), parish scope, honest permission-derived capabilities, and explicit Applicant Portal card without exposing internal database UUIDs (`appointment_id`, `parish_id`).
  - Added `"/technical-director/:path*"` to `middleware.ts` matcher, `loading.tsx` routes for `/auth/continue` and `/technical-director`, and a conditional `Technical Director Workspace` link on `/applicant` when `getTechnicalDirectorWorkspaceAccess().kind === "permitted"`.

## 3. Root cause of incorrect landing experience

1. `ApplicantSignInForm` (`modules/applicant-auth/presentation/auth-forms.tsx`) previously redirected every authenticated user unconditionally to `/applicant`.
2. `modules/identity` (`createSupabaseIdentityContextReader`) exposes only active `member` accounts and intentionally returns `access_denied` for `non_member_executive` accounts.
3. No caller-bound server RPC or post-login router existed to detect an active parish Technical Director appointment and route to a dedicated workspace while keeping the Applicant Portal separate.

## 4. Architecture and routing decisions

- Preserved `Presentation -> Application -> Domain <- Infrastructure` boundaries and existing `modules/td-activation`, `modules/identity`, `modules/membership-review`, and `modules/membership-application` modules.
- No new ADR was created (existing identity/TD activation architecture is already documented).
- Post-login routing via `/auth/continue` resolves Auth session and `get_current_technical_director_workspace_context()` server-side:
  - Active Technical Director (`non_member_executive`, `active`, `member_id IS NULL`, unrevoked parish TD appointment) -> `/technical-director`.
  - All other authenticated users (ordinary applicants, ordinary members, other parish executives, inactive/revoked appointments) -> `/applicant`.
  - Unauthenticated or unconfirmed sessions -> `/applicant/sign-in`.
  - Verification failure -> fail-closed retryable screen with link to `/applicant` (no TD workspace access).

## 5. Files created or modified

- Created:
  - `shared/technical-director-permissions.ts`
  - `modules/td-workspace/composition.ts`
  - `modules/td-workspace/application/workspace-access.ts`
  - `modules/td-workspace/infrastructure/supabase-technical-director-workspace.ts`
  - `modules/td-workspace/presentation/workspace-capabilities.ts`
  - `app/auth/continue/page.tsx`
  - `app/auth/continue/loading.tsx`
  - `app/technical-director/page.tsx`
  - `app/technical-director/loading.tsx`
  - `components/technical-director/technical-director-workspace.tsx`
  - `supabase/migrations/20261202110000_technical_director_workspace_context.sql`
  - `tests/td-workspace/workspace-access.test.ts`
  - `tests/td-workspace/supabase-workspace.test.ts`
  - `tests/td-workspace/workspace-pages.test.ts`
  - `tests/database/technical-director-workspace.test.ts`
  - `docs/planning/TECHNICAL_DIRECTOR_WORKSPACE_AND_ROUTING_REPORT.md`
- Modified:
  - `middleware.ts`
  - `modules/applicant-auth/presentation/auth-forms.tsx`
  - `modules/td-activation/application/owner-activation.ts`
  - `app/applicant/page.tsx`
  - `components/applicant/applicant-dashboard.tsx`
  - `tests/applicant/journey.test.ts`
  - `tests/database/identity.test.ts`

## 6. Technical Director workspace implementation

`/technical-director` renders `CYON CONNECT` / `Technical Director Workspace`, `Technical Director`, parish scope (`SS Joachim and Anne Catholic Church, Ijegun`), authenticated email, active non-member executive account status, appointment reference and assigned date, live capabilities mapped strictly from the granted subset of the eight-permission ceiling, explicit availability states, and a dedicated link to `/applicant`. The functional workflow interface is available at `/technical-director/governance`; contingency activation remains server-controlled by the approved architecture.

## 7. Applicant Portal preservation

`/applicant` continues to render the caller's own membership application via `getMyMembershipApplicationOverview()` (which calls `get_my_membership_application_overview(p_org_unit_id, p_correlation_id)` bound to `auth.uid()`), keeping submitted application references, `submitted` status, submission date, and review messaging untouched.

## 8. Server-side authorization design

- `public.get_current_technical_director_workspace_context()` is `SECURITY DEFINER`, owned by `postgres`, `set search_path = ''`, revoked from `public, anon, service_role`, and granted only to `authenticated`.
- Enforces `auth.role() = 'authenticated'`, non-null `auth.uid()`, confirmed email in `auth.users`, `account_type = 'non_member_executive'`, `member_id is null`, `account_status = 'active'`, unrevoked parish-scoped `technical_director` appointment, and ceiling-bounded live grants.
- Direct requests to `/technical-director` independently re-verify on every render (`force-dynamic`) and fail closed on unauthenticated, unauthorized, or error states.
- No RLS policies were weakened and no service-role client is used for workspace reads.

## 9. Tests executed and results

- Non-database batch (`29` files, `233` tests) with `--pool=threads --maxWorkers=1 --minWorkers=1`: **29 files passed, 233 tests passed**.
- Focused PGlite database suites (run one file per process due to PGlite memory limits):
  - `tests/database/technical-director-workspace.test.ts`: **2/2 passed**.
  - `tests/database/identity.test.ts`: **38/38 passed**.
  - `tests/database/membership-application.test.ts`: **18/18 passed**.
  - `tests/database/migrations.test.ts`: **5/5 passed**.
  - `tests/database/executive-authorization-consent.test.ts`: **7/7 passed**.
  - `tests/database/td-owner-activation.test.ts`: **3/3 passed**.

## 10. Quality-gate results

- `npm run lint`: passed (0 errors; 11 pre-existing warnings in `tests/membership-application/photo-cleanup.test.ts`).
- `npm run typecheck`: passed (0 errors).
- `npm run arch:check`: passed (`158 modules, 412 dependencies`, 0 violations).
- `npm run build`: passed (Next.js 15.5.27 compiled, typechecked, generated static pages and traces).
- `npm run security:bundle-scan`: passed (53 client files checked).
- `npm run secrets:scan`: passed (281 files checked).

## 11. Known limitations

- **Hosted migration deployment:** `supabase/migrations/20261202110000_technical_director_workspace_context.sql` has not been deployed to hosted Supabase (no hosted mutations were performed). Until deployed, `/auth/continue` and `/technical-director` will fail closed on hosted with the retryable `"Workspace verification unavailable"` state while keeping `/applicant` accessible.
- **Full DB-suite concurrency/memory:** PGlite database suites were executed individually (`--maxWorkers=1`) rather than in a single multi-file Node process to avoid V8 Zone OOM; remaining unrelated DB suites were not re-run.
- **Live browser E2E:** No Playwright/browser harness is installed, so interactive sign-in redirects and responsive visual checks were verified via SSR/unit tests rather than a live browser.

## 12. KILL-CRITIC findings

- Resolved Codex's architecture boundary violations, TypeScript narrowing failure, overly strict 8-count permission check, and misleading `membership_application.queue.read` workspace check.
- Confirmed no redirect loops, no client-supplied role trust, no internal DB UUID exposure in UI, no RLS weakening, and no hosted DB changes.
- **Result:** `KILL-CRITIC: CONDITIONAL PASS — local implementation and verification complete; hosted deployment of migration 20261202110000_technical_director_workspace_context.sql and live browser verification remain pending explicit authorization.`
