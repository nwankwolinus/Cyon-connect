import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ParishCyonBrand } from "@/components/branding/parish-cyon-brand";
import { TechnicalDirectorWorkspace } from "@/components/technical-director/technical-director-workspace";
import { ApplicantSignOutButton } from "@/modules/applicant-auth/presentation/sign-out-button";
import { canReadMembershipReviewQueue } from "@/modules/membership-review/composition";
import { getTechnicalDirectorWorkspaceAccess } from "@/modules/td-workspace/composition";

export const dynamic = "force-dynamic";

export default async function TechnicalDirectorWorkspacePage() {
  const access = await getTechnicalDirectorWorkspaceAccess();
  if (access.kind === "unauthenticated") return redirect("/applicant/sign-in");
  if (access.kind === "not_technical_director") return redirect("/applicant");
  if (access.kind !== "permitted") {
    return (
      <main className="flex min-h-screen flex-col bg-[#f7f8f4]">
        <header className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-8">
          <ParishCyonBrand />
          <ApplicantSignOutButton />
        </header>
        <div className="grid flex-1 place-items-center px-4 py-8">
          <section
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm"
            role="alert"
          >
            <p className="text-xs font-bold uppercase tracking-[0.15em] text-amber-800">
              CYON Connect
            </p>
            <h1 className="mt-2 text-2xl font-bold text-emerald-950">
              Workspace verification unavailable
            </h1>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              We could not verify your Technical Director appointment. No workspace data is being
              shown. Please try again later, or open your applicant portal.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3 text-sm font-semibold">
              <Link
                href="/technical-director"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-950 px-5 py-2.5 text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900"
              >
                Retry
              </Link>
              <Link
                href="/applicant"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-emerald-900/20 px-5 py-2.5 text-emerald-950 hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900"
              >
                Applicant portal
              </Link>
            </div>
          </section>
        </div>
      </main>
    );
  }

  const showReviewQueueLink = await canReadMembershipReviewQueue();
  return (
    <TechnicalDirectorWorkspace
      context={access.context}
      showReviewQueueLink={showReviewQueueLink}
    />
  );
}
