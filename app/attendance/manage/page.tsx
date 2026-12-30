import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PlatformNavigation } from "@/components/platform/platform-navigation";
import {
  createAttendanceServiceRoot,
  hasExecutiveAttendanceAccess,
} from "@/modules/attendance/composition";
import { ExecutiveAttendanceWorkspace } from "@/modules/attendance/presentation/executive-attendance-workspace";

export const dynamic = "force-dynamic";

export default async function ExecutiveAttendanceManagePage() {
  const services = createAttendanceServiceRoot();
  const capRes = await services.getMyCapabilities();
  if (capRes.kind === "unauthenticated") return redirect("/applicant/sign-in");
  if (capRes.kind !== "permitted") {
    return (
      <main className="min-h-screen bg-[#f7f8f4]">
        <PlatformNavigation />
        <section className="mx-auto mt-12 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <h1 className="mt-4 text-2xl font-bold text-emerald-950">Workspace unavailable</h1>
          <Link
            href="/attendance"
            className="mt-5 inline-flex rounded-xl bg-emerald-950 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Back to Attendance
          </Link>
        </section>
      </main>
    );
  }

  const caps = capRes.value;
  if (!hasExecutiveAttendanceAccess(caps)) {
    return (
      <main className="min-h-screen bg-[#f7f8f4]">
        <PlatformNavigation />
        <section className="mx-auto mt-12 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <h1 className="mt-4 text-2xl font-bold text-emerald-950">Attendance management denied</h1>
          <p className="mt-2 text-sm text-slate-600">
            Explicit parish-scoped executive permissions are required to manage attendance sessions.
          </p>
          <Link
            href="/attendance"
            className="mt-5 inline-flex rounded-xl bg-emerald-950 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Member Attendance Portal
          </Link>
        </section>
      </main>
    );
  }

  const sessionsRes = await services.listParishSessions({ limit: 50 });
  const initialSessions = sessionsRes.kind === "permitted" ? sessionsRes.value : [];

  return (
    <main className="min-h-screen bg-[#f7f8f4]">
      <PlatformNavigation showAttendanceManagement />
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-8">
        <ExecutiveAttendanceWorkspace capabilities={caps} initialSessions={initialSessions} />
      </div>
    </main>
  );
}
