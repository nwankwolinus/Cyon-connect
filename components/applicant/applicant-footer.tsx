import React from "react";
import Link from "next/link";

/** Shared footer for public and authenticated applicant experiences. */
export function ApplicantFooter() {
  return (
    <footer className="applicant-footer mt-auto border-t border-emerald-950/10 bg-white text-slate-700">
      <div className="mx-auto grid w-full max-w-7xl gap-9 px-5 py-9 sm:px-8 md:grid-cols-[1.25fr_0.75fr_1fr] md:py-11">
        <div>
          <p className="text-xs font-extrabold tracking-[0.16em] text-emerald-950">CYON CONNECT</p>
          <h2 className="mt-2 text-lg font-bold text-emerald-950">Applicant membership portal</h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-slate-600">
            SS Joachim and Anne Parish, Ijegun. Create an account, complete your application, and
            follow its progress through parish review.
          </p>
        </div>

        <nav aria-label="Applicant resources">
          <h2 className="text-sm font-bold text-slate-900">Applicant resources</h2>
          <ul className="mt-3 space-y-2.5 text-sm">
            <li>
              <Link className="applicant-footer-link" href="/applicant">
                Membership information
              </Link>
            </li>
            <li>
              <Link className="applicant-footer-link" href="/applicant/register">
                Create an applicant account
              </Link>
            </li>
            <li>
              <Link className="applicant-footer-link" href="/applicant/sign-in">
                Applicant sign in
              </Link>
            </li>
          </ul>
        </nav>

        <div className="rounded-2xl border border-emerald-900/10 bg-[#f7f8f4] p-4 sm:p-5">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-amber-800">
            Your application
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-700">
            Save your progress as you go. Your application is sent for review only when you choose
            to submit it.
          </p>
          <Link
            className="applicant-footer-link mt-3 inline-flex font-semibold"
            href="/applicant/sign-in"
          >
            Continue to applicant sign in{" "}
            <span aria-hidden="true" className="ml-1">
              →
            </span>
          </Link>
        </div>
      </div>

      <div className="border-t border-slate-200">
        <div className="mx-auto flex max-w-7xl flex-col gap-1 px-5 py-4 text-xs text-slate-500 sm:px-8 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} CYON Connect</p>
          <p>SS Joachim and Anne Parish, Ijegun</p>
        </div>
      </div>
    </footer>
  );
}
