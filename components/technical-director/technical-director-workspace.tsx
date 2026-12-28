import React from "react";
import Link from "next/link";
import { ParishCyonBrand } from "@/components/branding/parish-cyon-brand";
import { ApplicantSignOutButton } from "@/modules/applicant-auth/presentation/sign-out-button";
import {
  describeTechnicalDirectorPermissions,
  type TechnicalDirectorWorkspaceContext,
} from "@/modules/td-workspace/presentation/workspace-capabilities";
import { technicalDirectorCapabilityDestination } from "@/modules/td-workspace/presentation/workflow-routes";

type Props = {
  readonly context: TechnicalDirectorWorkspaceContext;
  readonly showReviewQueueLink?: boolean;
};

export function TechnicalDirectorWorkspace({ context, showReviewQueueLink = false }: Props) {
  const capabilities = describeTechnicalDirectorPermissions(context.permissionCodes);

  return (
    <main className="applicant-page-enter flex min-h-screen flex-col bg-[#f7f8f4] text-slate-900">
      <header className="border-b border-slate-200 bg-white px-5 py-4 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <ParishCyonBrand />
          <nav
            aria-label="Workspace navigation"
            className="flex flex-wrap items-center gap-3 text-sm font-semibold sm:gap-4"
          >
            <span
              aria-current="page"
              className="rounded-lg border border-emerald-900/15 bg-emerald-50 px-3 py-1.5 text-emerald-950"
            >
              Technical Admin Workspace
            </span>
            {showReviewQueueLink ? (
              <Link
                className="rounded px-1.5 py-1 text-emerald-900 underline underline-offset-4 hover:text-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
                href="/membership-review"
              >
                Membership review
              </Link>
            ) : null}
            <Link
              className="rounded px-1.5 py-1 text-emerald-900 underline underline-offset-4 hover:text-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
              href="/applicant"
            >
              Applicant Portal
            </Link>
            <ApplicantSignOutButton />
          </nav>
        </div>
      </header>

      <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-8 sm:py-10">
        <section
          aria-labelledby="td-workspace-heading"
          className="rounded-2xl border border-emerald-950/15 bg-emerald-950 p-6 text-white shadow-sm sm:p-8"
        >
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-amber-300">
            CYON CONNECT · ADMINISTRATIVE CONTEXT
          </p>
          <h1
            id="td-workspace-heading"
            className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl"
          >
            Technical Admin Workspace
          </h1>
          <p className="mt-2 text-sm font-medium text-emerald-100">
            Technical Admin · {context.parishName}
          </p>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-emerald-100/90">
            You are signed in to your active parish Technical Admin appointment. This workspace is
            separate from your personal CYON membership application.
          </p>
        </section>

        <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <section
            aria-labelledby="account-context-heading"
            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7"
          >
            <h2 id="account-context-heading" className="text-lg font-semibold text-emerald-950">
              Account and appointment context
            </h2>
            <dl className="mt-5 grid gap-5 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Authenticated user
                </dt>
                <dd className="mt-1 break-all font-medium text-slate-900">{context.userEmail}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Account status
                </dt>
                <dd className="mt-1 font-medium text-emerald-800">
                  Active · Non-member executive account
                </dd>
                <dd className="mt-0.5 text-xs text-slate-500">
                  No CYON member record is required for this appointment.
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Active appointment
                </dt>
                <dd className="mt-1 font-medium text-slate-900">Technical Admin</dd>
                <dd className="mt-0.5 text-xs font-medium text-emerald-800">
                  Appointment status: Active
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Parish scope
                </dt>
                <dd className="mt-1 font-medium text-slate-900">{context.parishName}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Appointment reference
                </dt>
                <dd className="mt-1 break-all font-mono text-xs text-slate-800">
                  {context.appointmentReference}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Assigned
                </dt>
                <dd className="mt-1 text-slate-900">{formatParishDate(context.assignedAt)}</dd>
              </div>
            </dl>
          </section>

          <aside
            aria-labelledby="applicant-portal-card-heading"
            className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7"
          >
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-amber-800">
                Separate personal record
              </p>
              <h2
                id="applicant-portal-card-heading"
                className="mt-2 text-lg font-semibold text-emerald-950"
              >
                Applicant Portal
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Your Technical Admin appointment does not alter or approve your personal membership
                application. Open the Applicant Portal to view your separate application status.
              </p>
            </div>
            <div className="mt-6">
              <Link
                href="/applicant"
                className="applicant-motion-control inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-emerald-900/20 bg-white px-4 py-2.5 text-sm font-semibold text-emerald-950 hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900"
              >
                Open Applicant Portal
              </Link>
            </div>
          </aside>
        </div>

        <section
          aria-labelledby="authorized-capabilities-heading"
          className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2
                id="authorized-capabilities-heading"
                className="text-lg font-semibold text-emerald-950"
              >
                Authorized parish capabilities
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Capabilities derived from your live server-verified Technical Admin permission
                grants ({capabilities.length} active).
              </p>
            </div>
          </div>

          {capabilities.length === 0 ? (
            <p
              role="status"
              className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700"
            >
              No active Technical Admin permission grants are currently assigned to this
              appointment.
            </p>
          ) : (
            <ul className="mt-5 grid gap-3 sm:grid-cols-2">
              {capabilities.map((capability) => (
                <li
                  key={capability.code}
                  className="rounded-xl border border-slate-200 bg-[#f7f8f4] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                      {capability.category}
                    </span>
                    <Link
                      href={technicalDirectorCapabilityDestination(capability.code)}
                      className={
                        capability.availability === "Available"
                          ? "rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-900"
                          : "rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900"
                      }
                    >
                      {capability.availability === "Available"
                        ? "Available · Open"
                        : capability.availability === "Server-controlled"
                          ? "Server-controlled · Review"
                          : "Authorisation required · Review"}
                    </Link>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-slate-900">{capability.label}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-600">{capability.description}</p>
                  <p className="mt-2 break-all font-mono text-[11px] text-slate-500">
                    {capability.code}
                  </p>
                  {capability.additionalRequiredPermissions.length > 0 ? (
                    <p className="mt-1 break-all text-[11px] text-amber-900">
                      Also requires: {capability.additionalRequiredPermissions.join(", ")}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <footer className="mt-auto border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-5 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>© {new Date().getFullYear()} CYON Connect · Technical Admin Workspace</p>
          <p>{context.parishName}</p>
        </div>
      </footer>
    </main>
  );
}

function formatParishDate(value: string): string {
  return new Date(value).toLocaleDateString("en-NG", {
    dateStyle: "long",
    timeZone: "Africa/Lagos",
  });
}
