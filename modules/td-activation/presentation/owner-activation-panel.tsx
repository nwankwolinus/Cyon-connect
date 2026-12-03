"use client";

import { useState } from "react";
import type { TdActivationDisclosure } from "../application/owner-activation";

export function OwnerActivationPanel({
  ownerEmail,
  ownerUid,
  disclosure,
}: {
  readonly ownerEmail: string;
  readonly ownerUid: string;
  readonly disclosure: TdActivationDisclosure;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<{
    accountId: string;
    appointmentId: string;
    permissionCodes: readonly string[];
  } | null>(null);

  async function activate() {
    if (!confirmed || busy || result) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/technical-director/activation", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ confirmed: true, operationId: crypto.randomUUID() }),
      });
      const payload = (await response.json()) as Record<string, unknown>;
      if (!response.ok || payload.verified !== true) {
        setMessage("Activation could not be verified. No success has been recorded here.");
        return;
      }
      if (
        typeof payload.accountId !== "string" ||
        typeof payload.appointmentId !== "string" ||
        !Array.isArray(payload.permissionCodes)
      ) {
        setMessage("Activation could not be verified. Please retry or contact the project owner.");
        return;
      }
      setResult({
        accountId: payload.accountId,
        appointmentId: payload.appointmentId,
        permissionCodes: payload.permissionCodes.filter(
          (permission): permission is string => typeof permission === "string",
        ),
      });
      setMessage("Technical Director activation verified.");
    } catch {
      setMessage("Activation is unavailable. No success has been recorded here.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-7" aria-labelledby="td-activation-heading">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-800">
          Owner-authorised appointment
        </p>
        <h1 id="td-activation-heading" className="mt-2 text-3xl font-bold text-emerald-950">
          Activate Technical Director
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
          Confirm the one-time appointment for the existing identity below. The account remains a
          non-member and is scoped to the approved parish.
        </p>
      </header>

      <dl className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-6 sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Signed-in designated owner
          </dt>
          <dd className="mt-1 font-medium text-slate-900">{ownerEmail}</dd>
          <dd className="break-all text-xs text-slate-600">Auth UID: {ownerUid}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Existing Auth identity
          </dt>
          <dd className="mt-1 font-medium text-slate-900">{disclosure.targetEmail}</dd>
          <dd className="break-all text-xs text-slate-600">Auth UID: {disclosure.targetAuthUid}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Application account
          </dt>
          <dd className="mt-1 font-medium text-slate-900">
            Non-member executive · no member record
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Appointment scope
          </dt>
          <dd className="mt-1 font-medium text-slate-900">{disclosure.parishName}</dd>
        </div>
      </dl>

      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="font-semibold text-slate-900">Technical Director permission ceiling</h2>
        <ul className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
          {disclosure.permissionCeiling.map((permission) => (
            <li key={permission} className="break-all">
              {permission}
            </li>
          ))}
        </ul>
      </div>

      <p className="text-sm text-slate-600">
        Account eligibility, project identity, current appointment state and Vault readiness are
        checked by the server when you confirm.
      </p>

      {!result ? (
        <div className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50 p-6">
          <label className="flex items-start gap-3 text-sm leading-6 text-slate-800">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.currentTarget.checked)}
              disabled={busy}
              className="mt-1 size-4 accent-emerald-800"
            />
            <span>
              I confirm the appointment of this existing account as Technical Director for the
              parish shown, with only the eight permissions listed above.
            </span>
          </label>
          <button
            type="button"
            disabled={!confirmed || busy}
            onClick={() => void activate()}
            className="rounded-lg bg-emerald-900 px-5 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Verifying activation…" : "Confirm and activate"}
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6" role="status">
          <h2 className="font-semibold text-emerald-950">{message}</h2>
          <p className="mt-3 text-sm text-emerald-900">
            Account: {disclosure.accountType} · active · member link: none
          </p>
          <p className="mt-1 text-sm text-emerald-900">
            Appointment: Technical Director · parish-scoped
          </p>
          <p className="mt-1 break-all text-xs text-emerald-900">
            Appointment reference: {result.appointmentId}
          </p>
        </div>
      )}
      {message && !result ? (
        <p role="alert" className="text-sm text-red-800">
          {message}
        </p>
      ) : null}
    </section>
  );
}
