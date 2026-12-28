import * as React from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getMembershipReviewEligibilityDisplay } from "@/modules/membership-application/composition";
import {
  getMembershipReviewApplicationDetail,
  getMembershipReviewCapabilities,
  getMembershipReviewSupplement,
  resolveMembershipApplicationDecisionTarget,
} from "@/modules/membership-review/composition";
import { ReviewApplicationDetailView } from "@/modules/membership-review/presentation/review-application-detail";

export const dynamic = "force-dynamic";

function parseWorkflow(value: string | undefined): "details" | "approve" | "reject" {
  if (value === "approve" || value === "reject") return value;
  return "details";
}

export default async function MembershipReviewApplicationPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly reference: string }>;
  readonly searchParams: Promise<{ readonly action?: string; readonly from?: string }>;
}) {
  const [{ reference }, query] = await Promise.all([params, searchParams]);
  const workflow = parseWorkflow(query.action);
  const fromTechnicalAdmin = query.from === "technical-admin";
  const result = await getMembershipReviewApplicationDetail(reference);
  if (result.kind === "permitted") {
    const [supplementResult, capabilitiesResult] = await Promise.all([
      getMembershipReviewSupplement(reference),
      getMembershipReviewCapabilities(reference),
    ]);
    const capabilities =
      capabilitiesResult.kind === "permitted"
        ? capabilitiesResult.value
        : { canReadDetails: false, canApprove: false, canReject: false };
    const supplement =
      supplementResult.kind === "permitted" ? supplementResult.value : null;
    let age: number | null = null;
    let eligibilityStatus:
      | "not_requested"
      | "verified"
      | "missing_dob"
      | "invalid_dob"
      | "cryptographic_failure"
      | "configuration_missing"
      | "authorization_denied"
      | "service_unavailable" = "not_requested";
    const reviewable = ["submitted", "under_review", "on_hold"].includes(result.value.status);
    if (reviewable && capabilities.canApprove) {
      const target = await resolveMembershipApplicationDecisionTarget(reference, "approved");
      if (target.kind === "permitted") {
        const eligibility = await getMembershipReviewEligibilityDisplay(target.applicationId);
        if (eligibility.kind === "permitted") {
          age = eligibility.age;
          eligibilityStatus = "verified";
        } else {
          eligibilityStatus = eligibility.reason;
        }
      } else {
        eligibilityStatus =
          target.kind === "denied" || target.kind === "unauthenticated"
            ? "authorization_denied"
            : "service_unavailable";
      }
    }

    return (
      <main className="min-h-screen bg-[#f7f8f4] px-4 py-8 sm:px-8">
        <ReviewApplicationDetailView
          detail={result.value}
          supplement={supplement}
          supplementError={
            supplementResult.kind === "unavailable" || supplementResult.kind === "denied"
          }
          age={age}
          eligibilityStatus={eligibilityStatus}
          canApprove={capabilities.canApprove}
          canReject={capabilities.canReject}
          workflow={workflow}
          fromTechnicalAdmin={fromTechnicalAdmin}
          authorizationError={capabilitiesResult.kind === "unavailable"}
        />
      </main>
    );
  }

  if (result.kind === "unauthenticated") redirect("/applicant/sign-in");
  if (result.kind === "not_found" || result.kind === "invalid") notFound();
  if (result.kind === "denied") {
    return (
      <AccessDeniedPage>
        Your current parish appointment does not have permission to read membership application
        details.
      </AccessDeniedPage>
    );
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f8f4] px-4 py-8">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-2xl font-bold text-emerald-950">Application details could not load</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          A review service error occurred. The application was not treated as missing; please retry
          later.
        </p>
        <Link
          href="/membership-review"
          className="mt-5 inline-flex rounded-md bg-emerald-950 px-4 py-3 text-sm font-semibold text-white"
        >
          Return to review queue
        </Link>
      </section>
    </main>
  );
}

function AccessDeniedPage({ children }: { readonly children: ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f8f4] px-4 py-8">
      <section
        role="alert"
        className="w-full max-w-lg rounded-2xl border border-amber-300 bg-white p-8 text-center"
      >
        <h1 className="text-2xl font-bold text-emerald-950">Review access denied</h1>
        <p className="mt-3 text-sm leading-6 text-slate-700">{children}</p>
        <Link
          href="/membership-review"
          className="mt-5 inline-flex rounded-md bg-emerald-950 px-4 py-3 text-sm font-semibold text-white"
        >
          Return to review queue
        </Link>
      </section>
    </main>
  );
}
