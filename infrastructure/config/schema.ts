import { z } from "zod";
export { parseEnv } from "./public-schema";
export type { PublicEnv } from "./public-schema";

export const APP_ENVIRONMENTS = ["development", "test", "staging", "production"] as const;
export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];

/** Server-only, non-secret configuration. */
export const serverEnvSchema = z.object({
  /** Explicit deployment identity. NODE_ENV is not enough: Vercel previews also run NODE_ENV=production. */
  APP_ENV: z.enum(APP_ENVIRONMENTS).default("development"),
  /** Applicant identity creation is opt-in and limited to development until hosted gates are verified. */
  APPLICANT_REGISTRATION_ENABLED: z.enum(["true", "false"]).default("false"),
  /** Membership submission stays disabled unless explicitly enabled in development. */
  MEMBERSHIP_APPLICATION_SUBMISSION_ENABLED: z.enum(["true", "false"]).default("false"),
  /** Trusted server-only UUID for the sole operational CYON parish. */
  CYON_ACTIVE_PARISH_ID: z.string().uuid().optional(),
  /** HMAC key for the scheduled, server-only draft-photo cleanup invocation. */
  MEMBERSHIP_PHOTO_CLEANUP_HMAC_SECRET: z.string().min(43).optional(),
  /** HMAC key for the scheduled, server-only member account provisioning worker. */
  MEMBER_ACCOUNT_PROVISIONING_HMAC_SECRET: z.string().min(43).optional(),
  /** Optional explicit Supabase project ref for server-side provisioning provenance. */
  CYON_SUPABASE_PROJECT_REF: z
    .string()
    .regex(/^[a-z0-9]{10,40}$/)
    .optional(),
  /** Optional local/test-only KEK ring JSON, keyed by non-secret key id. Never use as production KMS. */
  CYON_DOB_LOCAL_KEYRING_JSON: z.string().optional(),
  /** Active local/test KEK id. */
  CYON_DOB_LOCAL_ACTIVE_KEY_ID: z
    .string()
    .regex(/^[a-zA-Z0-9._-]{1,80}$/)
    .optional(),
  /** Server-only HMAC key shared with the private database verifier via Supabase Vault. */
  CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64: z.string().optional(),
  /** Server-only key for privacy-preserving submission idempotency commitments. */
  CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64: z.string().optional(),
});

/** Privileged secrets. Server-only. Never logged, never NEXT_PUBLIC_. */
export const privilegedEnvSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type PrivilegedEnv = z.infer<typeof privilegedEnvSchema>;
