import React from "react";
import Link from "next/link";
import { ApplicantSignInForm } from "@/modules/applicant-auth/presentation/auth-forms";
import { ParishCyonBrand } from "@/components/branding/parish-cyon-brand";
import { ApplicantFooter } from "@/components/applicant/applicant-footer";

export default async function ApplicantSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; next?: string }>;
}) {
  const { status, next } = await searchParams;
  const returnTo = next === "/attendance/scan" ? next : undefined;
  return (
    <main className="applicant-page-enter flex min-h-screen flex-col bg-neutral-50 px-5 py-8 sm:px-8">
      <section className="applicant-stagger my-auto mx-auto w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-lg shadow-neutral-900/5 sm:p-8">
        <ParishCyonBrand />
        <h1 className="mt-8 text-xl font-semibold">Applicant sign in</h1>
        <p className="mt-2 text-sm text-neutral-600">
          Sign in with the email identity you verified.
        </p>
        <ApplicantSignInForm status={status} returnTo={returnTo} />
        <div className="mt-5 flex justify-between text-sm text-neutral-600">
          <Link
            className="rounded underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
            href="/applicant/register"
          >
            Register
          </Link>
          <Link
            className="rounded underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
            href="/auth/reset-password"
          >
            Forgot password?
          </Link>
        </div>
        <p className="mt-5 text-center text-sm">
          <Link
            className="rounded font-medium text-emerald-900 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
            href="/applicant"
          >
            Membership information
          </Link>
        </p>
      </section>
      <ApplicantFooter />
    </main>
  );
}
