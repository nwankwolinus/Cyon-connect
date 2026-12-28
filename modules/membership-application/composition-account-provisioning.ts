import "server-only";
import { getSupabaseUrl } from "@/infrastructure/config/public";
import { createConsoleLogger } from "@/infrastructure/logging/console-logger";
import { getConfiguredSupabaseProjectRef, getMemberAccountProvisioningSecret } from "./composition";
import { verifyAndConsumeCleanupRequest } from "./application/cleanup-request-auth";
import {
  processAccountProvisioningBatch,
  type ProvisioningBatchCounts,
} from "./application/process-account-provisioning";
import { createSupabaseAccountProvisioningRepository } from "./infrastructure/supabase-account-provisioning-repository";

const logger = createConsoleLogger({ module: "member-account-provisioning" });

type Invocation = {
  readonly body: string;
  readonly timestamp: string | null;
  readonly requestId: string | null;
  readonly signature: string | null;
  readonly limit?: number;
};

export type AccountProvisioningInvocationResult =
  | { readonly kind: "unauthorized" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "processed"; readonly counts: ProvisioningBatchCounts };

function resolveConfiguredProjectRef(): string | null {
  try {
    const explicit = getConfiguredSupabaseProjectRef();
    if (explicit) return explicit;
    const parsed = new URL(getSupabaseUrl());
    const match = parsed.hostname.match(/^([a-z0-9]{10,40})\.supabase\.co$/i);
    return match?.[1] ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

export async function runMemberAccountProvisioning(
  input: Invocation,
): Promise<AccountProvisioningInvocationResult> {
  let secret: string | undefined;
  try {
    secret = getMemberAccountProvisioningSecret();
  } catch {
    return { kind: "unavailable" };
  }
  const projectRef = resolveConfiguredProjectRef();
  if (!secret || !projectRef) return { kind: "unavailable" };

  try {
    const repository = createSupabaseAccountProvisioningRepository();
    const authorized = await verifyAndConsumeCleanupRequest({
      body: input.body,
      timestamp: input.timestamp,
      requestId: input.requestId,
      signature: input.signature,
      secret,
      consume: (requestId, acceptedUntil) => repository.consumeRequest(requestId, acceptedUntil),
    });
    if (!authorized) return { kind: "unauthorized" };

    const counts = await processAccountProvisioningBatch({
      repository,
      projectRef,
      logger,
      limit: input.limit,
    });
    return { kind: "processed", counts };
  } catch {
    logger.error("member account provisioning batch could not be completed", {
      category: "worker_unavailable",
    });
    return { kind: "unavailable" };
  }
}
