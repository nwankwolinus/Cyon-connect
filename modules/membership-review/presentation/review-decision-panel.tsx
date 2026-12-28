"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { ReviewApplicationDetail, ReviewMemberMatch } from "../application/review-contracts";

type ScreeningOutcome = "not_duplicate" | "confirmed_duplicate" | "inconclusive";
type Decision = "approved" | "rejected";
type ConsentEvidence = {
  readonly decision: "verified" | "rejected";
  readonly evidenceReference: string;
  readonly recordedAt: string;
};

export function ReviewDecisionPanel({
  detail,
  applicantName,
  age,
  eligibilityStatus,
  supplementError,
  canApprove,
  canReject,
  guidanceConsentRequired,
  consentStatus,
  consentEvidence,
}: {
  readonly detail: Pick<
    ReviewApplicationDetail,
    "applicationReference" | "status" | "screeningOutcome"
  >;
  readonly applicantName: string;
  readonly age: number | null;
  readonly eligibilityStatus:
    | "not_requested"
    | "verified"
    | "missing_dob"
    | "invalid_dob"
    | "cryptographic_failure"
    | "configuration_missing"
    | "authorization_denied"
    | "service_unavailable";
  readonly supplementError: boolean;
  readonly canApprove: boolean;
  readonly canReject: boolean;
  readonly guidanceConsentRequired: boolean | null;
  readonly consentStatus: "pending" | "verified" | "rejected" | null;
  readonly consentEvidence: readonly ConsentEvidence[] | null;
}) {
  const router = useRouter();
  const [screeningOutcome, setScreeningOutcome] = useState<ScreeningOutcome>(
    detail.screeningOutcome ?? "inconclusive",
  );
  const [screeningRationale, setScreeningRationale] = useState("");
  const [decisionRationale, setDecisionRationale] = useState("");
  const [evidenceReference, setEvidenceReference] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [memberMatches, setMemberMatches] = useState<readonly ReviewMemberMatch[]>([]);
  const [selectedMember, setSelectedMember] = useState<ReviewMemberMatch | null>(null);
  const [memberSearchBusy, setMemberSearchBusy] = useState(false);
  const [memberSearchError, setMemberSearchError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyDecision, setBusyDecision] = useState<Decision | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [messageIsError, setMessageIsError] = useState(false);
  const [retryOperations, setRetryOperations] = useState<
    Record<string, { payload: string; id: string }>
  >({});
  const busyRef = useRef(false);

  const completed = !["submitted", "under_review", "on_hold"].includes(detail.status);
  if (completed) return null;

  const screeningRequiresMember = screeningOutcome === "confirmed_duplicate";
  const screeningComplete =
    screeningRationale.trim().length > 0 && (!screeningRequiresMember || selectedMember !== null);
  const minorConsentMissing =
    age !== null &&
    age >= 16 &&
    age < 18 &&
    (guidanceConsentRequired !== true || consentStatus !== "verified");
  const approvalBlocked =
    !screeningComplete ||
    screeningOutcome === "inconclusive" ||
    eligibilityStatus !== "verified" ||
    age === null ||
    age < 16 ||
    minorConsentMissing ||
    (age !== null && age >= 16 && age < 18) ||
    supplementError ||
    (guidanceConsentRequired === true && consentStatus !== "verified");

  async function searchMembers() {
    const query = memberSearch.trim();
    if (query.length < 2) {
      setMemberSearchError("Enter at least two characters to search.");
      return;
    }
    setMemberSearchBusy(true);
    setMemberSearchError(null);
    setSelectedMember(null);
    try {
      const params = new URLSearchParams({ search: query });
      const response = await fetch(
        `/api/membership-review/${encodeURIComponent(detail.applicationReference)}/members?${params}`,
        { cache: "no-store", headers: { accept: "application/json" } },
      );
      const result = (await response.json()) as {
        matches?: readonly ReviewMemberMatch[];
        message?: string;
      };
      if (!response.ok || !Array.isArray(result.matches)) {
        setMemberMatches([]);
        setMemberSearchError(result.message ?? "Member matches could not be loaded.");
        return;
      }
      setMemberMatches(result.matches);
      if (result.matches.length === 0)
        setMemberSearchError("No active parish member matches were found.");
    } catch {
      setMemberMatches([]);
      setMemberSearchError("Member matches could not be loaded. Please retry.");
    } finally {
      setMemberSearchBusy(false);
    }
  }

  async function submitDecision(decision: Decision) {
    if (busyRef.current) return;
    const trimmedRationale = decisionRationale.trim();
    if (decision === "approved" && !screeningComplete) {
      setMessageIsError(true);
      setMessage(
        screeningRequiresMember
          ? "Select the verified existing member and enter the screening rationale."
          : "Enter a screening rationale before submitting the decision.",
      );
      return;
    }
    if (!trimmedRationale) {
      setMessageIsError(true);
      setMessage(
        decision === "rejected"
          ? "Enter a reason for rejecting this application."
          : "Enter an approval rationale.",
      );
      return;
    }
    if (decision === "approved" && approvalBlocked) {
      setMessageIsError(true);
      setMessage(approvalBlockMessage());
      return;
    }

    const memberResolution: "new_member" | "existing_member" | null =
      decision !== "approved"
        ? null
        : screeningOutcome === "not_duplicate"
          ? "new_member"
          : "existing_member";
    const selectedMatchReference =
      screeningOutcome === "confirmed_duplicate" ? (selectedMember?.memberReference ?? null) : null;
    const fields =
      decision === "rejected"
        ? {
            decision,
            memberResolution: null,
            existingMemberReference: null,
            rationale: trimmedRationale,
            evidenceReference: evidenceReference.trim() || null,
          }
        : {
            decision,
            memberResolution,
            existingMemberReference:
              memberResolution === "existing_member" ? selectedMatchReference : null,
            rationale: trimmedRationale,
            evidenceReference: evidenceReference.trim() || null,
            screeningOutcome,
            screeningRationale: screeningRationale.trim(),
            screeningMemberReference: selectedMatchReference,
          };
    const matchSummary = selectedMember
      ? `${selectedMember.memberName} (prior application ${selectedMember.memberReference})`
      : screeningOutcome === "not_duplicate"
        ? "No existing member identified"
        : "No existing member selected";
    const actionLabel = decision === "approved" ? "Approve" : "Reject";
    if (
      !window.confirm(
        `${actionLabel} ${applicantName}?\nApplication: ${detail.applicationReference}\n${decision === "approved" ? `Member resolution: ${matchSummary}\n` : ""}Decision rationale: ${trimmedRationale}`,
      )
    ) {
      return;
    }
    await submit(fields);
  }

  async function submit(fields: {
    readonly decision: Decision;
    readonly memberResolution: "new_member" | "existing_member" | null;
    readonly existingMemberReference: string | null;
    readonly rationale: string;
    readonly evidenceReference: string | null;
    readonly screeningOutcome?: ScreeningOutcome;
    readonly screeningRationale?: string;
    readonly screeningMemberReference?: string | null;
  }) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setBusyDecision(fields.decision);
    setMessage(null);
    setMessageIsError(false);
    const payload = JSON.stringify(fields);
    const prior = retryOperations[fields.decision];
    const operationId = prior?.payload === payload ? prior.id : crypto.randomUUID();
    setRetryOperations((current) => ({
      ...current,
      [fields.decision]: { payload, id: operationId },
    }));
    try {
      const response = await fetch(
        `/api/membership-review/${encodeURIComponent(detail.applicationReference)}/decisions`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...fields, operationId }),
          cache: "no-store",
        },
      );
      const result = (await response.json()) as {
        message?: string;
        accountStatus?: string;
        decisionRecorded?: boolean;
        accountActivated?: boolean;
      };
      if (!response.ok) {
        setMessageIsError(true);
        setMessage(result.message ?? "The review decision could not be completed.");
        return;
      }
      if (fields.decision === "approved" && result.accountStatus !== "active") {
        setMessageIsError(true);
        setMessage(
          result.message ??
            "Membership approval was recorded, but automatic account activation could not be confirmed. Retry without changing your review values.",
        );
        return;
      }
      setMessage(
        fields.decision === "approved"
          ? (result.message ?? "Membership approved and member account activated.")
          : (result.message ?? "Membership decision recorded."),
      );
      try {
        router.refresh();
      } catch {
        setMessage(
          "Decision recorded. The page could not refresh; reload to verify the updated status.",
        );
      }
    } catch {
      setMessageIsError(true);
      setMessage("The response was not received. Retry without changing the submitted values.");
    } finally {
      busyRef.current = false;
      setBusy(false);
      setBusyDecision(null);
    }
  }

  function approvalBlockMessage(): string {
    if (screeningOutcome === "inconclusive")
      return "Approval requires a conclusive member-resolution screening.";
    if (screeningRequiresMember && !selectedMember)
      return "Select the verified existing member before approval.";
    if (eligibilityStatus === "not_requested")
      return "Age eligibility is restricted to authorized approvers.";
    if (eligibilityStatus !== "verified") return eligibilityErrorMessage(eligibilityStatus);
    if (age === null) return "Applicant age could not be verified.";
    if (age < 16) return "The applicant does not meet the minimum age eligibility.";
    if (age < 18)
      return "Applicants aged 16–17 require an uploaded consent document in secure storage and reviewer inspection. This workflow cannot verify that document yet.";
    if (minorConsentMissing)
      return "Applicants aged 16–17 require verified guidance/parental consent before approval.";
    if (guidanceConsentRequired && consentStatus !== "verified")
      return "The required guidance/parental consent verification is not complete.";
    return "Complete the required review checks before approval.";
  }

  function eligibilityErrorMessage(
    status: Exclude<typeof eligibilityStatus, "not_requested" | "verified">,
  ): string {
    switch (status) {
      case "missing_dob":
        return "Date of birth is not recorded for this application.";
      case "invalid_dob":
        return "Date-of-birth data is invalid.";
      case "cryptographic_failure":
        return "Protected date-of-birth data could not be verified.";
      case "configuration_missing":
        return "Required protected-data configuration is unavailable.";
      case "authorization_denied":
        return "Reviewer authorization could not be verified.";
      case "service_unavailable":
        return "The age-eligibility service is temporarily unavailable.";
    }
  }

  if (!canApprove && !canReject) return null;

  return (
    <section
      className="space-y-6 rounded-xl border border-emerald-200 bg-white p-6 sm:p-8"
      aria-labelledby="decision-heading"
    >
      <div>
        <h2 id="decision-heading" className="text-xl font-semibold text-emerald-950">
          Review and decide
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-700">
          Approval requires a completed member-resolution screening. Rejection can be recorded
          independently with a rationale. Existing-member matches are selected from active,
          previously approved parish records; the system never infers identity from similarity
          alone.
        </p>
      </div>

      <section
        className="space-y-4 border-t border-slate-200 pt-5"
        aria-labelledby="screening-heading"
      >
        <h3 id="screening-heading" className="font-semibold text-slate-900">
          Member resolution
        </h3>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium text-slate-800">
            Select the screening outcome
          </legend>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="radio"
              name="screeningOutcome"
              value="not_duplicate"
              checked={screeningOutcome === "not_duplicate"}
              onChange={() => {
                setScreeningOutcome("not_duplicate");
                setSelectedMember(null);
                setMemberSearchError(null);
              }}
            />
            <span>No existing member identified</span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="radio"
              name="screeningOutcome"
              value="confirmed_duplicate"
              checked={screeningOutcome === "confirmed_duplicate"}
              onChange={() => {
                setScreeningOutcome("confirmed_duplicate");
                setSelectedMember(null);
              }}
            />
            <span>Existing member match confirmed</span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="radio"
              name="screeningOutcome"
              value="inconclusive"
              checked={screeningOutcome === "inconclusive"}
              onChange={() => {
                setScreeningOutcome("inconclusive");
                setSelectedMember(null);
                setMemberSearchError(null);
              }}
            />
            <span>Inconclusive — approval will remain blocked</span>
          </label>
        </fieldset>

        {screeningRequiresMember ? (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <label className="block text-sm font-medium text-slate-800">
              Search approved parish member records
              <input
                value={memberSearch}
                onChange={(event) => {
                  setMemberSearch(event.target.value);
                  setMemberMatches([]);
                  setSelectedMember(null);
                  setMemberSearchError(null);
                }}
                maxLength={100}
                className="mt-1 block min-h-11 w-full rounded-md border border-slate-300 px-3"
              />
            </label>
            <button
              type="button"
              disabled={busy || memberSearchBusy || memberSearch.trim().length < 2}
              onClick={() => void searchMembers()}
              className="min-h-10 rounded-md border border-emerald-900 px-4 text-sm font-semibold text-emerald-950 disabled:opacity-50"
            >
              {memberSearchBusy ? "Searching…" : "Search parish members"}
            </button>
            {memberSearchError ? (
              <p role="status" className="text-sm text-slate-700">
                {memberSearchError}
              </p>
            ) : null}
            {memberMatches.length > 0 ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-slate-800">
                  Select the confirmed member record
                </legend>
                {memberMatches.map((match) => (
                  <label
                    key={match.memberReference}
                    className="flex cursor-pointer items-start gap-3 rounded-md border border-slate-200 bg-white p-3 text-sm"
                  >
                    <input
                      type="radio"
                      name="existingMember"
                      checked={selectedMember?.memberReference === match.memberReference}
                      onChange={() => setSelectedMember(match)}
                    />
                    <span>
                      <span className="block font-semibold text-slate-900">{match.memberName}</span>
                      <span className="mt-1 block break-all text-xs text-slate-600">
                        Prior approved application: {match.memberReference}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
            ) : null}
            {selectedMember ? (
              <p role="status" className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-950">
                Selected: {selectedMember.memberName}, reference {selectedMember.memberReference}.
                Confirm this association before submitting.
              </p>
            ) : null}
          </div>
        ) : null}

        <label className="block text-sm font-medium text-slate-800">
          Screening rationale
          <textarea
            required
            maxLength={2000}
            value={screeningRationale}
            onChange={(event) => setScreeningRationale(event.target.value)}
            className="mt-1 block min-h-24 w-full rounded-md border border-slate-300 p-3"
          />
          <span className="mt-1 block text-xs font-normal text-slate-600">
            Required for the decision; up to 2,000 characters.
          </span>
        </label>
      </section>

      <section
        className="space-y-4 border-t border-slate-200 pt-5"
        aria-labelledby="eligibility-heading"
      >
        <h3 id="eligibility-heading" className="font-semibold text-slate-900">
          Eligibility and consent checks
        </h3>
        {eligibilityStatus === "verified" && age !== null ? (
          <p className="text-sm text-slate-700">
            Age on today&apos;s parish date: <strong>{age}</strong>
          </p>
        ) : (
          <p
            role={eligibilityStatus === "not_requested" ? "status" : "alert"}
            className="text-sm text-amber-900"
          >
            {eligibilityStatus === "not_requested"
              ? "Age eligibility is restricted to authorized approvers."
              : eligibilityStatus === "verified"
                ? "Applicant age could not be verified."
                : eligibilityErrorMessage(eligibilityStatus)}
          </p>
        )}
        {age !== null && age >= 16 && age < 18 ? (
          <p
            role="alert"
            className="rounded-md border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900"
          >
            Applicants aged 16–17 require an uploaded guidance/parental-consent document in secure
            storage and reviewer inspection. No document-inspection workflow is available, so
            approval remains blocked.
          </p>
        ) : null}
        {guidanceConsentRequired ? (
          <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-4">
            <h4 className="font-semibold text-amber-950">Guidance/parental consent required</h4>
            <p className="text-sm text-amber-950">
              Verification status: {consentStatus ?? "not available to this reviewer"}.
            </p>
            {consentEvidence?.length ? (
              <ul className="space-y-1 text-sm text-amber-950">
                {consentEvidence.map((item, index) => (
                  <li key={`${item.recordedAt}:${index}`}>
                    {item.decision === "verified" ? "Verified" : "Rejected"} evidence reference:{" "}
                    <span className="break-all font-mono">{item.evidenceReference}</span> (
                    {new Date(item.recordedAt).toLocaleString()})
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="text-sm text-amber-950">
              A verified evidence reference alone is not sufficient. The uploaded consent document
              must be available for reviewer inspection before approval.
            </p>
          </div>
        ) : null}
        {guidanceConsentRequired && consentStatus !== "verified" ? (
          <p role="alert" className="text-sm font-medium text-rose-800">
            Approval is blocked until the authorized consent workflow records a verified outcome.
          </p>
        ) : null}
      </section>

      <section
        className="space-y-4 border-t border-slate-200 pt-5"
        aria-labelledby="decision-form-heading"
      >
        <h3 id="decision-form-heading" className="font-semibold text-slate-900">
          Decision
        </h3>
        <label className="block text-sm font-medium text-slate-800">
          {canReject ? "Decision rationale / rejection reason" : "Approval rationale"}
          <textarea
            required
            maxLength={2000}
            value={decisionRationale}
            onChange={(event) => setDecisionRationale(event.target.value)}
            className="mt-1 block min-h-24 w-full rounded-md border border-slate-300 p-3"
          />
          <span className="mt-1 block text-xs font-normal text-slate-600">
            Required for approval; not needed to reject. Up to 2,000 characters.
          </span>
        </label>
        <label className="block text-sm font-medium text-slate-800">
          Evidence reference (optional)
          <input
            maxLength={500}
            value={evidenceReference}
            onChange={(event) => setEvidenceReference(event.target.value)}
            className="mt-1 block min-h-11 w-full rounded-md border border-slate-300 px-3"
          />
          <span className="mt-1 block text-xs font-normal text-slate-600">
            Up to 500 characters. Do not enter sensitive personal information.
          </span>
        </label>
        <div className="flex flex-wrap gap-3">
          {canApprove ? (
            <button
              type="button"
              disabled={busy || approvalBlocked}
              onClick={() => void submitDecision("approved")}
              className="min-h-12 rounded-md bg-emerald-900 px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busyDecision === "approved" ? "Submitting…" : "Approve Application"}
            </button>
          ) : null}
          {canReject ? (
            <button
              type="button"
              disabled={busy || !decisionRationale.trim()}
              onClick={() => void submitDecision("rejected")}
              className="min-h-12 rounded-md bg-rose-800 px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busyDecision === "rejected" ? "Submitting…" : "Reject Application"}
            </button>
          ) : null}
        </div>
        {canApprove && approvalBlocked ? (
          <p role="status" className="text-sm text-amber-900">
            {approvalBlockMessage()}
          </p>
        ) : null}
      </section>

      {message ? (
        <p
          role={messageIsError ? "alert" : "status"}
          aria-live={messageIsError ? "assertive" : "polite"}
          className={`rounded-md p-3 text-sm ${messageIsError ? "bg-rose-50 text-rose-900" : "bg-slate-100 text-slate-800"}`}
        >
          {message}
        </p>
      ) : null}
    </section>
  );
}
