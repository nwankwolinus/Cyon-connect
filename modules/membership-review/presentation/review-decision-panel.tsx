"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import type { ReviewApplicationDetail } from "../application/review-contracts";

type ScreeningOutcome = "not_duplicate" | "confirmed_duplicate" | "inconclusive";
type Decision = "approved" | "rejected";

export function ReviewDecisionPanel({
  detail,
}: {
  readonly detail: Pick<
    ReviewApplicationDetail,
    "applicationReference" | "status" | "screeningOutcome" | "consentGate"
  >;
}) {
  const router = useRouter();
  const [screeningOutcome, setScreeningOutcome] = useState<ScreeningOutcome>(
    detail.screeningOutcome ?? "inconclusive",
  );
  const [screeningRationale, setScreeningRationale] = useState("");
  const [screeningRationaleError, setScreeningRationaleError] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision>("rejected");
  const [resolution, setResolution] = useState<"new_member" | "existing_member">("new_member");
  const [existingMemberId, setExistingMemberId] = useState("");
  const [rationale, setRationale] = useState("");
  const [evidenceReference, setEvidenceReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [messageIsError, setMessageIsError] = useState(false);
  const [rationaleError, setRationaleError] = useState<string | null>(null);
  const [retryOperations, setRetryOperations] = useState<
    Record<string, { payload: string; id: string }>
  >({});
  const busyRef = useRef(false);
  const completed = !["submitted", "under_review", "on_hold"].includes(detail.status);
  const screeningAllowsApproval =
    (resolution === "new_member" && detail.screeningOutcome === "not_duplicate") ||
    (resolution === "existing_member" && detail.screeningOutcome === "confirmed_duplicate");
  const approvalBlocked = !screeningAllowsApproval || detail.consentGate === "blocked";

  async function submitScreening(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedRationale = screeningRationale.trim();
    if (!trimmedRationale) {
      setScreeningRationaleError("Enter a rationale for the screening outcome.");
      return;
    }
    setScreeningRationaleError(null);
    await submit("screening", `/api/membership-review/${detail.applicationReference}/screening`, {
      outcome: screeningOutcome,
      rationale: trimmedRationale,
      evidenceReference: evidenceReference.trim() || null,
    });
  }

  async function submitDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedRationale = rationale.trim();
    if (!trimmedRationale) {
      setRationaleError(
        decision === "rejected"
          ? "Enter a reason for rejecting this application."
          : "Enter a rationale for this decision.",
      );
      return;
    }
    setRationaleError(null);
    const message =
      decision === "approved"
        ? `Approve application ${detail.applicationReference}? This records a formal membership decision and creates or associates a member. It does not activate an Auth account.`
        : `Reject application ${detail.applicationReference} with the reason entered? This records a formal membership decision.`;
    if (!window.confirm(message)) return;
    await submit(decision, `/api/membership-review/${detail.applicationReference}/decisions`, {
      decision,
      memberResolution: decision === "approved" ? resolution : null,
      existingMemberId:
        decision === "approved" && resolution === "existing_member" ? existingMemberId : null,
      rationale: trimmedRationale,
      evidenceReference: evidenceReference.trim() || null,
    });
  }

  async function submit(key: string, endpoint: string, fields: Record<string, unknown>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    setMessageIsError(false);
    const payload = JSON.stringify(fields);
    const prior = retryOperations[key];
    const operationId = prior?.payload === payload ? prior.id : crypto.randomUUID();
    setRetryOperations((current) => ({ ...current, [key]: { payload, id: operationId } }));
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...fields, operationId }),
        cache: "no-store",
      });
      const result = (await response.json()) as { message?: string };
      if (!response.ok) {
        setMessageIsError(true);
        setMessage(result.message ?? "The operation could not be completed.");
        return;
      }
      setMessage(result.message ?? "Saved.");
      router.refresh();
    } catch {
      setMessageIsError(true);
      setMessage("The response was not received. Retry without changing the submitted values.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  if (completed) return null;
  return (
    <section
      className="space-y-6 rounded-xl border border-emerald-200 bg-white p-6 sm:p-8"
      aria-labelledby="decision-heading"
    >
      <div>
        <h2 id="decision-heading" className="text-xl font-semibold text-emerald-950">
          Review actions
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-700">
          Screening is a human-recorded review outcome. Do not use name or contact similarity alone
          to identify an existing member.
        </p>
      </div>

      <form onSubmit={submitScreening} className="space-y-3 border-t border-slate-200 pt-5">
        <h3 className="font-semibold text-slate-900">Record screening</h3>
        <label className="block text-sm font-medium">
          Outcome
          <select
            className="mt-1 block w-full rounded-md border border-slate-300 p-3"
            value={screeningOutcome}
            onChange={(event) => setScreeningOutcome(event.target.value as ScreeningOutcome)}
          >
            <option value="inconclusive">Inconclusive</option>
            <option value="not_duplicate">No existing member identified</option>
            <option value="confirmed_duplicate">Existing member match confirmed</option>
          </select>
        </label>
        <label className="block text-sm font-medium">
          Screening rationale
          <textarea
            aria-required="true"
            required
            maxLength={2000}
            value={screeningRationale}
            onChange={(event) => {
              setScreeningRationale(event.target.value);
              if (event.target.value.trim()) setScreeningRationaleError(null);
            }}
            aria-invalid={!!screeningRationaleError}
            aria-describedby={
              screeningRationaleError ? "screening-rationale-error" : "screening-rationale-help"
            }
            className="mt-1 block min-h-24 w-full rounded-md border border-slate-300 p-3"
          />
          <span
            id="screening-rationale-help"
            className="mt-1 block text-xs font-normal text-slate-600"
          >
            Required; up to 2,000 characters.
          </span>
          {screeningRationaleError ? (
            <span
              id="screening-rationale-error"
              role="alert"
              className="mt-1 block text-sm text-rose-800"
            >
              {screeningRationaleError}
            </span>
          ) : null}
        </label>
        <button
          type="submit"
          disabled={busy}
          className="min-h-11 rounded-md bg-emerald-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
        >
          Save screening
        </button>
      </form>

      <form onSubmit={submitDecision} className="space-y-3 border-t border-slate-200 pt-5">
        <h3 className="font-semibold text-slate-900">Record decision</h3>
        <label className="block text-sm font-medium">
          Decision
          <select
            className="mt-1 block w-full rounded-md border border-slate-300 p-3"
            value={decision}
            onChange={(event) => setDecision(event.target.value as Decision)}
          >
            <option value="rejected">Reject</option>
            <option value="approved">Approve</option>
          </select>
        </label>
        {decision === "approved" ? (
          <>
            <label className="block text-sm font-medium">
              Member resolution
              <select
                className="mt-1 block w-full rounded-md border border-slate-300 p-3"
                value={resolution}
                onChange={(event) =>
                  setResolution(event.target.value as "new_member" | "existing_member")
                }
              >
                <option value="new_member">Create member after approval</option>
                <option value="existing_member">Associate an existing active parish member</option>
              </select>
            </label>
            {resolution === "existing_member" ? (
              <label className="block text-sm font-medium">
                Existing member ID
                <input
                  required
                  type="text"
                  inputMode="text"
                  pattern="[0-9a-fA-F-]{36}"
                  value={existingMemberId}
                  onChange={(event) => setExistingMemberId(event.target.value)}
                  className="mt-1 block w-full rounded-md border border-slate-300 p-3"
                />
                <span className="mt-1 block text-xs font-normal text-slate-600">
                  Use an identity established through an authorized reconciliation. The system does
                  not infer identity from name or contact similarity.
                </span>
              </label>
            ) : null}
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              Approval records the membership decision and creates or associates a member in the
              same protected workflow. It does not create or activate a Supabase Auth account.
            </p>
          </>
        ) : null}
        <label className="block text-sm font-medium">
          {decision === "rejected" ? "Rejection reason" : "Decision rationale"}
          <textarea
            aria-required="true"
            required
            maxLength={2000}
            value={rationale}
            onChange={(event) => {
              setRationale(event.target.value);
              if (event.target.value.trim()) setRationaleError(null);
            }}
            aria-invalid={!!rationaleError}
            aria-describedby={
              rationaleError ? "decision-rationale-error" : "decision-rationale-help"
            }
            className="mt-1 block min-h-24 w-full rounded-md border border-slate-300 p-3"
          />
          <span
            id="decision-rationale-help"
            className="mt-1 block text-xs font-normal text-slate-600"
          >
            Required; up to 2,000 characters.
          </span>
          {rationaleError ? (
            <span
              id="decision-rationale-error"
              role="alert"
              className="mt-1 block text-sm text-rose-800"
            >
              {rationaleError}
            </span>
          ) : null}
        </label>
        <label className="block text-sm font-medium">
          Evidence reference (optional)
          <input
            maxLength={500}
            value={evidenceReference}
            onChange={(event) => setEvidenceReference(event.target.value)}
            aria-describedby="evidence-reference-help"
            className="mt-1 block w-full rounded-md border border-slate-300 p-3"
          />
          <span
            id="evidence-reference-help"
            className="mt-1 block text-xs font-normal text-slate-600"
          >
            Optional; up to 500 characters. Do not enter sensitive personal information.
          </span>
        </label>
        <button
          type="submit"
          disabled={busy || (decision === "approved" && approvalBlocked)}
          className="min-h-11 rounded-md bg-emerald-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy
            ? "Saving…"
            : decision === "approved"
              ? "Approve application"
              : "Reject application"}
        </button>
        {decision === "approved" && approvalBlocked ? (
          <div className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            {!screeningAllowsApproval ? (
              <p>
                Approval is unavailable until the saved screening supports the selected member
                resolution.
              </p>
            ) : null}
            {detail.consentGate === "blocked" ? (
              <p>
                The eligibility gate is blocked. Contact an authorized consent verifier if review is
                required; this screen provides no bypass.
              </p>
            ) : null}
          </div>
        ) : null}
        {decision === "approved" && !approvalBlocked ? (
          <p className="text-sm text-slate-600">
            Eligibility and consent are checked again by the server and database when you submit.
          </p>
        ) : null}
      </form>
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
