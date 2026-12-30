"use client";

import React, { useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import type {
  AttendanceActorCapabilities,
  AttendanceSessionSummary,
  IssuedQrToken,
} from "@/modules/attendance/application/ports";

interface Props {
  readonly capabilities: AttendanceActorCapabilities;
  readonly initialSessions: readonly AttendanceSessionSummary[];
}

export function ExecutiveAttendanceWorkspace({ capabilities, initialSessions }: Props) {
  const [sessions, setSessions] = useState<readonly AttendanceSessionSummary[]>(initialSessions);
  const [activeQr, setActiveQr] = useState<IssuedQrToken | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [meetingTitle, setMeetingTitle] = useState("");
  const [meetingCategory, setMeetingCategory] = useState("monthly_general_meeting");
  const [meetingReference, setMeetingReference] = useState("");
  const [scheduledStartsAt, setScheduledStartsAt] = useState("");
  const [scheduledEndsAt, setScheduledEndsAt] = useState("");
  const [windowOpensAt, setWindowOpensAt] = useState("");
  const [lateAfterAt, setLateAfterAt] = useState("");
  const [windowClosesAt, setWindowClosesAt] = useState("");
  const [paperFallbackEnabled, setPaperFallbackEnabled] = useState(false);
  const [locationVerificationRequired, setLocationVerificationRequired] = useState(true);
  const qrScanUrl = activeQr
    ? `${window.location.origin}/attendance/scan#session=${activeQr.sessionReference}&token=${activeQr.rawToken}`
    : null;

  async function refreshSessions() {
    const res = await fetch("/api/attendance/sessions?limit=50");
    if (res.ok) {
      setSessions((await res.json()) as AttendanceSessionSummary[]);
    }
  }

  async function handleCreateSession(event: React.FormEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    try {
      const toIso = (val: string, label: string) => {
        const date = new Date(val);
        if (!val || Number.isNaN(date.getTime())) {
          throw new Error(`${label} must be a valid date and time.`);
        }
        return date.toISOString();
      };
      const res = await fetch("/api/attendance/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          meetingTitle,
          meetingCategory,
          meetingReference: meetingReference.trim() || null,
          scheduledStartsAt: toIso(scheduledStartsAt, "Scheduled Starts"),
          scheduledEndsAt: toIso(scheduledEndsAt, "Scheduled Ends"),
          windowOpensAt: toIso(windowOpensAt, "Window Opens"),
          lateAfterAt: toIso(lateAfterAt, "Late After"),
          windowClosesAt: toIso(windowClosesAt, "Window Closes"),
          paperFallbackEnabled,
          locationVerificationRequired,
        }),
      });
      const payload = (await res.json()) as {
        message?: string;
        errors?: readonly { field: string; message: string }[];
        sessionReference?: string;
      };
      if (!res.ok) {
        const validationMessages = payload.errors?.map(
          (validationError) => validationError.message,
        );
        setError(
          validationMessages?.length
            ? validationMessages.join(" ")
            : (payload.message ?? "Could not create attendance session."),
        );
        return;
      }
      setMessage(`Session created (${payload.sessionReference ?? "created"}).`);
      setMeetingTitle("");
      setMeetingReference("");
      await refreshSessions();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Failed to create attendance session.");
    }
  }

  async function handleTransition(
    sessionReference: string,
    targetStatus: "open" | "closed" | "cancelled",
  ) {
    setMessage(null);
    setError(null);
    const reason =
      targetStatus === "cancelled" ? "Cancelled by authorised executive via workspace" : null;
    const res = await fetch(`/api/attendance/sessions/${sessionReference}/status`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetStatus, reason }),
    });
    const payload = (await res.json()) as { message?: string };
    if (!res.ok) {
      setError(payload.message ?? `Could not transition session to ${targetStatus}.`);
      return;
    }
    setMessage(`Session updated to ${targetStatus}.`);
    if (targetStatus !== "open" && activeQr?.sessionReference === sessionReference) {
      setActiveQr(null);
    }
    await refreshSessions();
  }

  async function handleIssueQr(sessionReference: string) {
    setMessage(null);
    setError(null);
    const res = await fetch(`/api/attendance/sessions/${sessionReference}/qr`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ttlSeconds: 900 }),
    });
    const payload = (await res.json()) as IssuedQrToken & { message?: string };
    if (!res.ok) {
      setError(payload.message ?? "Could not issue session QR token.");
      return;
    }
    setActiveQr(payload);
    setMessage(
      `Issued QR token sequence #${payload.tokenSequence} (prior session tokens rotated).`,
    );
  }

  async function handleRevokeQr(sessionReference: string) {
    setMessage(null);
    setError(null);
    const res = await fetch(`/api/attendance/sessions/${sessionReference}/qr`, {
      method: "DELETE",
    });
    const payload = (await res.json()) as { message?: string };
    if (!res.ok) {
      setError(payload.message ?? "Could not revoke session QR tokens.");
      return;
    }
    if (activeQr?.sessionReference === sessionReference) setActiveQr(null);
    setMessage("Active session QR tokens revoked.");
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.15em] text-amber-800">
            CYON Connect · Executive Workspace
          </p>
          <h1 className="mt-1 text-2xl font-bold text-emerald-950">Parish Attendance Management</h1>
        </div>
        <Link
          href="/attendance"
          className="inline-flex min-h-11 items-center rounded-xl border border-emerald-900/20 px-5 py-2.5 text-sm font-semibold text-emerald-950 hover:bg-emerald-50"
        >
          Member Attendance Portal
        </Link>
      </div>

      {message && (
        <div
          role="status"
          className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900"
        >
          {message}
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

      {activeQr && (
        <section className="rounded-2xl border border-emerald-300 bg-emerald-50/70 p-6">
          <h2 className="text-lg font-semibold text-emerald-950">
            Live Session QR Token (#{activeQr.tokenSequence})
          </h2>
          <p className="mt-1 text-xs text-slate-700">
            Session: {activeQr.sessionReference} · Expires: {activeQr.expiresAt}
          </p>
          <div className="mt-4 inline-block rounded-xl border border-emerald-200 bg-white p-4">
            {qrScanUrl && (
              <QRCodeSVG
                value={qrScanUrl}
                size={220}
                level="M"
                includeMargin
                aria-label="Session-specific attendance QR code"
              />
            )}
          </div>
        </section>
      )}

      {capabilities.canCreateSession && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-emerald-950">Create Attendance Session</h2>
          <form onSubmit={handleCreateSession} className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">Meeting Title</label>
              <input
                type="text"
                required
                value={meetingTitle}
                onChange={(e) => setMeetingTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                placeholder="e.g. December Monthly General Meeting"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Meeting Category</label>
              <select
                value={meetingCategory}
                onChange={(e) => setMeetingCategory(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="monthly_general_meeting">Monthly General Meeting</option>
                <option value="executive_meeting">Executive Meeting</option>
                <option value="faith_formation">Faith Formation</option>
                <option value="special_meeting">Special Meeting</option>
                <option value="other_meeting">Other Meeting</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Meeting Reference (Optional)
              </label>
              <input
                type="text"
                value={meetingReference}
                onChange={(e) => setMeetingReference(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                placeholder="MGM-2026-12"
              />
            </div>
            <div className="flex items-center gap-2 pt-6">
              <input
                id="paper-fallback"
                type="checkbox"
                checked={paperFallbackEnabled}
                onChange={(e) => setPaperFallbackEnabled(e.target.checked)}
              />
              <label htmlFor="paper-fallback" className="text-sm text-slate-700">
                Enable paper/manual fallback register
              </label>
            </div>
            <fieldset className="sm:col-span-2 rounded-xl border border-emerald-200 p-4">
              <legend className="px-2 font-semibold text-emerald-950">Location Verification</legend>
              <div className="flex items-start gap-3">
                <input
                  id="location-verification-required"
                  type="checkbox"
                  checked={locationVerificationRequired}
                  onChange={(event) => setLocationVerificationRequired(event.target.checked)}
                />
                <div>
                  <label
                    htmlFor="location-verification-required"
                    className="text-sm font-medium text-slate-800"
                  >
                    Disable QR check-in for this session
                  </label>
                  <p className="mt-1 text-sm text-slate-600">
                    Enabled by default. Trusted location attestation is unavailable, so members
                    cannot check in by QR and an authorised executive must record attendance
                    manually.
                  </p>
                </div>
              </div>
            </fieldset>
            <div>
              <label className="block text-sm font-medium text-slate-700">Scheduled Starts</label>
              <input
                type="datetime-local"
                required
                value={scheduledStartsAt}
                onChange={(e) => setScheduledStartsAt(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Scheduled Ends</label>
              <input
                type="datetime-local"
                required
                value={scheduledEndsAt}
                onChange={(e) => setScheduledEndsAt(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Window Opens</label>
              <input
                type="datetime-local"
                required
                value={windowOpensAt}
                onChange={(e) => setWindowOpensAt(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Late After</label>
              <input
                type="datetime-local"
                required
                value={lateAfterAt}
                onChange={(e) => setLateAfterAt(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Window Closes</label>
              <input
                type="datetime-local"
                required
                value={windowClosesAt}
                onChange={(e) => setWindowClosesAt(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="inline-flex min-h-11 items-center rounded-xl bg-emerald-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Create Session (Draft)
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-emerald-950">Parish Attendance Sessions</h2>
        {sessions.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No attendance sessions created yet.</p>
        ) : (
          <div className="mt-4 space-y-4">
            {sessions.map((session) => (
              <div
                key={session.sessionReference}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 p-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-slate-900">{session.meetingTitle}</h3>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold uppercase text-slate-700">
                      {session.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Present: {session.presentCount} · Late: {session.lateCount} · Excused:{" "}
                    {session.excusedCount} · Derived Absent: {session.derivedAbsentCount}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {capabilities.canCreateSession && session.status === "draft" && (
                    <button
                      type="button"
                      onClick={() => handleTransition(session.sessionReference, "open")}
                      className="rounded-lg bg-emerald-950 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Open Window
                    </button>
                  )}
                  {capabilities.canManageQr && session.status === "open" && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleIssueQr(session.sessionReference)}
                        className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Issue QR
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRevokeQr(session.sessionReference)}
                        className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-800"
                      >
                        Revoke QR
                      </button>
                    </>
                  )}
                  {capabilities.canCreateSession && session.status === "open" && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleTransition(session.sessionReference, "closed")}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800"
                      >
                        Close Session
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTransition(session.sessionReference, "cancelled")}
                        className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-800"
                      >
                        Cancel Session
                      </button>
                    </>
                  )}
                  {capabilities.canReadReport && (
                    <Link
                      href={`/attendance/manage/${session.sessionReference}`}
                      className="rounded-lg border border-emerald-900/20 px-3 py-1.5 text-xs font-semibold text-emerald-950"
                    >
                      Report & Marking
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
