"use client";

import React, { useEffect, useState } from "react";
import type {
  AttendanceActorCapabilities,
  MemberAvailableAttendanceSession,
  MemberAttendanceHistoryItem,
} from "@/modules/attendance/application/ports";
import { MemberAttendancePortal } from "@/modules/attendance/presentation/member-attendance-portal";

const SCAN_PAYLOAD_STORAGE_KEY = "cyon.attendance.scan-payload";

interface Props {
  readonly authenticated: boolean;
  readonly capabilities: AttendanceActorCapabilities | null;
  readonly initialHistory: readonly MemberAttendanceHistoryItem[];
  readonly initialAvailableSessions: readonly MemberAvailableAttendanceSession[] | null;
}

interface ScanPayload {
  readonly sessionReference: string;
  readonly token: string;
}

function parseStoredPayload(): ScanPayload | null {
  try {
    const raw = window.sessionStorage.getItem(SCAN_PAYLOAD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ScanPayload>;
    if (typeof parsed.sessionReference !== "string" || typeof parsed.token !== "string") {
      return null;
    }
    return {
      sessionReference: parsed.sessionReference,
      token: parsed.token,
    };
  } catch {
    return null;
  }
}

export function AttendanceScanClient({
  authenticated,
  capabilities,
  initialHistory,
  initialAvailableSessions,
}: Props) {
  const [payload, setPayload] = useState<ScanPayload | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const sessionReference = params.get("session");
    const token = params.get("token");

    if (sessionReference && token) {
      window.sessionStorage.setItem(
        SCAN_PAYLOAD_STORAGE_KEY,
        JSON.stringify({ sessionReference, token }),
      );
      window.history.replaceState(null, "", window.location.pathname);
    }

    if (!authenticated) {
      window.location.assign("/applicant/sign-in?next=/attendance/scan");
      return;
    }

    const stored = parseStoredPayload();
    window.sessionStorage.removeItem(SCAN_PAYLOAD_STORAGE_KEY);
    setPayload(
      stored ??
        (sessionReference && token
          ? { sessionReference, token }
          : { sessionReference: "", token: "" }),
    );
  }, [authenticated]);

  if (!authenticated || !capabilities || payload === null) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Preparing secure attendance check-in…
      </div>
    );
  }

  return (
    <MemberAttendancePortal
      capabilities={capabilities}
      initialHistory={initialHistory}
      initialAvailableSessions={initialAvailableSessions}
      initialSessionRef={payload.sessionReference}
      initialToken={payload.token}
    />
  );
}
