import * as React from "react";
import Link from "next/link";
import { ParishCyonBrand } from "@/components/branding/parish-cyon-brand";
import { ApplicantSignOutButton } from "@/modules/applicant-auth/presentation/sign-out-button";
import { getMembershipReviewQueue } from "@/modules/membership-review/composition";
import {
  ReviewQueue,
  type ReviewQueueWorkflow,
} from "@/modules/membership-review/presentation/review-queue";
import { getTechnicalDirectorWorkspaceAccess } from "@/modules/td-workspace/composition";

export const dynamic = "force-dynamic";

function parseWorkflow(value: string | undefined): ReviewQueueWorkflow {
  switch (value) {
    case "details":
    case "approve":
    case "reject":
    case "queue":
      return value;
    default:
      return "queue";
  }
}

export default async function MembershipReviewQueuePage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly workflow?: string; readonly from?: string }>;
}) {
  const params = await searchParams;
  const workflow = parseWorkflow(params.workflow);
  const fromTechnicalAdmin = params.from === "technical-admin";
  const result = await getMembershipReviewQueue({ limit: 25 });
  if (result.kind === "permitted") {
    const tdAccess = await getTechnicalDirectorWorkspaceAccess().catch(() => ({
      kind: "unavailable" as const,
    }));
    const showTechnicalDirectorLink = tdAccess.kind === "permitted";
    const returnDestination =
      fromTechnicalAdmin && showTechnicalDirectorLink
        ? {
            href: "/technical-director/governance",
            label: "Return to Technical Admin Governance",
          }
        : showTechnicalDirectorLink
          ? {
              href: "/technical-director",
              label: "Back to Technical Admin Workspace",
            }
          : {
              href: "/applicant",
              label: "Back to Applicant Portal",
            };

    return (
      <main className="applicant-page-enter flex min-h-screen flex-col bg-[#f7f8f4] text-slate-900">
        <header className="border-b border-slate-200 bg-white px-5 py-4 sm:px-8">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
            <ParishCyonBrand />
            <nav
              aria-label="Membership review navigation"
              className="flex flex-wrap items-center gap-3 text-sm font-semibold sm:gap-4"
            >
              {showTechnicalDirectorLink ? (
                <Link
                  href="/technical-director"
                  className="rounded px-1.5 py-1 text-emerald-900 underline underline-offset-4 hover:text-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
                >
                  Technical Admin Workspace
                </Link>
              ) : null}
              <Link
                href="/applicant"
                className="rounded px-1.5 py-1 text-emerald-900 underline underline-offset-4 hover:text-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
              >
                Applicant Portal
              </Link>
              <ApplicantSignOutButton />
            </nav>
          </div>
        </header>
        <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-8">
          <ReviewQueue
            initialPage={result.value}
            workflow={workflow}
            fromTechnicalAdmin={fromTechnicalAdmin}
            returnHref={returnDestination.href}
            returnLabel={returnDestination.label}
          />
        </div>
      </main>
    );
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f8f4] px-4 py-8">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-2xl font-bold text-emerald-950">Review access unavailable</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Sign in with an authorized parish reviewer account. If you believe your access should be
          active, contact the project administrator.
        </p>
        <Link
          href="/applicant/sign-in"
          className="mt-5 inline-flex rounded-md bg-emerald-950 px-4 py-3 text-sm font-semibold text-white"
        >
          Sign in
        </Link>
      </section>
    </main>
  );
}
