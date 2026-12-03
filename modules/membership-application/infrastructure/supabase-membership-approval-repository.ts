import "server-only";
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

export type MembershipDecisionOutcome =
  | {
      readonly kind: "decided";
      readonly decisionId: string;
      readonly memberId: string | null;
      readonly replay: boolean;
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
  dob_envelope: string | Uint8Array;
  kms_key_version: string;
  consent_sha256: string;
};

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
    if (preflightError || allowed !== true) {
      // A committed approval makes preflight false. Permit the database's exact
      // actor/payload idempotency check to return its prior result without DOB access.
      const replay = await executeDecisionRpc(userClient, input, null);
      return replay?.kind === "decided" && replay.replay ? replay : { kind: "denied" };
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

  return (await executeDecisionRpc(userClient, input, assertion)) ?? { kind: "unavailable" };
}

async function executeDecisionRpc(
  userClient: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  input: MembershipDecisionInput,
  assertion: string | null,
): Promise<MembershipDecisionOutcome | null> {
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
    decisionId: row.decision_id,
    memberId: typeof row.member_id === "string" ? row.member_id : null,
    replay: row.was_replay,
  };
}

function decisionFailureCategory(
  code: string,
  message: string,
): Exclude<
  MembershipDecisionOutcome,
  { kind: "decided" | "denied" | "ineligible" | "unavailable" }
>["category"] {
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
