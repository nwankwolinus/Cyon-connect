import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ParishCyonBrand } from "@/components/branding/parish-cyon-brand";
import { createAttendanceServiceRoot } from "@/modules/attendance/composition";
import { SessionReportAndMarkingPanel } from "@/modules/attendance/presentation/session-report-panel";

export const dynamic = "force-dynamic";

export default async function ExecutiveAttendanceSessionDetailPage({
  params,
}: {
  readonly params: Promise<{ readonly reference: string }>;
}) {
  const { reference } = await params;
  const services = createAttendanceServiceRoot();
  const capRes = await services.getMyCapabilities();
  if (capRes.kind === "unauthenticated") return redirect("/applicant/sign-in");

  if (capRes.kind !== "permitted" || !capRes.value.canReadReport) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f7f8f4] px-4 py-8">
        <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <ParishCyonBrand />
          <h1 className="mt-4 text-2xl font-bold text-emerald-950">Session report denied</h1>
          <p className="mt-2 text-sm text-slate-600">
            Explicit parish report-reading permission is required to view attendance reports.
          </p>
          <Link
            href="/attendance/manage"
            className="mt-5 inline-flex rounded-xl bg-emerald-950 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Back to Attendance Workspace
          </Link>
        </section>
      </main>
    );
  }

  const [reportRes, historyRes] = await Promise.all([
    services.getSessionReport(reference),
    services.getRecordHistory(reference),
  ]);
  if (reportRes.kind !== "permitted") {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f7f8f4] px-4 py-8">
        <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <ParishCyonBrand />
          <h1 className="mt-4 text-2xl font-bold text-emerald-950">Session report unavailable</h1>
          <Link
            href="/attendance/manage"
            className="mt-5 inline-flex rounded-xl bg-emerald-950 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Back to Attendance Workspace
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f7f8f4] px-4 py-8 sm:px-8">
      <header className="mx-auto mb-8 flex max-w-5xl items-center justify-between border-b border-slate-200 pb-4">
        <ParishCyonBrand />
        <Link href="/applicant" className="text-sm font-semibold text-emerald-950 hover:underline">
          Portal Home
        </Link>
      </header>
      <div className="mx-auto max-w-5xl">
        <SessionReportAndMarkingPanel
          capabilities={capRes.value}
          initialReport={reportRes.value}
          initialHistory={historyRes.kind === "permitted" ? historyRes.value : []}
        />
      </div>
    </main>
  );
}
