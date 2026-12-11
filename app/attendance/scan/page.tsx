import React from "react";
import Link from "next/link";
import { ParishCyonBrand } from "@/components/branding/parish-cyon-brand";
import { createAttendanceServiceRoot } from "@/modules/attendance/composition";
import { AttendanceScanClient } from "@/modules/attendance/presentation/attendance-scan-client";

export const dynamic = "force-dynamic";

export default async function AttendanceScanPage() {
  const services = createAttendanceServiceRoot();
  const capRes = await services.getMyCapabilities();
  if (capRes.kind === "unauthenticated") {
    return (
      <main className="min-h-screen bg-[#f7f8f4] px-4 py-8 sm:px-8">
        <div className="mx-auto max-w-5xl">
          <AttendanceScanClient authenticated={false} capabilities={null} initialHistory={[]} />
        </div>
      </main>
    );
  }
  if (capRes.kind !== "permitted") {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f7f8f4] px-4 py-8">
        <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <ParishCyonBrand />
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

  const historyRes = capRes.value.canMemberAttend
    ? await services.listMyAttendanceHistory(25)
    : null;

  return (
    <main className="min-h-screen bg-[#f7f8f4] px-4 py-8 sm:px-8">
      <header className="mx-auto mb-8 flex max-w-5xl items-center justify-between border-b border-slate-200 pb-4">
        <ParishCyonBrand />
        <Link href="/attendance" className="text-sm font-semibold text-emerald-950 hover:underline">
          Attendance Portal
        </Link>
      </header>
      <div className="mx-auto max-w-5xl">
        <AttendanceScanClient
          authenticated
          capabilities={capRes.value}
          initialHistory={historyRes && historyRes.kind === "permitted" ? historyRes.value : []}
        />
      </div>
    </main>
  );
}
