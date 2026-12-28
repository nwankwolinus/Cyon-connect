import { describe, expect, it, vi } from "vitest";
import {
  MAX_PROVISIONING_BATCH_LIMIT,
  processAccountProvisioningBatch,
  type AccountProvisioningRepository,
  type ClaimedProvisioningJob,
} from "@/modules/membership-application/application/process-account-provisioning";
import type { Logger } from "@/shared/logging/logger";

function makeLogger() {
  const entries: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];
  const logger: Logger = {
    debug(message, meta) {
      entries.push({ level: "debug", message, meta });
    },
    info(message, meta) {
      entries.push({ level: "info", message, meta });
    },
    warn(message, meta) {
      entries.push({ level: "warn", message, meta });
    },
    error(message, meta) {
      entries.push({ level: "error", message, meta });
    },
  };
  return { logger, entries };
}

function makeJob(overrides: Partial<ClaimedProvisioningJob> = {}): ClaimedProvisioningJob {
  return {
    applicationId: "00000000-0000-4000-8000-000000000101",
    approvedByAuthId: "00000000-0000-4000-8000-000000000201",
    claimToken: "00000000-0000-4000-8000-000000000301",
    attemptCount: 1,
    status: "pending",
    ...overrides,
  };
}

describe("processAccountProvisioningBatch", () => {
  it("clamps batch size to [1, 25] and aggregates outcomes without logging PII", async () => {
    const jobs: ClaimedProvisioningJob[] = [
      makeJob({ applicationId: "app-1", claimToken: "tok-1" }),
      makeJob({ applicationId: "app-2", claimToken: "tok-2" }),
      makeJob({ applicationId: "app-3", claimToken: "tok-3" }),
      makeJob({ applicationId: "app-4", claimToken: "tok-4" }),
      makeJob({ applicationId: "app-5", claimToken: "tok-5" }),
    ];
    const repository: AccountProvisioningRepository = {
      claimJobs: vi.fn(async () => jobs),
      reconcile: vi.fn(async (appId) => {
        if (appId === "app-1") return { kind: "active" as const, wasAlreadyActive: false };
        if (appId === "app-2") return { kind: "active" as const, wasAlreadyActive: true };
        if (appId === "app-3") return { kind: "blocked" as const };
        if (appId === "app-4") return { kind: "exhausted" as const };
        return { kind: "failed" as const };
      }),
      releaseClaim: vi.fn(async () => undefined),
    };
    const { logger, entries } = makeLogger();

    const counts = await processAccountProvisioningBatch({
      repository,
      projectRef: "stagingprojectref1234",
      logger,
      limit: 500,
      leaseSeconds: 180,
    });

    expect(repository.claimJobs).toHaveBeenCalledWith(MAX_PROVISIONING_BATCH_LIMIT, 180);
    expect(counts).toEqual({
      claimed: 5,
      activated: 1,
      alreadyActive: 1,
      blocked: 1,
      failed: 1,
      exhausted: 1,
      claimLost: 0,
      released: 0,
    });
    expect(repository.reconcile).toHaveBeenCalledWith(
      "app-1",
      jobs[0]!.approvedByAuthId,
      "stagingprojectref1234",
      "tok-1",
    );
    expect(repository.releaseClaim).not.toHaveBeenCalled();

    const logged = JSON.stringify(entries);
    expect(logged).not.toContain("app-1");
    expect(logged).not.toContain("tok-1");
    expect(logged).not.toContain(jobs[0]!.approvedByAuthId);
    expect(logged).not.toContain("@");
  });

  it("releases the claim with activation_failed when reconcile throws unexpectedly", async () => {
    const job = makeJob();
    const repository: AccountProvisioningRepository = {
      claimJobs: vi.fn(async () => [job]),
      reconcile: vi.fn(async () => {
        throw new Error("transient network timeout");
      }),
      releaseClaim: vi.fn(async () => undefined),
    };
    const { logger, entries } = makeLogger();

    const counts = await processAccountProvisioningBatch({
      repository,
      projectRef: "stagingprojectref1234",
      logger,
      limit: 0,
    });

    expect(repository.claimJobs).toHaveBeenCalledWith(1, 300);
    expect(repository.releaseClaim).toHaveBeenCalledWith(
      job.applicationId,
      job.claimToken,
      "activation_failed",
    );
    expect(counts).toEqual({
      claimed: 1,
      activated: 0,
      alreadyActive: 0,
      blocked: 0,
      failed: 1,
      exhausted: 0,
      claimLost: 0,
      released: 1,
    });
    expect(JSON.stringify(entries)).not.toContain("transient network timeout");
  });

  it("handles claim-release failure gracefully without aborting remaining jobs", async () => {
    const jobs = [
      makeJob({ applicationId: "app-throw", claimToken: "tok-throw" }),
      makeJob({ applicationId: "app-ok", claimToken: "tok-ok" }),
    ];
    const repository: AccountProvisioningRepository = {
      claimJobs: vi.fn(async () => jobs),
      reconcile: vi.fn(async (appId) => {
        if (appId === "app-throw") throw new Error("boom");
        return { kind: "active" as const, wasAlreadyActive: false };
      }),
      releaseClaim: vi.fn(async () => {
        throw new Error("release failed");
      }),
    };
    const { logger, entries } = makeLogger();

    const counts = await processAccountProvisioningBatch({
      repository,
      projectRef: "stagingprojectref1234",
      logger,
    });

    expect(counts).toEqual({
      claimed: 2,
      activated: 1,
      alreadyActive: 0,
      blocked: 0,
      failed: 1,
      exhausted: 0,
      claimLost: 0,
      released: 0,
    });
    expect(
      entries.some((e) => e.level === "error" && e.meta?.category === "claim_release_failed"),
    ).toBe(true);
  });

  it("is idempotent when no due jobs exist", async () => {
    const repository: AccountProvisioningRepository = {
      claimJobs: vi.fn(async () => []),
      reconcile: vi.fn(),
      releaseClaim: vi.fn(),
    };
    const { logger } = makeLogger();
    const counts = await processAccountProvisioningBatch({
      repository,
      projectRef: "stagingprojectref1234",
      logger,
    });
    expect(counts).toEqual({
      claimed: 0,
      activated: 0,
      alreadyActive: 0,
      blocked: 0,
      failed: 0,
      exhausted: 0,
      claimLost: 0,
      released: 0,
    });
    expect(repository.reconcile).not.toHaveBeenCalled();
  });

  it("counts claim_lost without releasing the newer worker's claim", async () => {
    const job = makeJob({ applicationId: "app-stale", claimToken: "stale-tok" });
    const repository: AccountProvisioningRepository = {
      claimJobs: vi.fn(async () => [job]),
      reconcile: vi.fn(async () => ({ kind: "claim_lost" as const })),
      releaseClaim: vi.fn(async () => undefined),
    };
    const { logger } = makeLogger();
    const counts = await processAccountProvisioningBatch({
      repository,
      projectRef: "stagingprojectref1234",
      logger,
    });
    expect(repository.reconcile).toHaveBeenCalledWith(
      "app-stale",
      job.approvedByAuthId,
      "stagingprojectref1234",
      "stale-tok",
    );
    expect(repository.releaseClaim).not.toHaveBeenCalled();
    expect(counts).toEqual({
      claimed: 1,
      activated: 0,
      alreadyActive: 0,
      blocked: 0,
      failed: 0,
      exhausted: 0,
      claimLost: 1,
      released: 0,
    });
  });
});
