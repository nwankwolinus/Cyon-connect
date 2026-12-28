import type { Logger } from "@/shared/logging/logger";

export type ClaimedProvisioningJob = {
  readonly applicationId: string;
  readonly approvedByAuthId: string;
  readonly claimToken: string;
  readonly attemptCount: number;
  readonly status: "pending" | "linked" | "failed";
};

export type ReconciliationOutcome =
  | { readonly kind: "active"; readonly wasAlreadyActive: boolean }
  | { readonly kind: "blocked" }
  | { readonly kind: "failed" }
  | { readonly kind: "exhausted" }
  | { readonly kind: "claim_lost" };

export type AccountProvisioningRepository = {
  claimJobs(limit: number, leaseSeconds: number): Promise<readonly ClaimedProvisioningJob[]>;
  reconcile(
    applicationId: string,
    actorAuthId: string,
    projectRef: string,
    claimToken: string,
  ): Promise<ReconciliationOutcome>;
  releaseClaim(
    applicationId: string,
    claimToken: string,
    errorCode?: "activation_failed",
  ): Promise<void>;
};

export type ProvisioningBatchCounts = {
  readonly claimed: number;
  readonly activated: number;
  readonly alreadyActive: number;
  readonly blocked: number;
  readonly failed: number;
  readonly exhausted: number;
  readonly claimLost: number;
  readonly released: number;
};

export const DEFAULT_PROVISIONING_BATCH_LIMIT = 10;
export const MAX_PROVISIONING_BATCH_LIMIT = 25;
export const DEFAULT_PROVISIONING_LEASE_SECONDS = 300;

export async function processAccountProvisioningBatch(input: {
  readonly repository: AccountProvisioningRepository;
  readonly projectRef: string;
  readonly logger: Logger;
  readonly limit?: number;
  readonly leaseSeconds?: number;
}): Promise<ProvisioningBatchCounts> {
  const limit = Math.max(
    1,
    Math.min(input.limit ?? DEFAULT_PROVISIONING_BATCH_LIMIT, MAX_PROVISIONING_BATCH_LIMIT),
  );
  const leaseSeconds = input.leaseSeconds ?? DEFAULT_PROVISIONING_LEASE_SECONDS;
  const jobs = await input.repository.claimJobs(limit, leaseSeconds);

  let activated = 0;
  let alreadyActive = 0;
  let blocked = 0;
  let failed = 0;
  let exhausted = 0;
  let claimLost = 0;
  let released = 0;

  for (const job of jobs) {
    try {
      const outcome = await input.repository.reconcile(
        job.applicationId,
        job.approvedByAuthId,
        input.projectRef,
        job.claimToken,
      );
      if (outcome.kind === "active") {
        if (outcome.wasAlreadyActive) alreadyActive += 1;
        else activated += 1;
      } else if (outcome.kind === "blocked") {
        blocked += 1;
      } else if (outcome.kind === "exhausted") {
        exhausted += 1;
      } else if (outcome.kind === "claim_lost") {
        claimLost += 1;
      } else {
        failed += 1;
      }
    } catch {
      failed += 1;
      try {
        await input.repository.releaseClaim(job.applicationId, job.claimToken, "activation_failed");
        released += 1;
      } catch {
        input.logger.error("member account provisioning claim release failed", {
          category: "claim_release_failed",
        });
      }
    }
  }

  const counts: ProvisioningBatchCounts = {
    claimed: jobs.length,
    activated,
    alreadyActive,
    blocked,
    failed,
    exhausted,
    claimLost,
    released,
  };
  input.logger.info("member account provisioning batch completed", {
    category: "provisioning_batch",
    ...counts,
  });
  return counts;
}
