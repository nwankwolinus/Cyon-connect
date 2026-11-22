import Link from "next/link";
import { redirect } from "next/navigation";
import { getTrustedAppDestination } from "@/infrastructure/config/public";
import { getVerifiedApplicant } from "@/modules/applicant-auth/composition";
import {
  PasswordUpdateForm,
  RecoveryRequestForm,
} from "@/modules/applicant-auth/presentation/auth-forms";
import { ApplicantFooter } from "@/components/applicant/applicant-footer";
import { ParishCyonBrand } from "@/components/branding/parish-cyon-brand";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; status?: string }>;
}) {
  const { mode, status } = await searchParams;
  const updating = mode === "update";
  if (updating) {
    let applicant = null;
    try {
      applicant = await getVerifiedApplicant();
    } catch {
      applicant = null;
    }
    if (!applicant) {
      redirect(getTrustedAppDestination("/applicant/sign-in", "recovery-failed").toString());
    }
  }

  return (
    <main className="applicant-page-enter flex min-h-screen flex-col bg-neutral-50 px-5 py-8 sm:px-8">
      <section className="applicant-stagger my-auto mx-auto w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-lg shadow-neutral-900/5 sm:p-8">
        <ParishCyonBrand />
        <h1 className="mt-8 text-xl font-semibold">
          {updating ? "Choose a new password" : "Password recovery"}
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          {updating
            ? "Update the password for the verified identity that opened this link."
            : "Request a password recovery link."}
        </p>
        {status === "recovery-failed" ? (
          <p role="status" className="mt-4 text-sm text-neutral-700">
            The recovery link is invalid or expired. Request a new link.
          </p>
        ) : null}
        {updating ? <PasswordUpdateForm /> : <RecoveryRequestForm />}
        <p className="mt-5 text-sm text-neutral-600">
          <Link
            className="rounded underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
            href="/applicant/sign-in"
          >
            Return to applicant sign in
          </Link>
        </p>
      </section>
      <ApplicantFooter />
    </main>
  );
}
