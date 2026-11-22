import React from "react";
import Link from "next/link";
import { ApplicantFooter } from "@/components/applicant/applicant-footer";
import { ParishCyonBrand } from "@/components/branding/parish-cyon-brand";

export default function ApplicantRegistrationConfirmedPage() {
  return (
    <main className="applicant-page-enter flex min-h-screen flex-col bg-[#f7f8f4] px-5 sm:px-8">
      <header className="mx-auto w-full max-w-6xl py-6 sm:py-8">
        <ParishCyonBrand size="regular" />
      </header>

      <div className="flex flex-1 items-center justify-center py-8 sm:py-12">
        <section className="applicant-stagger w-full max-w-lg rounded-2xl border border-emerald-950/10 bg-white p-6 shadow-xl shadow-emerald-950/5 sm:p-10">
          <div className="applicant-success-mark mb-5 grid size-14 place-items-center rounded-full bg-emerald-50 text-emerald-800 ring-1 ring-emerald-900/10">
            <svg viewBox="0 0 24 24" fill="none" className="size-7" aria-hidden="true">
              <path
                d="m5 12.5 4.2 4.2L19 7"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-emerald-950 sm:text-3xl">
            Email Verified Successfully!
          </h1>

          <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">
            Your email address has been successfully verified. Your CYON Connect applicant account
            is now ready.
          </p>

          <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">
            You can now sign in to access your applicant dashboard and continue with your membership
            application.
          </p>

          <Link
            href="/applicant/sign-in"
            className="applicant-motion-control mt-7 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-emerald-950 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900"
          >
            Sign In to Continue
          </Link>

          <ul className="mt-6 list-disc space-y-2.5 border-t border-slate-100 pt-5 pl-5 text-sm leading-6 text-slate-600">
            <li>Sign in using the email address and password you registered with.</li>
            <li>Your membership application is not complete until you submit it.</li>
            <li>Email verification does not constitute membership approval.</li>
          </ul>
        </section>
      </div>
      <ApplicantFooter />
    </main>
  );
}
