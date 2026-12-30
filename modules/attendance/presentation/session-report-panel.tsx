"use client";

import React, { useState } from "react";
import Link from "next/link";
import type {
  AttendanceActorCapabilities,
  AttendanceRecordHistoryEntry,
  AttendanceSessionReport,
} from "@/modules/attendance/application/ports";

interface Props {
  readonly capabilities: AttendanceActorCapabilities;
  readonly initialReport: AttendanceSessionReport;
  readonly initialHistory: readonly AttendanceRecordHistoryEntry[];
}

export function SessionReportAndMarkingPanel({
  capabilities,
  initialReport,
  initialHistory,
}: Props) {
  const [report, setReport] = useState<AttendanceSessionReport>(initialReport);
  const [history, setHistory] = useState<readonly AttendanceRecordHistoryEntry[]>(initialHistory);
  const [targetMemberId, setTargetMemberId] = useState("");
  const [attendanceStatus, setAttendanceStatus] = useState("present");
  const [sourceKind, setSourceKind] = useState("manual_executive");
  const [reason, setReason] = useState("");
  const [evidenceReference, setEvidenceReference] = useState("");
  const [mode, setMode] = useState<"mark" | "correct">("mark");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refreshReport() {
    const [reportRes, historyRes] = await Promise.all([
      fetch(`/api/attendance/sessions/${report.sessionReference}/report`),
      fetch(`/api/attendance/sessions/${report.sessionReference}/history`),
    ]);
    if (reportRes.ok) {
      setReport((await reportRes.json()) as AttendanceSessionReport);
    }
    if (historyRes.ok) {
      setHistory((await historyRes.json()) as AttendanceRecordHistoryEntry[]);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);
    setError(null);
    const isCorrect = mode === "correct";
    const body = isCorrect
      ? {
          targetMemberId: targetMemberId.trim(),
          newStatus: attendanceStatus,
          reason: reason.trim(),
          evidenceReference: evidenceReference.trim() || null,
        }
      : {
          targetMemberId: targetMemberId.trim(),
          attendanceStatus,
          sourceKind,
          reason: reason.trim() || null,
          evidenceReference: evidenceReference.trim() || null,
        };

    const res = await fetch(`/api/attendance/sessions/${report.sessionReference}/marks`, {
      method: isCorrect ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await res.json()) as { message?: string };
    if (!res.ok) {
      setError(payload.message ?? "Could not record attendance update.");
      return;
    }
    setFeedback(isCorrect ? "Attendance correction recorded." : "Manual attendance recorded.");
    setTargetMemberId("");
    setReason("");
    await refreshReport();
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.15em] text-amber-800">
            CYON Connect · Session Report
          </p>
          <h1 className="mt-1 text-2xl font-bold text-emerald-950">{report.meetingTitle}</h1>
          <p className="mt-1 text-xs text-slate-600">
            Session {report.sessionReference} · Status: {report.sessionStatus} · Window closes:{" "}
            {report.windowClosesAt}
          </p>
        </div>
        <Link
          href="/attendance/manage"
          className="inline-flex min-h-11 items-center rounded-xl border border-emerald-900/20 px-4 py-2 text-sm font-semibold text-emerald-950"
        >
          Back to Sessions
        </Link>
      </div>

      {feedback && (
        <div
          role="status"
          className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900"
        >
          {feedback}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900"
        >
          {error}
        </div>
      )}

      {(capabilities.canManualMark || capabilities.canCorrectRecord) && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-emerald-950">
            Manual Marking, Paper Reconciliation & Audited Corrections
          </h2>
          <form onSubmit={handleSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">Operation</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as "mark" | "correct")}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                {capabilities.canManualMark && (
                  <option value="mark">Initial Manual / Reconciliation Mark</option>
                )}
                {capabilities.canCorrectRecord && (
                  <option value="correct">Audited Correction</option>
                )}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Member ID (UUID)</label>
              <input
                type="text"
                required
                value={targetMemberId}
                onChange={(e) => setTargetMemberId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Attendance Status</label>
              <select
                value={attendanceStatus}
                onChange={(e) => setAttendanceStatus(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="present">Present</option>
                <option value="late">Late</option>
                <option value="excused">Excused</option>
                {mode === "correct" && <option value="absent">Absent</option>}
              </select>
            </div>
            {mode === "mark" && (
              <div>
                <label className="block text-sm font-medium text-slate-700">Source</label>
                <select
                  value={sourceKind}
                  onChange={(e) => setSourceKind(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="manual_executive">Manual Executive Mark</option>
                  <option value="paper_reconciliation">Paper Register Reconciliation</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-slate-700">Reason</label>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                placeholder="Required for manual marks, reconciliation, and corrections"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Evidence Reference</label>
              <input
                type="text"
                value={evidenceReference}
                onChange={(e) => setEvidenceReference(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                placeholder="Required for Paper Reconciliation"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="inline-flex min-h-11 items-center rounded-xl bg-emerald-950 px-5 py-2.5 text-sm font-semibold text-white"
              >
                {mode === "correct" ? "Record Correction" : "Record Attendance"}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-emerald-950">Session Roster Report</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-4">Member ID</th>
                <th className="py-2 pr-4">Membership</th>
                <th className="py-2 pr-4">Effective Status</th>
                <th className="py-2 pr-4">Source</th>
                <th className="py-2 pr-4">Reason / Evidence</th>
              </tr>
            </thead>
            <tbody>
              {report.entries.map((entry) => (
                <tr key={entry.memberId} className="border-b border-slate-100">
                  <td className="py-2 pr-4 font-mono text-xs">{entry.memberId}</td>
                  <td className="py-2 pr-4">{entry.membershipStatus}</td>
                  <td className="py-2 pr-4 font-semibold">
                    {entry.effectiveStatus}
                    {entry.isDerivedAbsent ? " (derived)" : ""}
                  </td>
                  <td className="py-2 pr-4">{entry.sourceKind ?? "—"}</td>
                  <td className="py-2 pr-4">
                    {[entry.reason, entry.evidenceReference].filter(Boolean).join(" · ") || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-emerald-950">Record Audit History</h2>
        {history.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">No record changes logged yet.</p>
        ) : (
          <div className="mt-3 space-y-2 text-xs text-slate-700">
            {history.map((h) => (
              <div key={h.historyId} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                <span className="font-mono">{h.memberId}</span>:{" "}
                <strong>{h.previousStatus ?? "none"}</strong> → <strong>{h.resultingStatus}</strong>{" "}
                ({h.sourceKind}) · Actor {h.actorAuthUserId} · {h.occurredAt}
                {h.reason ? ` · "${h.reason}"` : ""}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
