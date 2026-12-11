"use client";

import React, { useMemo, useState } from "react";
import type {
  AuthorizationAuditEntry,
  ContingencyStatus,
  GovernanceTarget,
  SafeguardingEntry,
  ConsentEvidenceEntry,
} from "../application/governance-contracts";
import type { TechnicalDirectorPermissionCode } from "@/shared/technical-director-permissions";

interface Props {
  readonly permissionCodes: readonly TechnicalDirectorPermissionCode[];
  readonly initialTargets: readonly GovernanceTarget[];
  readonly initialAudit: readonly AuthorizationAuditEntry[];
  readonly initialContingency: readonly ContingencyStatus[];
}

const POSITIONS = [
  "parish_priest",
  "president",
  "secretary",
  "pro",
  "financial_secretary",
  "provost",
  "welfare",
  "socials",
  "faith_formator",
  "treasurer",
  "youth_chaplain",
  "other_executive",
] as const;

export function TechnicalDirectorGovernance({
  permissionCodes,
  initialTargets,
  initialAudit,
  initialContingency,
}: Props) {
  const [targets, setTargets] = useState(initialTargets);
  const [audit, setAudit] = useState(initialAudit);
  const [contingency] = useState(initialContingency);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [positionCode, setPositionCode] = useState<(typeof POSITIONS)[number]>("secretary");
  const [permissionCode, setPermissionCode] = useState<TechnicalDirectorPermissionCode>(
    "membership_application.guidance_consent.evidence.read",
  );
  const [reference, setReference] = useState("");
  const [applicationId, setApplicationId] = useState("");
  const [protectedEntries, setProtectedEntries] = useState<
    readonly (ConsentEvidenceEntry | SafeguardingEntry)[]
  >([]);
  const [protectedKind, setProtectedKind] = useState<"consent" | "safeguarding">("consent");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selected = useMemo(
    () => targets.find((target) => target.accountId === selectedAccountId) ?? null,
    [selectedAccountId, targets],
  );

  const canAssign = permissionCodes.includes("executive.role.assign");
  const canRevokeRole = permissionCodes.includes("executive.role.revoke");
  const canGrant = permissionCodes.includes("executive.permission.grant");
  const canRevokePermission = permissionCodes.includes("executive.permission.revoke");
  const canReadConsent = permissionCodes.includes(
    "membership_application.guidance_consent.evidence.read",
  );
  const canReadSafeguarding = permissionCodes.includes("membership_application.safeguarding.read");
  const canReadAudit = permissionCodes.includes("membership_review_security_audit.read");
  const canManageContingency = permissionCodes.includes("executive.contingency.activate");

  async function refreshTargets() {
    const response = await fetch("/api/technical-director/governance/targets");
    if (response.ok) setTargets((await response.json()) as GovernanceTarget[]);
  }

  async function mutate(path: string, method: "POST" | "DELETE", body: unknown) {
    setFeedback(null);
    setError(null);
    const response = await fetch(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as { message?: string };
    if (!response.ok) {
      setError(payload.message ?? "The workflow could not be completed.");
      return false;
    }
    setFeedback("Operation completed and recorded.");
    await refreshTargets();
    return true;
  }

  async function handleAssignRole(event: React.FormEvent) {
    event.preventDefault();
    await mutate("/api/technical-director/governance/roles", "POST", {
      accountId: selectedAccountId,
      positionCode,
      appointmentReference: reference,
    });
  }

  async function handleRevokeRole() {
    if (!selected?.appointmentId) return;
    await mutate("/api/technical-director/governance/roles", "DELETE", {
      appointmentId: selected.appointmentId,
      reasonReference: reference,
    });
  }

  async function handleGrantPermission(event: React.FormEvent) {
    event.preventDefault();
    await mutate("/api/technical-director/governance/permissions", "POST", {
      accountId: selectedAccountId,
      permissionCode,
      grantReference: reference,
    });
  }

  async function handleRevokePermission(grantId: string) {
    await mutate("/api/technical-director/governance/permissions", "DELETE", {
      grantId,
      reasonReference: reference,
    });
  }

  async function handleProtectedRead(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    const response = await fetch(
      `/api/technical-director/governance/protected?kind=${protectedKind}&applicationId=${applicationId}`,
    );
    const payload = (await response.json()) as
      readonly (ConsentEvidenceEntry | SafeguardingEntry)[] | { message?: string };
    if (!response.ok || !Array.isArray(payload)) {
      setError(
        !Array.isArray(payload) && "message" in payload && payload.message
          ? payload.message
          : "Protected information could not be read.",
      );
      return;
    }
    setProtectedEntries(payload);
    setFeedback("Protected information loaded and access recorded.");
  }

  async function refreshAudit() {
    const response = await fetch("/api/technical-director/governance/audit?limit=50");
    if (response.ok) setAudit((await response.json()) as AuthorizationAuditEntry[]);
  }

  async function loadOlderAudit() {
    const before = audit[audit.length - 1]?.occurredAt;
    if (!before) return;
    const response = await fetch(
      `/api/technical-director/governance/audit?limit=50&before=${encodeURIComponent(before)}`,
    );
    if (response.ok) {
      const older = (await response.json()) as AuthorizationAuditEntry[];
      setAudit((current) => [...current, ...older]);
    }
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <p
          role="status"
          className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          {feedback}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900"
        >
          {error}
        </p>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-emerald-950">Executive governance</h2>
        <p className="mt-1 text-sm text-slate-600">
          Select an eligible account, review its live appointment and grants, then confirm a
          parish-scoped change.
        </p>
        <label className="mt-5 block text-sm font-medium text-slate-700">
          Eligible account
          <select
            value={selectedAccountId}
            onChange={(event) => setSelectedAccountId(event.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
          >
            <option value="">Select an account</option>
            {targets.map((target) => (
              <option key={target.accountId} value={target.accountId}>
                {target.email} · {target.positionCode ?? "No active role"}
              </option>
            ))}
          </select>
        </label>
        {selected && (
          <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm">
            <p>
              <strong>Account:</strong> {selected.accountType}
            </p>
            <p>
              <strong>Role:</strong> {selected.positionCode ?? "None"}
            </p>
            <p>
              <strong>Live permissions:</strong> {selected.permissionCodes.join(", ") || "None"}
            </p>
          </div>
        )}
        <label className="mt-4 block text-sm font-medium text-slate-700">
          Approval / evidence reference
          <input
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
            placeholder="Approved appointment or change reference"
          />
        </label>

        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          {canAssign && (
            <form onSubmit={handleAssignRole} className="rounded-xl border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">Assign role</h3>
              <select
                value={positionCode}
                onChange={(event) => setPositionCode(event.target.value as typeof positionCode)}
                className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2"
              >
                {POSITIONS.map((position) => (
                  <option key={position} value={position}>
                    {position}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!selectedAccountId || !reference.trim()}
                className="mt-3 rounded-xl bg-emerald-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Confirm role assignment
              </button>
            </form>
          )}
          {canRevokeRole && (
            <div className="rounded-xl border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">Revoke role</h3>
              <p className="mt-2 text-xs text-slate-600">Revocation is final and audit-recorded.</p>
              <button
                type="button"
                disabled={!selected?.appointmentId || !reference.trim()}
                onClick={handleRevokeRole}
                className="mt-3 rounded-xl border border-rose-300 px-4 py-2 text-sm font-semibold text-rose-800 disabled:opacity-50"
              >
                Confirm role revocation
              </button>
            </div>
          )}
          {canGrant && (
            <form
              onSubmit={handleGrantPermission}
              className="rounded-xl border border-slate-200 p-4"
            >
              <h3 className="font-semibold text-slate-900">Grant permission</h3>
              <select
                value={permissionCode}
                onChange={(event) =>
                  setPermissionCode(event.target.value as TechnicalDirectorPermissionCode)
                }
                className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2"
              >
                {permissionCodes.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!selected?.appointmentId || !reference.trim()}
                className="mt-3 rounded-xl bg-emerald-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Confirm permission grant
              </button>
            </form>
          )}
          {canRevokePermission && selected && (
            <div className="rounded-xl border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">Revoke permission</h3>
              {selected.permissionGrants.length === 0 ? (
                <p className="mt-2 text-xs text-slate-600">No live grants.</p>
              ) : (
                selected.permissionGrants.map((grant) => (
                  <button
                    key={grant.grantId}
                    type="button"
                    disabled={!reference.trim()}
                    onClick={() => handleRevokePermission(grant.grantId)}
                    className="mt-2 block w-full rounded-lg border border-rose-300 px-3 py-2 text-left text-xs font-semibold text-rose-800 disabled:opacity-50"
                  >
                    Revoke {grant.permissionCode}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </section>

      {(canReadConsent || canReadSafeguarding) && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-emerald-950">Protected information</h2>
          <form onSubmit={handleProtectedRead} className="mt-4 flex flex-wrap gap-3">
            <select
              value={protectedKind}
              onChange={(event) => setProtectedKind(event.target.value as typeof protectedKind)}
              className="rounded-xl border border-slate-300 px-3 py-2"
            >
              {canReadConsent && <option value="consent">Guidance consent evidence</option>}
              {canReadSafeguarding && <option value="safeguarding">Safeguarding metadata</option>}
            </select>
            <input
              value={applicationId}
              onChange={(event) => setApplicationId(event.target.value)}
              placeholder="Application UUID"
              className="min-w-72 flex-1 rounded-xl border border-slate-300 px-3 py-2"
            />
            <button
              type="submit"
              className="rounded-xl bg-emerald-950 px-4 py-2 text-sm font-semibold text-white"
            >
              Read authorized records
            </button>
          </form>
          <div className="mt-4 space-y-2">
            {protectedEntries.map((entry) => (
              <div
                key={"recordId" in entry ? entry.recordId : entry.recordedAt}
                className="rounded-xl bg-slate-50 p-3 text-xs"
              >
                {"evidenceReference" in entry
                  ? entry.evidenceReference
                  : `${entry.category}: ${entry.summary}`}
              </div>
            ))}
          </div>
          {audit.length > 0 && (
            <button
              type="button"
              onClick={loadOlderAudit}
              className="mt-4 text-sm font-semibold text-emerald-900"
            >
              Load older events
            </button>
          )}
        </section>
      )}

      {canReadAudit && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-emerald-950">Security audit</h2>
            <button
              type="button"
              onClick={refreshAudit}
              className="text-sm font-semibold text-emerald-900"
            >
              Refresh
            </button>
          </div>
          <div className="mt-4 space-y-2">
            {audit.map((entry) => (
              <div key={entry.auditId} className="rounded-xl bg-slate-50 p-3 text-xs">
                <strong>{entry.actionCode}</strong> · {entry.occurredAt}
              </div>
            ))}
          </div>
        </section>
      )}

      {canManageContingency && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-6">
          <h2 className="text-lg font-semibold text-amber-950">Contingency authority</h2>
          <p className="mt-2 text-sm text-amber-900">
            Activation remains server-controlled and is unavailable from this browser endpoint. Use
            the server-only contingency CLI with a current Technical Director session; no
            service-role credentials or browser activation path are used.
          </p>
          {contingency.map((item) => (
            <div key={item.delegationId} className="mt-3 rounded-xl bg-white p-3 text-xs">
              Active interval: {item.startsAt} to {item.expiresAt}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
