import "server-only";
import { parseEnv } from "./public-schema";
import { privilegedEnvSchema, serverEnvSchema } from "./schema";

export function getServerEnv() {
  return parseEnv(serverEnvSchema, {
    APP_ENV: process.env.APP_ENV,
    APPLICANT_REGISTRATION_ENABLED: process.env.APPLICANT_REGISTRATION_ENABLED,
    MEMBERSHIP_APPLICATION_SUBMISSION_ENABLED:
      process.env.MEMBERSHIP_APPLICATION_SUBMISSION_ENABLED,
    CYON_ACTIVE_PARISH_ID: process.env.CYON_ACTIVE_PARISH_ID,
    MEMBERSHIP_PHOTO_CLEANUP_HMAC_SECRET: process.env.MEMBERSHIP_PHOTO_CLEANUP_HMAC_SECRET,
    MEMBER_ACCOUNT_PROVISIONING_HMAC_SECRET: process.env.MEMBER_ACCOUNT_PROVISIONING_HMAC_SECRET,
    CYON_SUPABASE_PROJECT_REF: process.env.CYON_SUPABASE_PROJECT_REF,
    CYON_DOB_LOCAL_KEYRING_JSON: process.env.CYON_DOB_LOCAL_KEYRING_JSON,
    CYON_DOB_LOCAL_ACTIVE_KEY_ID: process.env.CYON_DOB_LOCAL_ACTIVE_KEY_ID,
    CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64:
      process.env.CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64,
    CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64:
      process.env.CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64,
  });
}

/** Privileged secrets (service role). Call only from server-side infrastructure code. */
export function getPrivilegedEnv() {
  return parseEnv(privilegedEnvSchema, {
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  });
}
