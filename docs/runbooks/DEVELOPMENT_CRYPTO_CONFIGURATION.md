# Local development cryptographic configuration

This procedure applies only to the local development environment. It does not provision
production secrets or change Supabase settings. Keep all values in the Git-ignored
`.env.local` file or an approved secret store. `.env.example` contains names and placeholders
only.

## Required settings and formats

| Variable                                     | Required value                                                                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CYON_DOB_LOCAL_KEYRING_JSON`                | JSON object mapping each key ID to the standard Base64 encoding of a random 32-byte AES-256 key-encryption key (KEK). Key IDs match `[A-Za-z0-9._-]{1,80}`.                          |
| `CYON_DOB_LOCAL_ACTIVE_KEY_ID`               | A key ID present in `CYON_DOB_LOCAL_KEYRING_JSON`. The application uses this KEK for newly encrypted DOB envelopes; keep prior IDs and keys available to decrypt existing envelopes. |
| `CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64`  | Canonical standard Base64 encoding of an independent random key of at least 32 bytes. Used only for new submission DOB commitments.                                                  |
| `CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64` | Canonical standard Base64 encoding of at least 32 random bytes. It must match the development database verifier secret already provisioned in Supabase Vault.                        |

The keyring is local-development/test only. Production uses the managed KMS provider and
must not use these local key settings. Submission integrity and approval verification use
different keys. The approval HMAC must match the development Vault entry. The submission key
is never stored in Vault and must not be derived from or reused as the approval key.

## Create a local DOB KEK

Run this PowerShell block from the repository root. It checks that `.env.local` targets the
development project, refuses to overwrite any existing crypto configuration, generates one
random 32-byte KEK, and appends it directly to the ignored file. It prints no key material.

```powershell
$envPath = Join-Path (Get-Location) '.env.local'
if (-not (Test-Path -LiteralPath $envPath)) { throw 'Create .env.local from .env.example first.' }
git check-ignore -q -- .env.local
if ($LASTEXITCODE -ne 0) { throw '.env.local is not ignored by Git.' }
$content = Get-Content -LiteralPath $envPath -Raw
if ($content -notmatch '(?m)^APP_ENV=development\s*$') { throw 'APP_ENV must be development.' }
if ($content -notmatch '(?m)^NEXT_PUBLIC_SUPABASE_URL=https://crfcglxcsnmeovnipnko\.supabase\.co\s*$') { throw 'The configured Supabase URL is not the approved development project.' }
if ($content -match '(?m)^\s*(CYON_DOB_LOCAL_KEYRING_JSON|CYON_DOB_LOCAL_ACTIVE_KEY_ID|CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64)\s*=') { throw 'Crypto settings already exist; preserve and review them instead of overwriting.' }
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = [byte[]]::new(32)
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$encodedKey = [Convert]::ToBase64String($bytes)
[Array]::Clear($bytes, 0, $bytes.Length)
$keyId = 'dev-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
$ring = @{ $keyId = $encodedKey } | ConvertTo-Json -Compress
Add-Content -LiteralPath $envPath -Value @('', "CYON_DOB_LOCAL_KEYRING_JSON=$ring", "CYON_DOB_LOCAL_ACTIVE_KEY_ID=$keyId")
Remove-Variable encodedKey, ring, keyId
```

Do not remove old ring entries when rotating a KEK: old DOB envelopes carry their key ID
and require the corresponding old KEK for decryption. This command intentionally refuses
to overwrite existing crypto settings.

## Configure submission and approval HMAC keys

Generate two independent random 32-byte keys using the approved OS cryptographic RNG. Do not
derive one from the other. Keep both values only in ignored `.env.local` and the approval key
in the development Supabase Vault secret `cyon-approval-eligibility-hmac-key`. Use the Vault
dashboard for project `crfcglxcsnmeovnipnko`; never select `vault.decrypted_secrets` or put
the key in SQL text, shell arguments, logs, chat or source control. Stop the local application
while coordinating a replacement. Set the matching approval key locally and in Vault as one
cutover; verify only secret presence metadata, then restart. The submission key is local/server
configuration only. A mismatch between local approval key and Vault makes approval fail closed.

Existing development `submission_idempotency` records use digest version 1 and are retained.
New records use version 2 with the dedicated submission key. The four assessed development
legacy records remain unchanged. Since the original approval key is unavailable, a retry that
matches one of those version 1 records fails closed with a message to contact support; it is
not treated as a replay and no replacement application is created. Keep version 1 support and
its explicit failure path until all environments and legacy records are assessed and an
approved retention/recovery policy permits removal.

## Validate before starting the app

Run:

```powershell
npm run crypto:validate
```

The command loads `.env.local`, confirms `APP_ENV=development` and the exact development
Supabase project, then initializes the DOB, submission-integrity and approval providers.
Output reports only success or the names of missing/malformed settings. It never prints key
IDs, key lengths, encodings, or secret values. Run it after configuration and restart the
development server after changing environment settings.
