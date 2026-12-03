import "server-only";
import { getServerEnv } from "@/infrastructure/config/server";
import { LocalDevelopmentDataKeyProvider, type DataKeyProvider } from "./dob-envelope";

/** Production KMS integration is injected at the infrastructure composition boundary. */
let managedProvider: DataKeyProvider | undefined;

export function installManagedDobKeyProvider(provider: DataKeyProvider): void {
  managedProvider = provider;
}

export function getDobKeyProvider(): DataKeyProvider {
  const env = getServerEnv();
  if (env.APP_ENV === "development" || env.APP_ENV === "test") {
    const ringText = env.CYON_DOB_LOCAL_KEYRING_JSON;
    const activeKeyId = env.CYON_DOB_LOCAL_ACTIVE_KEY_ID;
    if (!ringText || !activeKeyId) throw new Error("dob_key_provider_unavailable");
    let parsed: unknown;
    try {
      parsed = JSON.parse(ringText);
    } catch {
      throw new Error("dob_key_provider_unavailable");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("dob_key_provider_unavailable");
    }
    const keyring: Record<string, Buffer> = {};
    for (const [id, encoded] of Object.entries(parsed)) {
      if (!/^[a-zA-Z0-9._-]{1,80}$/.test(id) || typeof encoded !== "string") {
        throw new Error("dob_key_provider_unavailable");
      }
      const key = Buffer.from(encoded, "base64");
      if (key.length !== 32 || key.toString("base64") !== encoded) {
        throw new Error("dob_key_provider_unavailable");
      }
      keyring[id] = key;
    }
    return new LocalDevelopmentDataKeyProvider(keyring, activeKeyId);
  }
  if (!managedProvider) throw new Error("dob_kms_provider_unavailable");
  return managedProvider;
}

export function getEligibilityAssertionHmacKey(): Buffer {
  const encoded = getServerEnv().CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64;
  if (!encoded) throw new Error("eligibility_signing_key_unavailable");
  const key = Buffer.from(encoded, "base64");
  if (key.length < 32 || key.toString("base64") !== encoded) {
    throw new Error("eligibility_signing_key_invalid");
  }
  return key;
}
