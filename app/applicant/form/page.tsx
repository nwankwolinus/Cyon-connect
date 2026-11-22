import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTrustedAppDestination } from "@/infrastructure/config/public";
import { getVerifiedApplicant } from "@/modules/applicant-auth/composition";
import { ApplicantSignOutButton } from "@/modules/applicant-auth/presentation/sign-out-button";
import {
  getMyMembershipApplicationDraft,
  getMyMembershipApplicationOverview,
  isMembershipApplicationSubmissionAvailable,
} from "@/modules/membership-application/composition";
import { MembershipApplicationForm } from "@/modules/membership-application/presentation/membership-application-form";
import { readApplicantPassportPhoto } from "@/modules/membership-application/composition-photo";
import { ParishCyonBrand } from "@/components/branding/parish-cyon-brand";
import { ApplicantFooter } from "@/components/applicant/applicant-footer";

export const dynamic = "force-dynamic";

export default async function ApplicantApplicationFormPage() {
  let applicant = null;
  try {
    applicant = await getVerifiedApplicant();
  } catch {
    applicant = null;
  }
  if (!applicant)
    redirect(getTrustedAppDestination("/applicant/sign-in", "unavailable").toString());

  const available = await isMembershipApplicationSubmissionAvailable();
  let overview = null;
  let savedDraft = null;
  let applicationDataUnavailable = !available;
  if (available) {
    try {
      overview = await getMyMembershipApplicationOverview(applicant.id);
      if (!overview) applicationDataUnavailable = true;
      else savedDraft = await getMyMembershipApplicationDraft(applicant.id);
    } catch {
      applicationDataUnavailable = true;
    }
  }
  const hasOpenApplication = ["submitted", "under_review", "on_hold", "approved"].includes(
    overview?.application?.status ?? "",
  );
  if (hasOpenApplication) redirect("/applicant");

  const expired = Boolean(
    overview?.expiredDraftDisposed || (savedDraft && "expired" in savedDraft && savedDraft.expired),
  );
  const initialDraft =
    savedDraft && !expired && "payload" in savedDraft ? savedDraft.payload : null;
  const initialStep =
    savedDraft && !expired && "activeStep" in savedDraft ? savedDraft.activeStep : 0;
  const updatedAt =
    savedDraft && !expired && "updatedAt" in savedDraft ? savedDraft.updatedAt : null;
  const savedDraftId =
    savedDraft && !expired && "draftId" in savedDraft ? savedDraft.draftId : null;
  const savedPassportPhotoId =
    savedDraft && !expired && "passportPhotoId" in savedDraft ? savedDraft.passportPhotoId : null;
  const verifiedPassportPhotoId =
    savedPassportPhotoId && savedDraftId
      ? await readApplicantPassportPhoto({ applicantAuthId: applicant.id, draftId: savedDraftId })
          .then(() => savedPassportPhotoId)
          .catch(() => null)
      : null;

  return (
    <main className="applicant-page-enter flex min-h-screen flex-col bg-neutral-50">
      <header className="flex items-center justify-between border-b border-neutral-200 bg-white px-6 py-4">
        <div>
          <ParishCyonBrand />
        </div>
        <div className="flex items-center gap-4">
          <Link
            href="/applicant"
            className="rounded text-sm underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
          >
            My Application
          </Link>
          <ApplicantSignOutButton />
        </div>
      </header>
      {applicationDataUnavailable ? (
        <section className="mx-auto max-w-3xl px-4 py-10" role="status">
          <p className="rounded-md bg-amber-50 p-4 text-sm text-amber-950">
            The application service is temporarily unavailable. Your form has not been submitted.
          </p>
        </section>
      ) : expired ? (
        <section className="mx-auto max-w-3xl px-4 py-10" role="status">
          <p className="rounded-md bg-neutral-100 p-4 text-sm">
            This draft expired after 30 days without a successful save. Its saved answers have been
            deleted. You can start a new application.
          </p>
          <Link href="/applicant" className="mt-4 inline-flex underline">
            Return to My Application
          </Link>
        </section>
      ) : (
        <MembershipApplicationForm
          verifiedEmail={applicant.email}
          submissionEnabled={available}
          draftPersistenceEnabled={available}
          initialDraft={initialDraft}
          initialStep={initialStep}
          initialDraftUpdatedAt={updatedAt}
          initialDraftId={savedDraftId}
          initialPassportPhotoId={verifiedPassportPhotoId}
        />
      )}
      <ApplicantFooter />
    </main>
  );
}
