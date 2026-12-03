# Sprint 3 Stage 3.6 — Staff-Facing Review Interface Refinements

**Status:** Local implementation and verification complete; ready for Stage 3.7 after owner authorization  
**Branch:** `development`  
**HEAD at inspection:** `80da1cb8faa3604f319cf0c36ac87ccd2a3a6fb7`  
**Hosted Supabase / production:** Not accessed  
**Git staging / commit / push:** None

## Scope and inspection findings

Stage 3.6 refined the existing staff-facing review pages and decision controls. It did not recreate the review backend, change database projections, add permissions, or add hosted functionality.

The queue already used authenticated server data access, server-side search and status filters, a bounded page size, and keyset cursors. The client component kept page cursor history, but recorded the wrong cursor index; navigating backward could return to the first page instead of the immediately preceding page. While a refresh was in flight or after a refresh failed, the previous page remained visible without clear stale-data labeling. The empty state did not distinguish an empty queue from a filter/search miss.

The detail page already grouped applicant fields and used the role-projected server response. The decision panel already used native form controls, native confirmation, backend operation IDs, repeated-click protection, safe response messages, and server-side revalidation. The confirmation did not identify the application or explain approval’s member/account boundary. Whitespace-only rationales could pass the browser's `required` check and fail later at the server. The repository has no DOM interaction or automated accessibility-test library configured; React server-rendered markup and pure behavior tests are used for the checks available locally.

## Implementation

### Review queue

- Fixed per-page cursor history and added a focused regression test. The cursor used to load each page is now stored at that page's index, allowing Previous to return to the correct page and discarding stale forward cursors after backward navigation.
- The queue indicates loading with `aria-busy` and a status announcement. Existing rows are hidden during refresh and after a failed refresh, so old results are not presented as current.
- Added a retry action to the safe generic error state.
- Empty results now distinguish “no applications currently require review” from “no applications match these filters.”
- Status is rendered as a labeled text badge using the existing submitted/under-review/on-hold values. Search/filter controls are disabled during a request. Existing server-side bounded pagination, search, filtering and parish authorization remain unchanged.

### Application detail

- Rendered application status as a readable text badge, with distinct text labels for screening outcomes and a clearer label for the status-only eligibility gate.
- Kept the existing grouped detail sections, public application reference, back-to-queue link and role-specific field projection. No internal application UUID, DOB, age, consent evidence, safeguarding information or audit rows were added to the UI.
- The action panel still receives only the public reference, status, screening outcome and permitted status-only consent gate; it does not receive the applicant detail object.

### Approval and rejection UX

- Native confirmation now names the public application reference. Approval confirmation explains that the protected decision creates or associates a member but does not activate a Supabase Auth account. Rejection confirmation states that the entered reason will be recorded.
- Whitespace-only decision and screening rationales are rejected client-side with an associated, announced validation message. The 2,000-character server limit is reflected in the form; optional evidence reference guidance reflects its 500-character limit.
- Safe HTTP/network failures use an alert announcement, success uses a polite status announcement, and action buttons have touch-friendly minimum height. The server/database remain authoritative for authorization, eligibility, consent, idempotency and transaction behavior.
- The existing operation key/retry behavior and native confirmation control were preserved; no new dialog framework or dependency was introduced.

### Responsive design, accessibility and privacy

The existing responsive grid and breakpoint classes were preserved. Queue controls and action buttons retain mobile-friendly minimum heights; status meaning is conveyed in text as well as color. Native labels, buttons, links, required fields, `aria-invalid`, `aria-describedby`, `aria-busy`, and live status/error announcements are used. No automated axe/browser keyboard/focus or real-device viewport testing is available in the repository tooling, so no accessibility-compliance claim is made.

The PRO projection remains the existing status-only consent gate with no consent evidence. The protected detail function continues to omit sacramental and other restricted fields from PRO responses; the detail view renders only fields present in the authorized projection. No client-side role check is used as a security boundary.

## Stage 3.5 limitation carried forward

The Stage 3.5 limitation remains open: a caller invoking an exposed decision RPC directly can receive a database denial without a transaction-persistent failure-audit event. The database still denies the operation; the HTTP workflow's separate failure recorder is best-effort. Stage 3.6 did not add UI logging or change the audit system. Hosted managed-role, RLS, KMS/Vault, cache and service-role behavior remain unverified.

## Files changed for Stage 3.6

- `modules/membership-review/presentation/review-queue.tsx`
- `modules/membership-review/presentation/review-application-detail.tsx`
- `modules/membership-review/presentation/review-decision-panel.tsx`
- `modules/membership-review/presentation/queue-cursor.ts` (new pure cursor-history helper)
- `tests/membership-review/queue-cursor.test.ts`
- `tests/membership-review/presentation.test.ts`
- `docs/planning/SPRINT_ROADMAP.md`
- `docs/planning/REQUIREMENTS_TRACEABILITY.md`
- `docs/planning/OPEN_DECISIONS.md`
- `docs/planning/SPRINT_3_STAGE_3_6_IMPLEMENTATION_REPORT.md`

No migrations, database schemas, APIs, authorization services, permissions, audit systems, applicant registration flows, or hosted resources were changed.

## Tests and quality gates

| Check                                    | Result                                                                                                                                                     |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Focused review/database regression tests | Passed after final code correction: 6 files / 38 tests                                                                                                     |
| Full serial test suite                   | Passed: 63 files / 469 tests. This run preceded a final TypeScript-only return-type correction; the affected focused suite was rerun afterward and passed. |
| Typecheck                                | Passed after final code correction                                                                                                                         |
| Lint                                     | Passed after final code correction: 0 errors, 11 existing warnings in `tests/membership-application/photo-cleanup.test.ts`                                 |
| Architecture check                       | Passed: 137 modules, 354 dependencies cruised, no violations                                                                                               |
| Production build                         | Passed: `next build`                                                                                                                                       |
| Bundle scan                              | Passed: 46 client files checked                                                                                                                            |
| Secret scan                              | Passed: 238 files checked                                                                                                                                  |
| Targeted formatting                      | Passed for changed TS/TSX files and Stage 3.6 report                                                                                                       |
| `git diff --check`                       | Passed; Git emitted only LF-to-CRLF working-copy notices for pre-existing modified files                                                                   |

The complete suite was run serially because the repository's prior default parallel run exhausted Node/V8 memory while launching multiple PGlite databases. Stage 3.6 full-suite result: 63 files / 469 tests. After that run, typecheck identified and the implementation corrected a readonly return-type mismatch in the cursor helper; the focused review/database suite was rerun after that correction (6 files / 38 tests), and typecheck, lint, build and other quality gates passed on the corrected tree.

## KILL-CRITIC and remaining limitations

Review focused on cursor back-navigation, stale queue display, safe search/filter behavior, presentation-only status labels, confirmation clarity, repeated submissions, whitespace-only reasons, role-projected sensitive fields and preserving the decision/audit boundary. The cursor history defect and stale-result presentation were corrected. Focused tests cover cursor history and server-rendered labels/field bounds; existing database and route tests continue to cover authorization and decision boundaries.

**KILL-CRITIC: PASS — READY FOR STAGE 3.7**

Interactive browser behavior, real viewport rendering, assistive-technology behavior, hosted configuration and direct-RPC denial telemetry remain limitations. Stage 3.7 and Stage 3.8 have not started. No applicant intake, cleanup, retention enforcement, photo deletion, hosted operation, production operation, Git staging, commit, push or deployment occurred.
