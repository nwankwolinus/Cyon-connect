import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PlatformNavigation } from "@/components/platform/platform-navigation";
import {
  createAttendanceServiceRoot,
  hasExecutiveAttendanceAccess,
} from "@/modules/attendance/composition";
import { MemberAttendancePortal } from "@/modules/attendance/presentation/member-attendance-portal";

export const dynamic = "force-dynamic";

export default async function AttendancePage() {
  const services = createAttendanceServiceRoot();
  const capRes = await services.getMyCapabilities();
  if (capRes.kind === "unauthenticated") return redirect("/applicant/sign-in");
  if (capRes.kind !== "permitted") {
    return (
      <main className="min-h-screen bg-[#f7f8f4]">
        <PlatformNavigation />
        <section className="mx-auto mt-12 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <h1 className="mt-4 text-2xl font-bold text-emerald-950">Attendance unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">
            Could not verify your parish attendance access right now.
          </p>
          <Link
            href="/applicant"
            className="mt-5 inline-flex rounded-xl bg-emerald-950 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Return to Portal
          </Link>
        </section>
      </main>
    );
  }

  const [historyRes, sessionsRes] = capRes.value.canMemberAttend
    ? await Promise.all([
        services.listMyAttendanceHistory(50),
        services.listMyAvailableAttendanceSessions(20),
      ])
    : [null, null];
  const initialHistory = historyRes && historyRes.kind === "permitted" ? historyRes.value : [];
  const initialAvailableSessions = capRes.value.canMemberAttend
    ? sessionsRes?.kind === "permitted"
      ? sessionsRes.value
      : null
    : [];

  return (
    <main className="min-h-screen bg-[#f7f8f4]">
      <PlatformNavigation showAttendanceManagement={hasExecutiveAttendanceAccess(capRes.value)} />
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-8">
        <MemberAttendancePortal
          capabilities={capRes.value}
          initialHistory={initialHistory}
          initialAvailableSessions={initialAvailableSessions}
        />
      </div>
    </main>
  );
}
