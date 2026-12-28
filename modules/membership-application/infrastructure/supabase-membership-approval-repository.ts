import "server-only";
import { getServerEnv } from "@/infrastructure/config/server";
import { getSupabaseUrl } from "@/infrastructure/config/public";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";
import { createAdminSupabaseClient } from "@/infrastructure/supabase/admin";
import { getCurrentParishDate, getApplicantAgeOnDate } from "@/shared/membership-age-eligibility";
import { decryptDateOfBirth } from "./dob-envelope";
import { getDobKeyProvider, getEligibilityAssertionHmacKey } from "./dob-key-provider";
import { createEligibilityAssertion, digestDobEnvelope } from "./eligibility-assertion";

export type MembershipDecisionInput = {
  readonly applicationId: string;
  readonly decision: "approved" | "rejected";
  readonly memberResolution: "new_member" | "existing_member" | null;
  readonly existingMemberId: string | null;
  readonly rationale: string;
  readonly evidenceReference: string | null;
  readonly operationId: string;
};

export type AccountProvisioningStatus =
  | "pending"
  | "linked"
  | "active"
  | "blocked_missing_identity"
  | "blocked_unconfirmed_email"
  | "blocked_account_conflict"
  | "failed"
  | "exhausted";

export type MembershipDecisionOutcome =
  | {
      readonly kind: "decided";
      readonly decisionId: string;
      readonly memberId: string | null;
      readonly replay: boolean;
      readonly accountStatus?: "active";
    }
  | {
      readonly kind: "decided_provisioning_incomplete";
      readonly decisionId: string;
      readonly memberId: string | null;
      readonly replay: boolean;
      readonly provisioningStatus: Exclude<AccountProvisioningStatus, "active">;
      readonly accountStatus: string | null;
      readonly errorCode: string | null;
    }
  | { readonly kind: "denied" | "ineligible" | "unavailable" }
  | {
      readonly kind: "failed";
      readonly category:
        | "authorization_denied"
        | "eligibility_failed"
        | "consent_failed"
        | "invalid_state"
        | "concurrency_conflict"
        | "duplicate_operation"
        | "transaction_failed";
    };

type EligibilityMaterial = {
  applicant_auth_id: string;
  org_unit_id: string;
  application_status: string;
  dob_envelope: string | Uint8Array | null;
  kms_key_version: string | null;
  consent_sha256: string;
};

export type MembershipReviewEligibilityDisplay =
  | {
      readonly kind: "permitted";
      readonly age: number;
    }
  | {
      readonly kind: "unavailable";
      readonly reason:
        | "missing_dob"
        | "invalid_dob"
        | "cryptographic_failure"
        | "configuration_missing"
        | "authorization_denied"
        | "service_unavailable";
    };

export async function readMembershipReviewEligibilityDisplay(
  applicationId: string,
): Promise<MembershipReviewEligibilityDisplay> {
  try {
    const userClient = await createServerSupabaseClient();
    const { data: authData, error: authError } = await userClient.auth.getUser();
    const reviewer = authData.user;
    if (authError || !reviewer?.id) return { kind: "unavailable", reason: "authorization_denied" };

    const { data: allowed, error: preflightError } = await userClient.rpc(
      "preflight_membership_application_approval",
      { p_application_id: applicationId },
    );
    if (preflightError) {
      return {
        kind: "unavailable",
        reason: preflightError.code === "42501" ? "authorization_denied" : "service_unavailable",
      };
    }
    if (allowed !== true) return { kind: "unavailable", reason: "authorization_denied" };

    const { data, error } = await createAdminSupabaseClient().rpc(
      "read_application_eligibility_material",
      { p_application_id: applicationId, p_reviewer_auth_id: reviewer.id },
    );
    if (error) {
      return {
        kind: "unavailable",
        reason: error.code === "42501" ? "authorization_denied" : "service_unavailable",
      };
    }
    if (!Array.isArray(data)) {
      return { kind: "unavailable", reason: "service_unavailable" };
    }
    if (data.length !== 1) return { kind: "unavailable", reason: "missing_dob" };
    const material = data[0];
    if (!isEligibilityMaterial(material))
      return { kind: "unavailable", reason: "service_unavailable" };
    if (material.applicant_auth_id === reviewer.id)
      return { kind: "unavailable", reason: "authorization_denied" };
    if (material.dob_envelope === null && material.kms_key_version === null)
      return { kind: "unavailable", reason: "missing_dob" };
    if (
      material.dob_envelope === null ||
      typeof material.kms_key_version !== "string" ||
      material.kms_key_version.trim().length === 0
    ) {
      return { kind: "unavailable", reason: "invalid_dob" };
    }

    let provider;
    try {
      provider = getDobKeyProvider();
    } catch (error) {
      return {
        kind: "unavailable",
        reason: isDobConfigurationFailure(error) ? "configuration_missing" : "service_unavailable",
      };
    }

    let dateOfBirth: string;
    try {
      dateOfBirth = await decryptDateOfBirth(
        decodeBytea(material.dob_envelope),
        material.kms_key_version,
        provider,
        { applicantAuthId: material.applicant_auth_id, parishId: material.org_unit_id },
      );
    } catch (error) {
      return { kind: "unavailable", reason: dobProcessingFailure(error) };
    }
    const age = getApplicantAgeOnDate(dateOfBirth, getCurrentParishDate());
    if (age === null) return { kind: "unavailable", reason: "invalid_dob" };
    return { kind: "permitted", age };
  } catch {
    return { kind: "unavailable", reason: "service_unavailable" };
  }
}

/**
 * Performs an authenticated preflight, decrypts DOB only on the server, then submits a
 * short-lived signed assertion. The approval RPC rechecks that assertion against locked
 * application, DOB-envelope and consent state in the same transaction as member creation.
 */
export async function decideMembershipApplication(
  input: MembershipDecisionInput,
): Promise<MembershipDecisionOutcome> {
  const userClient = await createServerSupabaseClient();
  const { data: authData, error: authError } = await userClient.auth.getUser();
  const reviewer = authData.user;
  if (authError || !reviewer?.id) return { kind: "denied" };

  let assertion: string | null = null;
  if (input.decision === "approved") {
    const { data: allowed, error: preflightError } = await userClient.rpc(
      "preflight_membership_application_approval",
      { p_application_id: input.applicationId },
    );
    if (preflightError) return { kind: "unavailable" };
    if (allowed !== true) {
      // A committed approval makes preflight false. Permit the database's exact
      // actor/payload idempotency check to return its prior result without DOB access,
      // then reconcile account provisioning if it has not yet reached active.
      const replay = await executeDecisionRpc(userClient, input, null);
      if (replay?.kind === "decided" && replay.replay) {
        return reconcileApprovedMemberAccount(replay, reviewer.id);
      }
      if (replay?.kind === "failed") {
        return replay.category === "authorization_denied" ? { kind: "denied" } : replay;
      }
      return { kind: "unavailable" };
    }

    const { data, error } = await createAdminSupabaseClient().rpc(
      "read_application_eligibility_material",
      { p_application_id: input.applicationId, p_reviewer_auth_id: reviewer.id },
    );
    if (error || !Array.isArray(data) || data.length !== 1) return { kind: "unavailable" };
    const material = data[0] as EligibilityMaterial;
    if (
      material.applicant_auth_id === reviewer.id ||
      material.application_status === "approved" ||
      !material.dob_envelope ||
      !material.kms_key_version ||
      !material.consent_sha256
    )
      return { kind: "unavailable" };

    try {
      const envelope = decodeBytea(material.dob_envelope);
      const dob = await decryptDateOfBirth(
        envelope,
        material.kms_key_version,
        getDobKeyProvider(),
        {
          applicantAuthId: material.applicant_auth_id,
          parishId: material.org_unit_id,
        },
      );
      const evaluatedOn = getCurrentParishDate();
      const age = getApplicantAgeOnDate(dob, evaluatedOn);
      if (age === null || age < 16) return { kind: "ineligible" };
      if (age < 18) {
        return {
          kind: "failed",
          category: "consent_failed",
        };
      }
      assertion = createEligibilityAssertion({
        applicationId: input.applicationId,
        reviewerAuthId: reviewer.id,
        operationId: input.operationId,
        dobSha256: digestDobEnvelope(envelope),
        keyVersion: material.kms_key_version,
        consentSha256: material.consent_sha256,
        ageBand: age < 18 ? "minor" : "adult",
        evaluatedOn,
        hmacKey: getEligibilityAssertionHmacKey(),
      });
    } catch {
      // Key, envelope, and cryptographic failures are deliberately indistinguishable.
      return { kind: "unavailable" };
    }
  }

  const decisionOutcome = (await executeDecisionRpc(userClient, input, assertion)) ?? {
    kind: "unavailable" as const,
  };
  if (input.decision === "approved" && decisionOutcome.kind === "decided") {
    return reconcileApprovedMemberAccount(
      { ...decisionOutcome, applicationId: input.applicationId },
      reviewer.id,
    );
  }
  return decisionOutcome;
}

function resolveProjectRef(): string | null {
  try {
    const explicit = getServerEnv().CYON_SUPABASE_PROJECT_REF;
    if (explicit) return explicit;
    const parsed = new URL(getSupabaseUrl());
    const match = parsed.hostname.match(/^([a-z0-9]{10,40})\.supabase\.co$/i);
    return match?.[1] ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

async function reconcileApprovedMemberAccount(
  decision: {
    readonly kind: "decided";
    readonly applicationId?: string;
    readonly decisionId: string;
    readonly memberId: string | null;
    readonly replay: boolean;
  },
  reviewerAuthId: string,
): Promise<MembershipDecisionOutcome> {
  if (!decision.applicationId) {
    return {
      kind: "decided_provisioning_incomplete",
      decisionId: decision.decisionId,
      memberId: decision.memberId,
      replay: decision.replay,
      provisioningStatus: "failed",
      accountStatus: null,
      errorCode: "missing_application_id",
    };
  }
  const projectRef = resolveProjectRef();
  if (!projectRef) {
    return {
      kind: "decided_provisioning_incomplete",
      decisionId: decision.decisionId,
      memberId: decision.memberId,
      replay: decision.replay,
      provisioningStatus: "failed",
      accountStatus: null,
      errorCode: "project_scope_mismatch",
    };
  }
  try {
    const { data, error } = await createAdminSupabaseClient().rpc(
      "provision_approved_member_account",
      {
        p_application_id: decision.applicationId,
        p_actor_auth_id: reviewerAuthId,
        p_project_ref: projectRef,
      },
    );
    if (error || !Array.isArray(data) || data.length !== 1) {
      return {
        kind: "decided_provisioning_incomplete",
        decisionId: decision.decisionId,
        memberId: decision.memberId,
        replay: decision.replay,
        provisioningStatus: "failed",
        accountStatus: null,
        errorCode: "provisioning_unavailable",
      };
    }
    const row = data[0] as {
      provisioning_status?: unknown;
      account_status?: unknown;
      error_code?: unknown;
    };
    if (row.provisioning_status === "active" && row.account_status === "active") {
      return {
        kind: "decided",
        decisionId: decision.decisionId,
        memberId: decision.memberId,
        replay: decision.replay,
        accountStatus: "active",
      };
    }
    const provisioningStatus = isIncompleteProvisioningStatus(row.provisioning_status)
      ? row.provisioning_status
      : "failed";
    return {
      kind: "decided_provisioning_incomplete",
      decisionId: decision.decisionId,
      memberId: decision.memberId,
      replay: decision.replay,
      provisioningStatus,
      accountStatus: typeof row.account_status === "string" ? row.account_status : null,
      errorCode: typeof row.error_code === "string" ? row.error_code : null,
    };
  } catch {
    return {
      kind: "decided_provisioning_incomplete",
      decisionId: decision.decisionId,
      memberId: decision.memberId,
      replay: decision.replay,
      provisioningStatus: "failed",
      accountStatus: null,
      errorCode: "provisioning_unavailable",
    };
  }
}

function isIncompleteProvisioningStatus(
  value: unknown,
): value is Exclude<AccountProvisioningStatus, "active"> {
  return (
    value === "pending" ||
    value === "linked" ||
    value === "blocked_missing_identity" ||
    value === "blocked_unconfirmed_email" ||
    value === "blocked_account_conflict" ||
    value === "failed" ||
    value === "exhausted"
  );
}

async function executeDecisionRpc(
  userClient: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  input: MembershipDecisionInput,
  assertion: string | null,
): Promise<
  | Extract<MembershipDecisionOutcome, { kind: "failed" }>
  | {
      readonly kind: "decided";
      readonly applicationId: string;
      readonly decisionId: string;
      readonly memberId: string | null;
      readonly replay: boolean;
    }
  | null
> {
  const { data, error } = await userClient.rpc("decide_membership_application", {
    p_application_id: input.applicationId,
    p_decision: input.decision,
    p_member_resolution: input.memberResolution,
    p_existing_member_id: input.existingMemberId,
    p_rationale: input.rationale,
    p_evidence_reference: input.evidenceReference,
    p_operation_id: input.operationId,
    p_eligibility_assertion: assertion,
  });
  if (error)
    return { kind: "failed", category: decisionFailureCategory(error.code, error.message) };
  if (!Array.isArray(data) || data.length !== 1) return null;
  const row = data[0] as { decision_id?: unknown; member_id?: unknown; was_replay?: unknown };
  if (typeof row.decision_id !== "string" || typeof row.was_replay !== "boolean") {
    return null;
  }
  return {
    kind: "decided",
    applicationId: input.applicationId,
    decisionId: row.decision_id,
    memberId: typeof row.member_id === "string" ? row.member_id : null,
    replay: row.was_replay,
  };
}

function decisionFailureCategory(
  code: string,
  message: string,
): Extract<MembershipDecisionOutcome, { kind: "failed" }>["category"] {
  if (code === "42501") return "authorization_denied";
  if (code === "23505") return "duplicate_operation";
  if (code === "40001") return "concurrency_conflict";
  if (code === "23514" && message.includes("guidance_consent")) return "consent_failed";
  if (code === "23514" && (message.includes("age_ineligible") || message.includes("eligibility")))
    return "eligibility_failed";
  if (code === "23514" || code === "22023") return "invalid_state";
  return "transaction_failed";
}

function decodeBytea(value: string | Uint8Array): Buffer {
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (!/^\\x(?:[0-9a-f]{2})+$/i.test(value)) throw new Error("dob_envelope_invalid");
  return Buffer.from(value.slice(2), "hex");
}

function isEligibilityMaterial(value: unknown): value is EligibilityMaterial {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.applicant_auth_id === "string" &&
    typeof record.org_unit_id === "string" &&
    typeof record.application_status === "string" &&
    (record.dob_envelope === null ||
      typeof record.dob_envelope === "string" ||
      record.dob_envelope instanceof Uint8Array) &&
    (record.kms_key_version === null || typeof record.kms_key_version === "string") &&
    typeof record.consent_sha256 === "string"
  );
}

function isDobConfigurationFailure(error: unknown): boolean {
  return (
    error instanceof Error &&
    [
      "dob_key_provider_unavailable",
      "dob_kms_provider_unavailable",
      "dob_key_unavailable",
      "dob_key_invalid",
      "dob_key_id_invalid",
    ].includes(error.message)
  );
}

function dobProcessingFailure(
  error: unknown,
): "invalid_dob" | "configuration_missing" | "cryptographic_failure" {
  if (!(error instanceof Error)) return "cryptographic_failure";
  if (error.message === "dob_envelope_invalid" || error.message === "dob_plaintext_invalid")
    return "invalid_dob";
  if (
    error.message === "dob_key_provider_unavailable" ||
    error.message === "dob_kms_provider_unavailable" ||
    error.message === "dob_key_unavailable" ||
    error.message === "dob_key_invalid" ||
    error.message === "dob_key_id_invalid"
  ) {
    return "configuration_missing";
  }
  return "cryptographic_failure";
}
