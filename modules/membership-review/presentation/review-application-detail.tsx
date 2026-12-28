import * as React from "react";
import Link from "next/link";
import type {
  ReviewApplicationDetail,
  ReviewApplicationSupplement,
} from "../application/review-contracts";
import { ReviewApplicantPhoto } from "./review-applicant-photo";
import { ReviewDecisionPanel } from "./review-decision-panel";

export function ReviewApplicationDetailView({
  detail,
  supplement,
  supplementError = false,
  age,
  eligibilityStatus = "not_requested",
  canApprove,
  canReject,
  authorizationError = false,
  workflow = "details",
  fromTechnicalAdmin = false,
}: {
  readonly detail: ReviewApplicationDetail;
  readonly supplement: ReviewApplicationSupplement | null;
  readonly supplementError?: boolean;
  readonly age: number | null;
  readonly eligibilityStatus?:
    | "not_requested"
    | "verified"
    | "missing_dob"
    | "invalid_dob"
    | "cryptographic_failure"
    | "configuration_missing"
    | "authorization_denied"
    | "service_unavailable";
  readonly canApprove: boolean;
  readonly canReject: boolean;
  readonly authorizationError?: boolean;
  readonly workflow?: "details" | "approve" | "reject";
  readonly fromTechnicalAdmin?: boolean;
}) {
  const name = [
    detail.applicant.identity.firstName,
    detail.applicant.identity.middleName,
    detail.applicant.identity.surname,
  ]
    .filter(Boolean)
    .join(" ");
  const queueParams = new URLSearchParams({ workflow });
  if (fromTechnicalAdmin) queueParams.set("from", "technical-admin");
  const queueHref =
    workflow === "details" && !fromTechnicalAdmin
      ? "/membership-review"
      : `/membership-review?${queueParams.toString()}`;

  return (
    <article className="mx-auto w-full max-w-4xl space-y-6">
      <Link href={queueHref} className="text-sm font-semibold text-emerald-900 underline">
        {workflow === "reject"
          ? "Back to rejection workflow"
          : workflow === "approve"
            ? "Back to approval workflow"
            : "Back to review queue"}
      </Link>
      {fromTechnicalAdmin ? (
        <Link
          href="/technical-director/governance"
          className="ml-4 text-sm font-semibold text-emerald-900 underline"
        >
          Technical Admin Governance
        </Link>
      ) : null}
      <header className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.15em] text-amber-800">Application detail</p>
        <div className="mt-3 flex flex-wrap items-start gap-6">
          <ReviewApplicantPhoto
            applicationReference={detail.applicationReference}
            photoAvailable={supplement?.photoAvailable ?? null}
            applicantName={name || "Applicant"}
          />
          <div className="min-w-[16rem] flex-1">
            <h1 className="text-3xl font-bold text-emerald-950">{name || "Applicant"}</h1>
            <p className="mt-2 break-all text-sm text-slate-600">
              Reference: {detail.applicationReference}
            </p>
            <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Status
                </dt>
                <dd className="mt-1">
                  <StatusBadge status={detail.status} />
                </dd>
              </div>
              <Field label="Submitted" value={new Date(detail.submittedAt).toLocaleString()} />
              <Field label="Screening on record" value={screeningLabel(detail.screeningOutcome)} />
              {age !== null ? <Field label="Age on parish date" value={String(age)} /> : null}
            </dl>
            {eligibilityStatus !== "verified" && eligibilityStatus !== "not_requested" ? (
              <p role="alert" className="mt-3 text-sm text-rose-800">
                {eligibilityErrorMessage(eligibilityStatus)}
              </p>
            ) : null}
            {detail.isResubmission ? (
              <p className="mt-4 text-sm text-slate-700">
                Resubmitted application
                {detail.resubmittedFromReference
                  ? ` following ${detail.resubmittedFromReference}`
                  : ""}
                .
              </p>
            ) : null}
            {detail.consentGate ? (
              <p className="mt-4 rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm text-slate-800">
                Eligibility gate status: {detail.consentGate === "clear" ? "Clear" : "Blocked"}.
                Final approval checks are repeated by the protected decision workflow.
              </p>
            ) : null}
          </div>
        </div>
        {supplementError ? (
          <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-900">
            Protected applicant details could not be loaded. Retry before making a decision.
          </p>
        ) : null}
        {authorizationError ? (
          <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-900">
            Reviewer permissions could not be verified. Decision actions are disabled; retry before
            continuing.
          </p>
        ) : null}
      </header>

      <section
        className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
        aria-labelledby="applicant-summary"
      >
        <h2 id="applicant-summary" className="text-xl font-semibold text-slate-950">
          Applicant information
        </h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="First name" value={detail.applicant.identity.firstName} />
          <Field label="Middle name" value={detail.applicant.identity.middleName} />
          <Field label="Surname" value={detail.applicant.identity.surname} />
          {detail.applicant.identity.sex ? (
            <Field label="Sex" value={detail.applicant.identity.sex} />
          ) : null}
          {detail.applicant.identity.maritalStatus ? (
            <Field label="Marital status" value={detail.applicant.identity.maritalStatus} />
          ) : null}
          <Field label="Verified email" value={detail.applicant.contact.verifiedEmail} />
          <Field label="Primary phone" value={detail.applicant.contact.primaryPhone} />
        </dl>
      </section>

      {supplement?.safeguardingAvailable && supplement.emergencyContact ? (
        <section
          className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
          aria-labelledby="emergency-contact-heading"
        >
          <h2 id="emergency-contact-heading" className="text-xl font-semibold text-slate-950">
            Emergency contact
          </h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Name" value={supplement.emergencyContact.fullName} />
            <Field label="Relationship" value={supplement.emergencyContact.relationship} />
            <Field label="Primary phone" value={supplement.emergencyContact.primaryPhone} />
            <Field
              label="Alternative phone"
              value={supplement.emergencyContact.alternativePhone}
            />
            <Field
              label="Purpose acknowledged"
              value={
                supplement.emergencyContact.purposeAcknowledged === null
                  ? null
                  : supplement.emergencyContact.purposeAcknowledged
                    ? "Yes"
                    : "No"
              }
            />
          </dl>
        </section>
      ) : null}

      {detail.applicant.addresses ? (
        <section
          className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
          aria-labelledby="addresses-heading"
        >
          <h2 id="addresses-heading" className="text-xl font-semibold text-slate-950">
            Addresses
          </h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field
              label="Residential"
              value={formatAddress(detail.applicant.addresses.residential)}
            />
            {!detail.applicant.addresses.permanentSameAsResidential ? (
              <Field
                label="Permanent"
                value={formatAddress(detail.applicant.addresses.permanent)}
              />
            ) : null}
          </dl>
        </section>
      ) : null}

      <section
        className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
        aria-labelledby="parish-history-heading"
      >
        <h2 id="parish-history-heading" className="text-xl font-semibold text-slate-950">
          Parish history
        </h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Journey" value={detail.applicant.parishHistory.journey} />
          <Field
            label="Currently belongs elsewhere"
            value={yesNo(detail.applicant.parishHistory.currentlyBelongsElsewhere)}
          />
          <Field
            label="Current parish"
            value={parishValue(detail.applicant.parishHistory.currentParish)}
          />
          <Field
            label="Previously belonged elsewhere"
            value={yesNo(detail.applicant.parishHistory.previouslyBelongedElsewhere)}
          />
          <Field
            label="Previous parish"
            value={parishValue(detail.applicant.parishHistory.previousParish)}
          />
        </dl>
      </section>

      <section
        className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
        aria-labelledby="participation-heading"
      >
        <h2 id="participation-heading" className="text-xl font-semibold text-slate-950">
          Participation and occupation
        </h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Occupation status" value={detail.applicant.occupation.status} />
          <Field label="Occupation" value={detail.applicant.occupation.description} />
          <Field label="Societies" value={detail.applicant.societies.join(", ") || "None listed"} />
        </dl>
      </section>

      {detail.applicant.sacraments ? (
        <section
          className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
          aria-labelledby="sacraments-heading"
        >
          <h2 id="sacraments-heading" className="text-xl font-semibold text-slate-950">
            Sacramental information
          </h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Baptism" value={formatSacrament(detail.applicant.sacraments.baptism)} />
            <Field
              label="First Holy Communion"
              value={formatSacrament(detail.applicant.sacraments.firstHolyCommunion)}
            />
            <Field
              label="Confirmation"
              value={formatSacrament(detail.applicant.sacraments.confirmation)}
            />
            <Field
              label="Matrimony"
              value={formatSacrament(detail.applicant.sacraments.matrimony)}
            />
          </dl>
        </section>
      ) : null}

      {supplement?.safeguardingAvailable && supplement.school ? (
        <section className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
          <h2 className="text-xl font-semibold text-slate-950">School</h2>
          <p className="mt-3 text-sm text-slate-800">{supplement.school}</p>
        </section>
      ) : null}
      {supplement && !supplement.safeguardingAvailable ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          Safeguarding information is restricted to authorised reviewers.
        </p>
      ) : null}

      <ReviewDecisionPanel
        key={`${detail.applicationReference}:${workflow}`}
        detail={{
          applicationReference: detail.applicationReference,
          status: detail.status,
          screeningOutcome: detail.screeningOutcome,
        }}
        applicantName={name || "Applicant"}
        age={age}
        canApprove={canApprove && !authorizationError}
        canReject={canReject}
        guidanceConsentRequired={supplement?.guidanceConsentRequired ?? null}
        consentStatus={supplement?.consentStatus ?? null}
        consentEvidence={supplement?.consentEvidence ?? null}
        eligibilityStatus={eligibilityStatus}
        supplementError={supplementError}
      />
    </article>
  );
}

function eligibilityErrorMessage(
  status: Exclude<
    NonNullable<Parameters<typeof ReviewApplicationDetailView>[0]["eligibilityStatus"]>,
    "not_requested" | "verified"
  >,
): string {
  switch (status) {
    case "missing_dob":
      return "Date of birth is not recorded for this application. Approval remains blocked.";
    case "invalid_dob":
      return "Date-of-birth data is invalid. Age eligibility could not be verified.";
    case "cryptographic_failure":
      return "Protected date-of-birth data could not be verified. Approval remains blocked.";
    case "configuration_missing":
      return "Required protected-data configuration is unavailable. Approval remains blocked.";
    case "authorization_denied":
      return "Reviewer authorization could not be verified. Decision actions are disabled.";
    case "service_unavailable":
      return "The age-eligibility service is temporarily unavailable. Please retry.";
  }
}

function StatusBadge({ status }: { readonly status: ReviewApplicationDetail["status"] }) {
  const labels: Record<ReviewApplicationDetail["status"], string> = {
    submitted: "Submitted",
    under_review: "Under review",
    on_hold: "On hold",
    approved: "Approved",
    rejected: "Rejected",
  };
  const appearance =
    status === "approved"
      ? "border-emerald-800/20 bg-emerald-50 text-emerald-950"
      : status === "rejected"
        ? "border-rose-800/20 bg-rose-50 text-rose-950"
        : "border-amber-800/20 bg-amber-50 text-amber-950";
  return (
    <span
      className={`inline-flex min-h-7 items-center rounded-full border px-2.5 text-xs font-semibold ${appearance}`}
    >
      {labels[status]}
    </span>
  );
}

function screeningLabel(value: ReviewApplicationDetail["screeningOutcome"]): string {
  if (value === "not_duplicate") return "No existing member identified";
  if (value === "confirmed_duplicate") return "Existing member match confirmed";
  if (value === "inconclusive") return "Inconclusive";
  return "Not recorded";
}

function Field({ label, value }: { readonly label: string; readonly value: string | null }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-900">
        {value || "Not provided"}
      </dd>
    </div>
  );
}

function formatAddress(
  address: NonNullable<ReviewApplicationDetail["applicant"]["addresses"]>["residential"] | null,
) {
  if (!address) return "Not provided";
  return (
    [address.street, address.area, address.city, address.state, address.country]
      .filter(Boolean)
      .join(", ") || "Not provided"
  );
}

function parishValue(
  value: { readonly name: string | null; readonly location: string | null } | null,
) {
  return value
    ? [value.name, value.location].filter(Boolean).join(", ") || "Not provided"
    : "Not applicable";
}

function yesNo(value: boolean | null) {
  return value === null ? "Not provided" : value ? "Yes" : "No";
}

function formatSacrament(
  value: NonNullable<ReviewApplicationDetail["applicant"]["sacraments"]>["baptism"] | null,
) {
  if (!value) return "Not provided";
  const details = [value.status, value.date, value.place].filter(Boolean);
  return details.join(" — ") || "Not provided";
}
