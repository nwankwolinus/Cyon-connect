import Link from "next/link";
import type { ReviewApplicationDetail } from "../application/review-contracts";
import { ReviewDecisionPanel } from "./review-decision-panel";

export function ReviewApplicationDetailView({
  detail,
}: {
  readonly detail: ReviewApplicationDetail;
}) {
  const name = [
    detail.applicant.identity.firstName,
    detail.applicant.identity.middleName,
    detail.applicant.identity.surname,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <article className="mx-auto w-full max-w-4xl space-y-6">
      <Link href="/membership-review" className="text-sm font-semibold text-emerald-900 underline">
        Back to review queue
      </Link>
      <header className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.15em] text-amber-800">
          Application detail
        </p>
        <h1 className="mt-2 text-3xl font-bold text-emerald-950">{name || "Applicant"}</h1>
        <p className="mt-2 break-all text-sm text-slate-600">
          Reference: {detail.applicationReference}
        </p>
        <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Status</dt>
            <dd className="mt-1">
              <StatusBadge status={detail.status} />
            </dd>
          </div>
          <Field label="Submitted" value={new Date(detail.submittedAt).toLocaleString()} />
          <Field label="Screening" value={screeningLabel(detail.screeningOutcome)} />
        </dl>
        {detail.isResubmission ? (
          <p className="mt-4 text-sm text-slate-700">
            Resubmitted application
            {detail.resubmittedFromReference ? ` following ${detail.resubmittedFromReference}` : ""}
            .
          </p>
        ) : null}
        {detail.consentGate ? (
          <p className="mt-4 rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm text-slate-800">
            Eligibility gate status: {detail.consentGate === "clear" ? "Clear" : "Blocked"}. This
            status does not include consent evidence; final approval checks are performed
            server-side.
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

      <ReviewDecisionPanel
        detail={{
          applicationReference: detail.applicationReference,
          status: detail.status,
          screeningOutcome: detail.screeningOutcome,
          consentGate: detail.consentGate,
        }}
      />
    </article>
  );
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
