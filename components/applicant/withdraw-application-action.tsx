"use client";

import { useRef, useState } from "react";
import React from "react";

function withdrawalStorageKey(applicantId: string, reference: string): string {
  return `cyon:membership-application.withdraw:v1:${applicantId}:${reference}`;
}

export function WithdrawApplicationAction({
  reference,
  applicantId,
}: {
  readonly reference: string;
  readonly applicantId: string;
}) {
  const pendingOperation = useRef<{
    readonly scopeKey: string;
    readonly operationId: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  async function withdraw() {
    if (busy || !window.confirm("Withdrawing ends review of this application. Continue?")) return;
    const scopeKey = withdrawalStorageKey(applicantId, reference);
    let activeOperationId: string;
    if (pendingOperation.current?.scopeKey === scopeKey) {
      activeOperationId = pendingOperation.current.operationId;
    } else {
      try {
        const storedOperationId = sessionStorage.getItem(scopeKey);
        if (storedOperationId) {
          activeOperationId = storedOperationId;
        } else {
          activeOperationId = crypto.randomUUID();
          sessionStorage.setItem(scopeKey, activeOperationId);
        }
        pendingOperation.current = { scopeKey, operationId: activeOperationId };
      } catch {
        setMessage("Withdrawal recovery storage is unavailable. Please reload and try again.");
        return;
      }
    }
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(
        `/api/applicant/membership-applications/${encodeURIComponent(reference)}/withdraw`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ operationId: activeOperationId }),
          cache: "no-store",
        },
      );
      const result = (await response.json()) as { message?: string; status?: string };
      if (!response.ok || result.status !== "withdrawn") {
        setMessage(
          response.status === 409
            ? (result.message ??
                "The application state changed. Refresh to check its current status.")
            : (result.message ??
                "The result is uncertain. Retry to check the same withdrawal request."),
        );
        return;
      }
      sessionStorage.removeItem(scopeKey);
      if (pendingOperation.current?.scopeKey === scopeKey) {
        pendingOperation.current = null;
      }
      window.location.reload();
    } catch {
      setMessage("The result is uncertain. Retry to check the same withdrawal request.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-5">
      <p className="mb-2 text-sm text-slate-700">
        Withdrawing ends review of your current application.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void withdraw()}
        className="min-h-11 rounded-xl border border-rose-800 px-4 py-2.5 text-sm font-semibold text-rose-900 disabled:opacity-60"
      >
        {busy ? "Withdrawing…" : "Withdraw Application"}
      </button>
      {message ? (
        <p role="alert" className="mt-2 text-sm text-rose-900">
          {message}
        </p>
      ) : null}
    </div>
  );
}
