"use client";

import React, { useState } from "react";
import Link from "next/link";
import type {
  AttendanceActorCapabilities,
  MemberAvailableAttendanceSession,
  MemberAttendanceHistoryItem,
} from "@/modules/attendance/application/ports";
import { AttendanceQrScanner } from "@/modules/attendance/presentation/attendance-qr-scanner";

interface Props {
  readonly capabilities: AttendanceActorCapabilities;
  readonly initialHistory: readonly MemberAttendanceHistoryItem[];
  readonly initialAvailableSessions?: readonly MemberAvailableAttendanceSession[] | null;
  readonly initialSessionRef?: string;
  readonly initialToken?: string;
}

const STATUS_BADGES: Record<string, string> = {
  present: "bg-emerald-100 text-emerald-900 border-emerald-300",
  late: "bg-amber-100 text-amber-900 border-amber-300",
  excused: "bg-sky-100 text-sky-900 border-sky-300",
  absent: "bg-rose-100 text-rose-900 border-rose-300",
  pending: "bg-slate-100 text-slate-700 border-slate-300",
};

export function MemberAttendancePortal({
  capabilities,
  initialHistory,
  initialAvailableSessions = [],
  initialSessionRef = "",
  initialToken = "",
}: Props) {
  const [sessionRef, setSessionRef] = useState(initialSessionRef);
  const [token, setToken] = useState(initialToken);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; message: string } | null>(null);
  const [history, setHistory] = useState<readonly MemberAttendanceHistoryItem[]>(initialHistory);

  const hasExecutiveAccess =
    capabilities.canCreateSession ||
    capabilities.canReadSession ||
    capabilities.canManageQr ||
    capabilities.canManualMark ||
    capabilities.canCorrectRecord ||
    capabilities.canReadReport;

  async function submitQrCheckIn(submittedSessionReference: string, submittedToken: string) {
    setSubmitting(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/attendance/qr-check-in", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionReference: submittedSessionReference.trim(),
          token: submittedToken.trim(),
        }),
      });
      const payload = (await response.json()) as {
        code?: string;
        message?: string;
        attendanceStatus?: string;
        recordedAt?: string;
      };
      if (!response.ok) {
        setFeedback({
          kind: "err",
          message: payload.message ?? "Could not record attendance.",
        });
        return;
      }
      setFeedback({
        kind: "ok",
        message: `Attendance recorded (${payload.attendanceStatus ?? "recorded"}).`,
      });
      setToken("");
      const histRes = await fetch("/api/attendance/my-history?limit=50");
      if (histRes.ok) {
        const updated = (await histRes.json()) as MemberAttendanceHistoryItem[];
        setHistory(updated);
      }
    } catch {
      setFeedback({ kind: "err", message: "Attendance service is unavailable." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQrSubmit(event: React.FormEvent) {
    event.preventDefault();
    const session = initialAvailableSessions?.find(
      (item) => item.sessionReference === sessionRef.trim(),
    );
    if (session?.locationVerificationRequired) {
      setFeedback({
        kind: "err",
        message:
          "QR check-in is disabled for this session because trusted location attestation is unavailable. Ask an authorised attendance executive to record your attendance manually.",
      });
      return;
    }
    await submitQrCheckIn(sessionRef, token);
  }

  function handleScannedQr(payload: { readonly sessionReference: string; readonly token: string }) {
    setSessionRef(payload.sessionReference);
    setToken(payload.token);
    const session = initialAvailableSessions?.find(
      (item) => item.sessionReference === payload.sessionReference,
    );
    if (session?.locationVerificationRequired) {
      setFeedback({
        kind: "err",
        message:
          "QR check-in is disabled for this session because trusted location attestation is unavailable. Ask an authorised attendance executive to record your attendance manually.",
      });
      return;
    }
    void submitQrCheckIn(payload.sessionReference, payload.token);
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.15em] text-amber-800">
            CYON Connect · Attendance
          </p>
          <h1 className="mt-1 text-2xl font-bold text-emerald-950">Member Attendance</h1>
        </div>
        {hasExecutiveAccess && (
          <Link
            href="/attendance/manage"
            className="inline-flex min-h-11 items-center rounded-xl bg-emerald-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            Executive Attendance Workspace
          </Link>
        )}
      </div>

      {capabilities.canMemberAttend ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-emerald-950">QR Session Check-In</h2>
          <p className="mt-1 text-sm text-slate-600">
            Scan the session QR code or use the manual fallback below. Status (Present vs. Late) and
            validity are verified strictly by the server.
          </p>
          <p className="mt-2 text-sm text-slate-600">
            QR check-in is disabled for sessions that require location verification because trusted
            location attestation is unavailable. An authorised attendance executive must record
            attendance manually for those sessions.
          </p>
          {initialAvailableSessions === null ? (
            <p className="mt-4 text-sm text-amber-900" role="status">
              Could not load open parish sessions. You can still scan a session QR code or enter
              details manually.
            </p>
          ) : initialAvailableSessions.length === 0 ? (
            <p className="mt-4 text-sm text-slate-600">
              There are no open parish sessions right now.
            </p>
          ) : (
            <div className="mt-4 rounded-xl border border-slate-200 p-4">
              <h3 className="font-semibold text-emerald-950">Open parish sessions</h3>
              <ul className="mt-2 space-y-3">
                {initialAvailableSessions.map((session) => (
                  <li
                    key={session.sessionReference}
                    className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3"
                  >
                    <div>
                      <p className="font-medium text-slate-900">{session.meetingTitle}</p>
                      <p className="text-sm text-slate-600">
                        {session.meetingCategory.replaceAll("_", " ")} ·{" "}
                        {new Date(session.scheduledStartsAt)
                          .toISOString()
                          .slice(0, 16)
                          .replace("T", " ")}{" "}
                        UTC
                      </p>
                      <p className="text-sm text-emerald-900">
                        {session.checkInAvailable
                          ? "Check-in window is open"
                          : `Check-in opens ${new Date(session.windowOpensAt).toISOString().slice(0, 16).replace("T", " ")} UTC`}
                      </p>
                      <p className="text-sm text-slate-600">
                        {session.locationVerificationRequired
                          ? "QR check-in disabled; executive manual attendance required"
                          : "Location verification not required"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSessionRef(session.sessionReference)}
                      className="min-h-10 rounded-lg border border-emerald-800 px-4 py-2 text-sm font-semibold text-emerald-950"
                    >
                      Use session
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <AttendanceQrScanner onScan={handleScannedQr} disabled={submitting} />
          <h3 className="mt-5 font-semibold text-emerald-950">Manual check-in fallback</h3>
          <p className="mt-1 text-sm text-slate-600">
            If you cannot scan, enter the session reference and token printed or displayed with the
            session QR code.
          </p>
          <form onSubmit={handleQrSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="att-session-ref" className="block text-sm font-medium text-slate-700">
                Session Reference (UUID)
              </label>
              <input
                id="att-session-ref"
                type="text"
                required
                value={sessionRef}
                onChange={(e) => setSessionRef(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              />
            </div>
            <div>
              <label htmlFor="att-qr-token" className="block text-sm font-medium text-slate-700">
                Session QR Token
              </label>
              <input
                id="att-qr-token"
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                placeholder="Paste session token"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-11 items-center rounded-xl bg-emerald-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {submitting ? "Verifying..." : "Submit Check-In"}
              </button>
            </div>
          </form>
          {feedback && (
            <div
              role="alert"
              className={`mt-4 rounded-xl border p-3 text-sm ${
                feedback.kind === "ok"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                  : "border-rose-300 bg-rose-50 text-rose-900"
              }`}
            >
              {feedback.message}
            </div>
          )}
        </section>
      ) : (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
          Self-service QR attendance check-in is available only to active parish CYON members.
        </section>
      )}

      {capabilities.canMemberAttend && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-emerald-950">My Attendance History</h2>
          {history.length === 0 ? (
            <p className="mt-3 text-sm text-slate-600">
              No parish attendance sessions recorded yet.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2 pr-4">Meeting</th>
                    <th className="py-2 pr-4">Category</th>
                    <th className="py-2 pr-4">Session</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Source / Note</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((item) => (
                    <tr key={item.sessionReference} className="border-b border-slate-100">
                      <td className="py-3 pr-4 font-medium text-slate-900">{item.meetingTitle}</td>
                      <td className="py-3 pr-4 text-slate-600">
                        {item.meetingCategory.replaceAll("_", " ")}
                      </td>
                      <td className="py-3 pr-4 text-slate-600">{item.sessionStatus}</td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                            STATUS_BADGES[item.effectiveStatus] ?? STATUS_BADGES.pending
                          }`}
                        >
                          {item.effectiveStatus}
                          {item.isDerivedAbsent ? " (derived)" : ""}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-slate-600">
                        {item.sourceKind
                          ? item.sourceKind.replaceAll("_", " ")
                          : "Awaiting window close"}
                        {item.reason ? ` — ${item.reason}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
