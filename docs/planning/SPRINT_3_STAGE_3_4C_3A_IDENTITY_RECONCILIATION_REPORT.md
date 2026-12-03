# Sprint 3.4C.3A — Existing Pending Application & Identity Reconciliation

## Stage status

**IDENTITY RECONCILIATION: CONDITIONAL — SPECIFIC EVIDENCE REQUIRED**

This was an inspection and evidence-verification stage. No hosted write, application-status read RPC, identity linkage, account activation, member creation, approval/rejection, or Technical Director provisioning was performed. No source, migration, test, or existing document was changed in this stage; this report is the sole new artifact.

## Repository baseline and evidence boundary

- Branch: `development`
- HEAD: `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`
- The working tree was already dirty with unrelated prior Sprint 3 source, migration, test, and documentation work. It was preserved; nothing was staged.
- The Project Owner's statement that an existing application is pending review is recorded here as **owner-confirmed**, not as a database query result.
- The supplied prior read-only evidence says the development Auth UID exists, no `public.user_accounts` row matches it, and the canonical parish row exists. Those are accepted prior evidence inputs; this stage did not re-query them successfully.
- Historical note: an earlier prompt gave `nwankwolin9@gmail.com`, while the owner-confirmed C2 record and local bootstrap target used `nwankwolinus9@gmail.com`. Stage 3.4C.9 confirms the latter is the only approved TD email and the former was erroneous. The discrepancy recorded at this stage is superseded; this stage did not change the target binding or attempt identity verification.

## Application discovery and current status

The actual application table is `membership_private.applications`, defined in `supabase/migrations/20261109100000_membership_application_foundation.sql`. Its owner key is `applicant_auth_id` referencing `auth.users(id)`. Status values include `submitted`, `under_review`, `on_hold`, `approved`, `rejected`, `withdrawn`, and `closed`; the schema alone does not provide a staff review transition workflow.

The exact application UUID and current persisted status **could not be independently verified**. No application row with this UID is present in repository fixtures or source-controlled data; that does not prove the hosted row is absent. The permitted read-only REST request to the exact development endpoint failed before an HTTP response because DNS resolution returned `ENOTFOUND crfcglxcsnmeovnipnko.supabase.co`. The local process had no database URL, and the private application schema has no direct PostgREST grants. The applicant overview RPC was deliberately not called: despite its read-oriented name, its SQL inserts a security-audit event and may delete an expired draft, so it is not a read-only operation for this stage.

Accordingly, application ownership by the supplied UID and the persisted `pending`/`submitted` status are not technically verified in this report. The owner-confirmed pending-review state remains the operative report of business context and has not been altered.

## Personal data and identity relationships

- `membership_private.application_data.applicant_payload` stores the submitted non-DOB application fields as JSONB. The schema rejects DOB keys in that payload.
- DOB was designed for a separate `dob_envelope` and `kms_key_version`; the submission migration makes both nullable while the managed encryption work is unavailable. This stage did not read applicant payload or evidence.
- Applicant photos use the separate photo workflow and are not member identity fields.
- `public.members` holds only member UUID, parish UUID/type, membership status, and timestamps. It has no personal identity attributes.
- `public.user_accounts` links one Auth UID to one member UUID and keeps `account_status` separate from `members.membership_status`.
- `membership_private.applications` has no `member_id` column or member foreign key. There is no persisted application-to-member relationship in the inspected schema.
- No member UUID can be attributed to the Project Owner from repository evidence. The owner-confirmed fact of real-world CYON membership does not identify a database row. No unrelated member was selected.

## Actual lifecycle in the repository

1. The submission function validates a confirmed Auth identity and parish, then creates the application, application data, history, security audit, and idempotency evidence in one transaction. It does not create a member or `user_accounts` row. See `supabase/migrations/20261112100000_membership_application_submission.sql` and the consent-aware wrapper in `supabase/migrations/20261126100000_executive_authorization_and_consent_verification.sql`.
2. Applicant status retrieval uses `public.get_my_membership_application_overview(...)`, called by `modules/membership-application/infrastructure/supabase-applicant-application-repository.ts`. It is an applicant overview operation, not a staff queue or review API.
3. The database allows an `approved` status only with `screening_outcome = 'not_duplicate'`, and the later consent trigger blocks approval when required consent is not verified. These are guards, not an implemented authorized human approval workflow. No review-decision RPC or code path that creates/associates a member on approval was found in the inspected source/migrations.
4. The C2 `link_existing_auth_user_to_member` RPC is a distinct server-side account-link operation. It requires an existing confirmed Auth identity and an already-existing active member in the canonical parish; it creates only a `pending_activation` user account. It does not create a member and is not coupled to application approval.
5. Account activation is a separate C2 RPC and changes account status only. Technical Director appointment and explicit grants are separate again, through the signed one-time bootstrap; account existence/linkage does not imply executive authority.

## Read-only query and source inspection executed

- Read repository state and migration/schema/source files, including the identity foundation, application foundation, submission, applicant status, consent and identity-provisioning migrations, applicant session/application adapters, and Stage 3.4C.2 reports/bootstrap documents.
- Checked environment variable names without printing values. `.env.local` contains a development Supabase URL and service-role credential, but no database URL. The only attempted hosted operation was an HTTP **GET** to the exact development endpoint for minimal application/account/parish columns. DNS failed before a request reached Supabase. No secret values or applicant payloads were printed.
- `npx supabase db query --help` could not run because the Supabase CLI attempted to write telemetry outside the workspace and the filesystem rejected it (`EPERM`). No CLI query or database mutation occurred.
- No tests were run for this stage: local PGlite fixtures cannot establish the hosted application's UUID, status, or identity relationship, and running the applicant overview RPC would not be strictly read-only.

## Security and KILL-CRITIC findings

- The private application schema is default-deny with direct grants revoked. Applicant status access is routed through a server-side service-role RPC, so that RPC's application-level identity input and its side effects matter; it was not misused as an administrative read-only query.
- The application schema has no member FK, no review operation implementation, and no approval/member transaction. Do not interpret a status constraint or consent trigger as a complete approval workflow.
- The C2 account-link RPC cannot safely be used to reconcile this pending application: it requires an already identified active member UUID and creates an account link independently of review. Neither the member UUID nor evidence linking that row to the applicant is available here.
- The local Technical Director bootstrap subject email conflicts with the email in this stage's supplied identity details, despite the shared Auth UID. Bootstrap must remain unused until the intended identity is reconciled from authoritative development Auth evidence.
- The local legacy first-identity provisioning RPC remains disabled by the later development migration and is production-bound historically; it must not be reused.
- No application status, account status, member status, role, grant, or hosted data was changed.

**KILL-CRITIC: CONDITIONAL — hosted application row and identity/email/member attribution remain unverified**

## Exact next operational step

Using an authorized read-only database connection to development (not the mutating applicant overview RPC), query `membership_private.applications` by the exact supplied Auth UID and return only application UUID, `applicant_auth_id`, parish UUID/type, status, screening outcome, predecessor ID, submission time, and creation time. Verify the Auth user's confirmed email from `auth.users` in the same read-only evidence session to reconcile the email discrepancy. Then inspect only candidate member UUID, parish/type, membership status and account linkage; do not infer person-level identity from the `members` table. A legitimate member-to-person attribution requires approved identity evidence and the authorized review process. Preserve the application as pending review throughout.

No account link or Technical Director bootstrap should follow until those read-only findings and the applicable membership approval/identity evidence are resolved through the separately authorized process. No resubmission is indicated or requested.

## Addendum — exact portal reference supplied

The Project Owner subsequently supplied exact portal reference `01664c9e-fbdf-4f11-ab15-e033e98994e7` and the portal display: `submitted`, submitted 12 November 2026, with the message that it was received and not yet reviewed. This is owner-provided portal evidence, not a fresh hosted database read.

Repository code establishes how that reference maps: `membership_private.applications.public_reference` is unique; `get_my_membership_application_overview(...)` selects the applicant's application and returns `v_application.public_reference` as JSON `reference` and the stored `v_application.status` unchanged as JSON `status` (`supabase/migrations/20261109100000_membership_application_foundation.sql`, `supabase/migrations/20261113100000_membership_application_drafts_and_status.sql`). The applicant repository validates `reference` as UUID and status as the exact enum, and the dashboard displays the status and reference unchanged (`modules/membership-application/infrastructure/supabase-applicant-application-repository.ts`, `components/applicant/applicant-dashboard.tsx`). Thus the portal's observed `submitted` label maps to the internal `submitted` enum; the live row's current persisted value remains unverified. The public reference is not the internal `applications.id`.

The authenticated applicant page obtains the current verified Auth user using `auth.getUser()` and passes that server-derived UID into the overview path (`modules/applicant-auth/infrastructure/supabase-applicant-session.ts`, `modules/applicant-auth/application/verify-applicant-session.ts`, `app/applicant/page.tsx`). The database query is constrained by `applicant_auth_id` and parish. This is the implemented ownership path; this stage has not verified that the specific live row stores the supplied UID.

A second strictly read-only HTTP GET was attempted against the exact approved development endpoint, selecting only minimal application metadata and filtering on `public_reference = 01664c9e-fbdf-4f11-ab15-e033e98994e7` in the actual `membership_private` schema. DNS again failed with `ENOTFOUND crfcglxcsnmeovnipnko.supabase.co` before HTTP, so there is no result set and no evidence that the row is absent. No application status RPC was called.

### Exact read-only verification still required

Through an authorized read-only SQL session to development, query the actual `membership_private.applications` table first by the exact `public_reference = '01664c9e-fbdf-4f11-ab15-e033e98994e7'` alone. Return only internal `id`, `public_reference`, `applicant_auth_id`, parish UUID/type, `status`, screening outcome, predecessor ID, `submitted_at`, and `created_at`. Compare the returned owner UID with `5cb21e18-b2db-4729-a981-d080b52f936c`; if it differs, stop ownership reconciliation and do not inspect or expose additional applicant details. In the same read-only session, confirm the Auth email for the supplied UID (to resolve the conflicting owner-provided email strings), and inspect whether that UID already has an account; if so, follow only its member FK to inspect member UUID, parish/type, and membership status. Do not enumerate unrelated applicants or infer person identity from member rows. Preserve the application without changes.

The current disposition remains **IDENTITY RECONCILIATION: CONDITIONAL — SPECIFIC EVIDENCE REQUIRED**. The supplied portal evidence supports the stated application reference and displayed `submitted` status; exact hosted ownership, internal row UUID, current database status, member attribution, and account relationship remain unverified.
