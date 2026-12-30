import React from "react";
import Link from "next/link";
import { PlatformNavigation } from "@/components/platform/platform-navigation";
import {
  createAttendanceServiceRoot,
  hasExecutiveAttendanceAccess,
} from "@/modules/attendance/composition";
import { AttendanceScanClient } from "@/modules/attendance/presentation/attendance-scan-client";

export const dynamic = "force-dynamic";

export default async function AttendanceScanPage() {
  const services = createAttendanceServiceRoot();
  const capRes = await services.getMyCapabilities();
  if (capRes.kind === "unauthenticated") {
    return (
      <main className="min-h-screen bg-[#f7f8f4]">
        <PlatformNavigation />
        <div className="mx-auto max-w-5xl px-4 py-8 sm:px-8">
          <AttendanceScanClient
            authenticated={false}
            capabilities={null}
            initialHistory={[]}
            initialAvailableSessions={[]}
          />
        </div>
      </main>
    );
  }
  if (capRes.kind !== "permitted") {
    return (
      <main className="min-h-screen bg-[#f7f8f4]">
        <PlatformNavigation />
        <section className="mx-auto mt-12 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <h1 className="mt-4 text-2xl font-bold text-emerald-950">Check-in unavailable</h1>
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

  const [historyRes, sessionsRes] = capRes.value.canMemberAttend
    ? await Promise.all([
        services.listMyAttendanceHistory(25),
        services.listMyAvailableAttendanceSessions(20),
      ])
    : [null, null];
  const initialAvailableSessions = capRes.value.canMemberAttend
    ? sessionsRes?.kind === "permitted"
      ? sessionsRes.value
      : null
    : [];

  return (
    <main className="min-h-screen bg-[#f7f8f4]">
      <PlatformNavigation showAttendanceManagement={hasExecutiveAttendanceAccess(capRes.value)} />
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-8">
        <AttendanceScanClient
          authenticated
          capabilities={capRes.value}
          initialHistory={historyRes && historyRes.kind === "permitted" ? historyRes.value : []}
          initialAvailableSessions={initialAvailableSessions}
        />
      </div>
    </main>
  );
}
