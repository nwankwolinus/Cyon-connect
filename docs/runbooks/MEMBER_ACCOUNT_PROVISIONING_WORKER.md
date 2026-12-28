# Member Account Provisioning Reconciliation Worker

## Status

> **Deployment and scheduling status:**
>
> - Migrations `20261228191000_auto_provision_approved_member_account.sql`, `20261228194500_harden_auto_member_account_provisioning.sql`, and `20261228201500_fix_provisioning_claim_ownership_and_reset_recusal.sql` have been **applied to the development Supabase project** (`crfcglxcsnmeovnipnko`, hosted PostgreSQL `17.11`).
> - `MEMBER_ACCOUNT_PROVISIONING_HMAC_SECRET` has been configured in Netlify for the deployed `development` branch context, **not** yet in Supabase Vault.
> - No automated scheduler (`pg_cron`, Vercel Cron, or external job runner) has been **configured or enabled** yet. Until Vault secrets and a scheduler are explicitly provisioned, only the immediate inline call on membership approval runs.
> - Production (`bpooqfgadtbyeduapwyi`) remains **untouched**.
> - No automatic processing or backfill of previously approved applications has been performed.

---

## Architecture

1. **Atomic intent creation:** `public.decide_membership_application` persists a durable `membership_private.application_account_provisioning` row (`status = 'pending'`) inside the same transaction as the approved decision and member association.
2. **Immediate inline reconciliation:** After the approval transaction commits, `decideMembershipApplication` calls `public.provision_approved_member_account(application_id, reviewer_auth_id, project_ref)` via the server-side `service_role` client.
3. **Background reconciliation worker:** `POST /api/internal/member-account-provisioning` invokes `processAccountProvisioningBatch`:
   - Claims eligible `pending`, `linked`, and retryable `failed` rows (where `applications.status = 'approved'`, `exhausted_at IS NULL`, `next_attempt_at <= clock_timestamp()`, and lease is empty or expired) using `FOR UPDATE OF p SKIP LOCKED`.
   - Default batch limit: `10` (clamped to `[1, 25]`). Default claim lease: `300s` (validated to `[30, 900]`).
   - Re-invokes `public.provision_claimed_member_account(application_id, approved_by_auth_id, project_ref, claim_token)` using the persisted `approved_by_auth_id`, server-resolved `project_ref`, and leased `claim_token`. If another worker has already reclaimed the row, the RPC returns `error_code = 'claim_lost'` without modifying the newer claim.
   - Preserves all existing controlled identity provisioning RPC guarantees (`public.link_existing_auth_user_to_member` and `public.activate_existing_auth_application_account`); never inserts into or updates `public.user_accounts` directly and never assigns executive roles.
   - If an unexpected exception occurs mid-job, calls `public.release_approved_member_provisioning_claim(application_id, claim_token, 'activation_failed')` so the lease is released immediately with bounded backoff.

---

## Configuration

Required server-only environment variables:

| Variable                                  | Purpose                                                                                                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MEMBER_ACCOUNT_PROVISIONING_HMAC_SECRET` | Dedicated HMAC-SHA256 signing secret (minimum 43 characters). Never expose to client code or logs.                                                                                               |
| `CYON_SUPABASE_PROJECT_REF`               | Explicit Supabase project reference (`^[a-z0-9]{10,40}$`). When omitted, derived from `NEXT_PUBLIC_SUPABASE_URL` when its hostname matches `<ref>.supabase.co`. Required for local/custom hosts. |
| `SUPABASE_SERVICE_ROLE_KEY`               | Existing server-only Supabase service-role key (used exclusively on the server to call `service_role`-only RPCs).                                                                                |

Optional database-level project pinning (recommended in hosted environments):

- Store `cyon-project-ref` in Supabase Vault (`vault.decrypted_secrets`). When present, `identity_private.is_valid_provisioning_project_ref(text)` rejects any `p_project_ref` that does not match it.

---

## Authentication and Invocation

`POST /api/internal/member-account-provisioning` mirrors the existing `membership-photo-cleanup` HMAC + replay-protection protocol.

- **Max body size:** `1024` bytes (enforced via `readBoundedRequestBody` before parsing).
- **JSON body (strict):**
  ```json
  { "timestamp": "<10-digit unix seconds>", "requestId": "<uuid>" }
  ```
- **Required headers:**
  - `content-type: application/json`
  - `x-cyon-provisioning-timestamp`: exact 10-digit Unix timestamp string (must match body; max clock skew `300s`).
  - `x-cyon-provisioning-request-id`: UUID (must match body; single-use enforced in `membership_private.account_provisioning_request_replays`).
  - `x-cyon-provisioning-signature`: lowercase/hex HMAC-SHA256 of `"${timestamp}.${requestId}"` using `MEMBER_ACCOUNT_PROVISIONING_HMAC_SECRET` (verified with `timingSafeEqual`).
- **Response codes:**
  - `200`: `{ claimed, activated, alreadyActive, blocked, failed, exhausted, claimLost, released }` (no PII, `cache-control: no-store`, `x-content-type-options: nosniff`).
  - `400`: Malformed JSON or interrupted body.
  - `401`: Missing, invalid, stale, or replayed HMAC request.
  - `413`: Body exceeds 1024 bytes.
  - `503`: Secret/project ref unconfigured or repository unavailable.

---

## Retry Policy and Terminal States

- **Retryable states:** `pending`, `linked`, `failed` (with `exhausted_at IS NULL`).
- **Permanent blocker states (excluded from automatic worker claims):**
  - `blocked_missing_identity` (`auth_user_missing`)
  - `blocked_unconfirmed_email` (`email_not_confirmed`)
  - `blocked_account_conflict` (`account_conflict`, `member_scope_mismatch`)
  - These keep the approved membership intact and require the underlying identity/email/account condition to be resolved before retrying.
- **Transient failure backoff (`membership_private.compute_provisioning_retry_at`):**
  - Base delay: `1 minute`
  - Exponential factor: `2^(attempt_count - 1)`
  - Cap: `6 hours`
  - Jitter: uniform `±20%` (`0.8 + random() * 0.4`)
- **Maximum attempts:** `8`. On the 8th transient failure, `status` transitions to `'exhausted'`, `exhausted_at` is recorded, and automatic claiming stops.
- **Duplicate prevention:**
  - Row claim uses `FOR UPDATE OF p SKIP LOCKED` with a random `claim_token` and `claimed_until` lease.
  - Expired leases (`claimed_until <= clock_timestamp()`) are automatically eligible for reclaim after a worker crash.
  - Provisioning RPC acquires advisory transaction locks on both `application-account-link:<auth_user_id>` and `application-account-member:<member_id>` and locks `user_accounts` / `members` rows.
  - Already-active accounts linked to the same member return `provisioning_status = 'active'`, `was_already_active = true` with zero duplicate rows.

---

## Scheduling (Infrastructure Required — Not Yet Enabled)

To enable automatic reconciliation in the development environment (where migrations `20261228191000`, `20261228194500`, and `20261228201500` are already applied), provision one of the following **outside this repo** once separately approved:

1. Store `MEMBER_ACCOUNT_PROVISIONING_HMAC_SECRET` in the app server environment and matching Vault secret (`member_account_provisioning_hmac_secret`), plus the HTTPS worker endpoint in Vault (`member_account_provisioning_url`).
2. Example `pg_cron` + `pg_net` schedule (every 5 minutes — **not installed automatically**). Mirrors the established `membership_private.invoke_membership_photo_cleanup()` pattern:
   ```sql
   -- Example only; do NOT execute until migrations, Vault secrets, and app env vars are deployed.
   create or replace function membership_private.invoke_member_account_provisioning()
   returns bigint
   language plpgsql
   security definer
   set search_path = ''
   as $$
   declare
     v_url text;
     v_secret text;
     v_timestamp bigint := floor(extract(epoch from clock_timestamp()))::bigint;
     v_request_id uuid := pg_catalog.gen_random_uuid();
     v_signature text;
   begin
     select decrypted_secret into v_url
       from vault.decrypted_secrets
      where name = 'member_account_provisioning_url';
     select decrypted_secret into v_secret
       from vault.decrypted_secrets
      where name = 'member_account_provisioning_hmac_secret';
     if v_url is null or v_url not like 'https://%'
        or v_secret is null or length(v_secret) < 43 then
       raise exception 'Member account provisioning Vault configuration is missing or invalid';
     end if;
     v_signature := encode(extensions.hmac(
       convert_to(v_timestamp::text || '.' || v_request_id::text, 'UTF8'),
       convert_to(v_secret, 'UTF8'),
       'sha256'
     ), 'hex');
     return net.http_post(
       url := v_url,
       body := jsonb_build_object('timestamp', v_timestamp::text, 'requestId', v_request_id::text),
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'x-cyon-provisioning-timestamp', v_timestamp::text,
         'x-cyon-provisioning-request-id', v_request_id::text,
         'x-cyon-provisioning-signature', v_signature
       ),
       timeout_milliseconds := 5000
     );
   end;
   $$;

   alter function membership_private.invoke_member_account_provisioning() owner to postgres;
   revoke all on function membership_private.invoke_member_account_provisioning()
     from public, anon, authenticated, service_role;

   select cron.schedule(
     'cyon-member-account-provisioning',
     '*/5 * * * *',
     'select membership_private.invoke_member_account_provisioning()'
   );
   ```

---

## Monitoring and Operator Recovery

### Aggregate health summary (non-PII, `service_role` only)

```sql
select public.get_approved_member_provisioning_summary();
```

Returns JSON with:

- `counts`: per-status row counts (`pending`, `linked`, `active`, `blocked_*`, `failed`, `exhausted`).
- `expiredLeases`: incomplete rows whose `claimed_until <= clock_timestamp()` (signals crashed or hung workers).
- `oldestIncompleteAt`: earliest `created_at` among non-`active` rows.

### Identifying stuck or exhausted records

Inspect non-PII columns only using `service_role` / privileged DB access:

```sql
select application_id, org_unit_id, status, last_error_code, attempt_count,
       next_attempt_at, claimed_until, exhausted_at, updated_at
from membership_private.application_account_provisioning
where status <> 'active'
order by updated_at asc
limit 50;
```

### Recovering exhausted retries

Once the root cause is resolved, an authorised non-recused executive (`membership_application.approve` or `executive.role.assign` in the application's parish, and not the applicant or a recused reviewer) can reset an `'exhausted'` row via the `service_role`-only RPC:

```sql
select public.reset_exhausted_member_provisioning(
  '<application_id>'::uuid,
  '<authorized_actor_auth_user_id>'::uuid
);
```

This resets `attempt_count` to `0`, clears `exhausted_at` / claim fields, restores status to `'linked'` (if `account_id` exists) or `'pending'`, makes it immediately due, and writes a `membership_application.account_provisioning_reset` entry to `membership_private.security_audit_events`.

---

## Local Testing Without Real Applicants

- **Unit & PGlite DB tests:**
  ```powershell
  npx vitest run tests/database/auto-member-account-provisioning.test.ts tests/membership-application/auto-account-provisioning.test.ts tests/membership-application/account-provisioning-worker.test.ts tests/membership-application/account-provisioning-route.test.ts
  ```
- **Independent-connection PostgreSQL concurrency tests:** Execute against an ephemeral local PostgreSQL instance (never production or hosted databases) with at least two separate backend PIDs to validate `SKIP LOCKED` claiming, advisory locking, lease expiry, and activation-failure recovery.
