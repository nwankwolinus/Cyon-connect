import { assertDevelopmentSupabaseTarget } from "@/infrastructure/config/public";
import {
  getDobKeyProvider,
  getEligibilityAssertionHmacKey,
} from "@/modules/membership-application/infrastructure/dob-key-provider";
import { getSubmissionIntegrityHmacKey } from "@/modules/membership-application/infrastructure/submission-integrity-key-provider";

let valid = true;

if (process.env.APP_ENV !== "development") {
  console.error("Crypto validation is limited to APP_ENV=development.");
  valid = false;
}

try {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error();
  assertDevelopmentSupabaseTarget(url, "development");
} catch {
  console.error("NEXT_PUBLIC_SUPABASE_URL must target the CYON development Supabase project.");
  valid = false;
}

try {
  getDobKeyProvider();
} catch {
  console.error(
    "DOB key provider unavailable; check CYON_DOB_LOCAL_KEYRING_JSON and CYON_DOB_LOCAL_ACTIVE_KEY_ID.",
  );
  valid = false;
}

try {
  const key = getSubmissionIntegrityHmacKey();
  key.fill(0);
} catch {
  console.error(
    "Submission integrity key unavailable; check CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64.",
  );
  valid = false;
}

try {
  const key = getEligibilityAssertionHmacKey();
  key.fill(0);
} catch {
  console.error("Eligibility HMAC unavailable; check CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64.");
  valid = false;
}

if (valid) {
  console.log(
    "Development cryptographic providers initialized successfully; no secret values printed.",
  );
} else {
  process.exitCode = 1;
}
