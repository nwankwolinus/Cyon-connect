import React from "react";
import Link from "next/link";
import { PlatformNavigation } from "@/components/platform/platform-navigation";
import { ApplicantFooter } from "@/components/applicant/applicant-footer";
import {
  createAttendanceServiceRoot,
  hasExecutiveAttendanceAccess,
} from "@/modules/attendance/composition";

export const dynamic = "force-dynamic";

const communityUpdates = [
  {
    category: "Faith & fellowship",
    title: "Grow together in faith",
    description:
      "Share reflections, encourage one another, and stay connected with the CYON community at our parish.",
  },
  {
    category: "Community",
    title: "A place for every member",
    description:
      "Keep up with parish announcements and find ways to take part in the life of the community.",
  },
];

export default async function HomePage() {
  const capabilities = await createAttendanceServiceRoot().getMyCapabilities();
  const showAttendanceManagement =
    capabilities.kind === "permitted" && hasExecutiveAttendanceAccess(capabilities.value);

  return (
    <main className="min-h-screen bg-[#f7f8f4] text-slate-900">
      <PlatformNavigation showAttendanceManagement={showAttendanceManagement} />

      <section className="relative isolate overflow-hidden bg-emerald-950 text-white">
        <div
          aria-hidden="true"
          className="absolute -right-32 -top-40 -z-10 size-[36rem] rounded-full bg-emerald-700/50 blur-3xl"
        />
        <div className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-24">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-300">
            Catholic Youth Organization of Nigeria
          </p>
          <h1 className="mt-5 max-w-3xl text-4xl font-extrabold leading-tight tracking-tight sm:text-6xl">
            Faith, friendship and service — connected.
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-8 text-emerald-100">
            Welcome to CYON Connect, the community home for SS Joachim and Anne Parish, Ijegun. Find
            the latest updates, join parish activities and stay close to one another.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="#community"
              className="rounded-xl bg-amber-300 px-5 py-3 text-sm font-bold text-emerald-950 hover:bg-amber-200"
            >
              Explore the community
            </Link>
            <Link
              href="/applicant"
              className="rounded-xl border border-white/30 px-5 py-3 text-sm font-bold text-white hover:bg-white/10"
            >
              Member profile
            </Link>
          </div>
        </div>
      </section>

      <div className="mx-auto grid max-w-7xl gap-8 px-5 py-10 sm:px-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:py-14">
        <section id="community" aria-labelledby="community-heading" className="scroll-mt-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-amber-800">
                Together in community
              </p>
              <h2
                id="community-heading"
                className="mt-2 text-3xl font-extrabold tracking-tight text-emerald-950"
              >
                Community feed
              </h2>
            </div>
            <Link
              href="/applicant"
              className="text-sm font-semibold text-emerald-900 underline underline-offset-4"
            >
              Connect with your profile
            </Link>
          </div>
          <div className="mt-6 space-y-4">
            {communityUpdates.map((update) => (
              <article
                key={update.title}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-amber-800">
                  {update.category}
                </p>
                <h3 className="mt-2 text-xl font-bold text-emerald-950">{update.title}</h3>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                  {update.description}
                </p>
                <Link
                  href="/applicant"
                  className="mt-4 inline-flex rounded-lg px-1 py-1 text-sm font-semibold text-emerald-900 underline underline-offset-4"
                >
                  Visit your profile
                </Link>
              </article>
            ))}
          </div>
        </section>

        <aside className="space-y-6">
          <section
            aria-labelledby="announcements-heading"
            className="rounded-2xl border border-amber-200 bg-amber-50 p-6"
          >
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-amber-800">
              Stay informed
            </p>
            <h2 id="announcements-heading" className="mt-2 text-xl font-bold text-emerald-950">
              Parish announcements
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-700">
              Important community notices and updates will be shared here.
            </p>
          </section>

          <section
            id="activities"
            aria-labelledby="activities-heading"
            className="scroll-mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-amber-800">
              Take part
            </p>
            <h2 id="activities-heading" className="mt-2 text-xl font-bold text-emerald-950">
              Activities & attendance
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Check in to parish gatherings and keep track of your attendance.
            </p>
            <Link
              href="/attendance"
              className="mt-4 inline-flex rounded-xl bg-emerald-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              Open attendance portal
            </Link>
          </section>
        </aside>
      </div>

      <ApplicantFooter />
    </main>
  );
}
