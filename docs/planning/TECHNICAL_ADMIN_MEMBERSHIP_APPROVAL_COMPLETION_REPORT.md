# Technical Admin Membership Approval Completion Report

**Branch:** `development`  
**Migration:** `supabase/migrations/20261212110000_technical_admin_membership_approval_authority.sql`  
**Status:** Locally implemented and verified; hosted deployment and browser acceptance pending authorization.

## 1. Membership approval authority

The existing persisted role identifier `technical_director` is retained for backward compatibility. It is now displayed consistently as **Technical Admin**.

The Technical Admin receives the existing membership review permissions:

- `membership_application.queue.read`
- `membership_application.details.read`
- `membership_application.approve`
- `membership_application.reject`

No new approval key was introduced. These permissions already exist in the established RBAC catalogue and are used by the existing membership review queue/detail and `decide_membership_application` mechanisms.

The forward migration:

- Adds the four permissions to the `technical_director` position ceiling.
- Updates the existing ceiling guard narrowly to allow only those four additions.
- Backfills active Technical Admin appointments.
- Grants the four permissions to active appointments while recording append-only grant/audit history.
- Adds an insert trigger that grants them to future active Technical Admin appointments.
- Updates owner activation compatibility so the existing activation workflow produces the 12 live grants atomically.

No Technical Admin API bypasses the existing database RPC:

- Queue/detail/approval flows remain in `modules/membership-review` and `modules/membership-application`.
- `decide_membership_application` remains the authoritative approval/rejection path.
- Existing parish, pending-state, recusal, duplicate-decision, rejection-reason, eligibility, consent, member lifecycle and audit enforcement remain intact.

## 2. Platform-wide rename

User-facing Technical Director labels were replaced with Technical Admin in application pages, navigation, workspace components, activation UI, governance UI, messages and tests.

Retained internal identifiers:

- Database position value: `technical_director`
- Route paths: `/technical-director`, `/technical-director/governance`, `/technical-director/activate`
- API paths: `/api/technical-director/*`
- Module/component/file names containing `technical-director`
- Permission identifiers and audit event identifiers
- Existing migrations and bootstrap manifest format
- Historical documentation that describes earlier implemented behavior

These identifiers intentionally remain stable to avoid breaking persisted appointments, accounts, API contracts, authorization evidence and migrations.

## 3. Files modified or created

### Migration
- `supabase/migrations/20261212110000_technical_admin_membership_approval_authority.sql`

### Platform labels
- `components/technical-director/technical-director-workspace.tsx`
- `components/applicant/applicant-dashboard.tsx`
- `app/technical-director/page.tsx`
- `app/technical-director/loading.tsx`
- `app/technical-director/activate/page.tsx`
- `app/technical-director/governance/page.tsx`
- `modules/td-activation/presentation/owner-activation-panel.tsx`
- `modules/td-workspace/application/workspace-access.ts`
- `modules/td-workspace/presentation/http-outcomes.ts`
- `modules/td-workspace/presentation/technical-director-governance.tsx`

### Permission catalog
- `shared/technical-director-permissions.ts`

### Tests updated
- `tests/database/executive-authorization-consent.test.ts`
- `tests/database/technical-director-workspace.test.ts`
- `tests/database/td-owner-activation.test.ts`
- `tests/database/attendance-foundation.test.ts`
- `tests/td-workspace/workspace-access.test.ts`
- `tests/td-workspace/workspace-pages.test.ts`
- `tests/td-workspace/supabase-workspace.test.ts`
- `tests/td-activation/owner-activation.test.ts`
- `tests/applicant/journey.test.ts`
- `tests/security/technical-director-bootstrap-manifest.test.ts`

## 4. Verification

| Gate | Result |
| --- | --- |
| Migration stack PGlite validation | Passed |
| Membership approval database tests | 32 tests passed across 4 focused suites |
| Technical Admin workspace/UI tests | 87 tests passed across 12 suites |
| `npm run lint` | Passed; 11 pre-existing warnings |
| `npm run typecheck` | Passed |
| `npm run arch:check` | Passed; 206 modules, 591 dependencies, 0 violations |
| `npm run build` | Passed |
| `npm run security:bundle-scan` | Passed; 73 client files |
| `npm run secrets:scan` | Passed; 347 files |

## 5. Outstanding deployment and acceptance

- Controlled application of migration `20261212110000_technical_admin_membership_approval_authority.sql` to the development/test Supabase project is required.
- Production Supabase project `bpooqfgadtbyeduapwyi` was not accessed or modified.
- Managed Supabase role, JWT, RLS and live concurrency behavior remains pending authorized staging verification.
- Live browser acceptance remains pending.
- No new safeguarding access was granted.
- Secretary and President approval permissions remain unchanged.
