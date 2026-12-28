# Protected Date of Birth and Approval Eligibility

## Status

Local implementation for Stage 3.4C.5. This document does not claim a hosted KMS/Vault secret, hosted migration, reviewer endpoint, or operational approval has been activated.

## Data flow

Applicant DOB remains transient in the server submission request. The submission composition encrypts it before the protected database RPC and removes it from the ordinary applicant payload. `membership_private.application_data.dob_envelope` stores the versioned envelope and `kms_key_version` records the key identifier. The private table has no API-role access. The authenticated ciphertext is context-bound using AAD containing the format label, applicant Auth UID, and parish UUID. A database guard permits a one-time fill for legacy null envelopes, then rejects envelope or key-version changes and all payload/photo edits through that update path.

The version 1 JSON envelope contains `v`, `alg` (`A256GCM`), `keyId`, `wrappedDek`, `nonce`, `ciphertext`, and `tag`. A random 256-bit data key encrypts each date with AES-256-GCM and a fresh 96-bit nonce. The data key is wrapped by the configured key provider; no plaintext DOB, data key, or key-encryption key is persisted. Tampering, malformed payloads, an unknown key ID, context mismatch, or decryption failure blocks approval. The review page receives only the server-calculated age; DOB and cryptographic material are never included in the browser response.

## Key providers

- Development/test: `LocalDevelopmentDataKeyProvider` accepts an out-of-band JSON keyring and active key ID. Each key must be canonical base64 for exactly 32 bytes. It is available only when `APP_ENV` is `development` or `test`; there is no generated permanent key or production fallback.
- Managed environments: `ManagedKmsDataKeyProvider` adapts an injected managed KMS client that generates and unwraps data keys. Production fails closed unless a provider is installed. No cloud SDK, credentials, or hosted KMS resource is provisioned by this stage.
- Submission integrity: the server creates a stable keyed DOB commitment with `CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64`, using standard Base64 for at least 32 random bytes and the `cyon-dob-submission-commitment-v1:` domain. It is independent of the approval key. Missing or malformed material blocks new submission before the RPC.
- Approval signing: the server signs a short-lived (60 second) eligibility assertion with `CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64`. The matching database verification secret must be provisioned separately in Supabase Vault under `cyon-approval-eligibility-hmac-key`. Missing/mismatched material blocks approval; submission does not initialize this provider.

Local configuration names are `CYON_DOB_LOCAL_KEYRING_JSON`, `CYON_DOB_LOCAL_ACTIVE_KEY_ID`, `CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64`, and `CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64`. Keep values in an ignored local environment file or approved server-side secret store; never commit them or prefix them with `NEXT_PUBLIC_`.

Submission idempotency records carry a digest version. Existing version 1 records are preserved and never reclassified. New submissions use version 2 and the dedicated submission key. Because the original approval key used by version 1 is unavailable, a retry matching a version 1 idempotency record fails closed with an instruction to contact support; the RPC does not compare a new digest as if it were the old one. Version 1 compatibility can sunset only after all environments are assessed and legacy records are no longer needed under an approved recovery/retention policy. The database stores and compares opaque digests; it does not cryptographically recompute or authenticate their contents.

## Rotation and recovery

Add a new key ID to the managed/local keyring, set it active for new encryptions, and retain old key IDs for decryption until all protected records are re-encrypted through an authorized migration process. Rotate the submission-integrity key independently; changing it changes future idempotency digests, so records need a digest version and legacy retry policy. Rotate the approval HMAC only as a coordinated server/Vault change; in-flight short-lived assertions can expire during cutover. Do not auto-rotate or retire a key while ciphertext or idempotency records depend on it. Key backup, custody, rotation authorization, recovery testing, and retirement are deployment-specific operational procedures and remain prerequisites before production activation.

## Approval-time eligibility

The server authenticates the reviewer and calls `preflight_membership_application_approval`; the preflight is only an early denial and is not relied on for final authority. A server-only repository reads the encrypted envelope and current consent digest through a service-role-only RPC, decrypts DOB, and applies the shared exact birthday function using the Africa/Lagos date. It produces a signed assertion bound to application, reviewer, operation ID, ciphertext digest, key version, consent snapshot, age band, evaluation date, expiry, and random nonce.

The authenticated approval RPC verifies the HMAC and claim binding, locks the application and consent row, rechecks reviewer permission and recusal, and calls the existing approval implementation in the same database transaction. A trigger on the transition to `approved` requires an assertion ledger row for this transaction, rechecks the ciphertext, key ID, consent snapshot and parish date, and rejects `under16`. The current consent schema stores only an evidence reference and verification metadata; it does not store or inspect an uploaded document. Therefore the application server now fails closed for all applicants aged 16–17 until a protected upload and reviewer-inspection workflow exists. A metadata reference or `verified` flag alone cannot permit approval. The assertion ledger is private, append-only, and unique by operation and nonce. Approval, member creation/association, business history, and successful audit remain atomic. DOB and cryptographic material are not returned to the browser; an authorized reviewer receives only calculated age.

The exact rule is under 16: ineligible; 16–17: verified guardian consent required; 18 and above: eligible without a maximum. A Feb 29 birthday is treated as reaching the next age on March 1 in a non-leap year by the existing month/day comparison. Invalid and future date-only values fail closed.

## Limitations

The database verifies the signed server decision and current record binding; it does not decrypt DOB itself. Therefore the application server and its KMS provider are trusted components. The production KMS adapter must be installed, the HMAC key must be supplied consistently to server and Vault, and relevant Supabase managed-role behavior must be verified before hosted activation. No hosted or production operation has been performed.
