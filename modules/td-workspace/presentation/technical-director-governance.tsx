"use client";

import React, { useMemo, useState } from "react";
import type {
  AuthorizationAuditEntry,
  ContingencyStatus,
  GovernanceTarget,
  SafeguardingEntry,
  ConsentEvidenceEntry,
} from "../application/governance-contracts";
import type {
  ExecutiveGrantablePermissionCode,
  TechnicalDirectorPermissionCode,
} from "@/shared/technical-director-permissions";
import {
  getTechnicalDirectorGovernanceWorkflow,
  type TechnicalDirectorGovernanceWorkflowSlug,
} from "./workflow-routes";

interface Props {
  readonly permissionCodes: readonly TechnicalDirectorPermissionCode[];
  readonly initialTargets: readonly GovernanceTarget[];
  readonly initialAudit: readonly AuthorizationAuditEntry[];
  readonly initialContingency: readonly ContingencyStatus[];
  readonly workflow?: TechnicalDirectorGovernanceWorkflowSlug;
  readonly initialLoadError?: string | null;
}

const ATTENDANCE_MANAGEMENT_PERMISSION: ExecutiveGrantablePermissionCode = "attendance.manage";

const POSITIONS = [
  "parish_priest",
  "president",
  "vice_president",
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
  workflow,
  initialLoadError = null,
}: Props) {
  const [targets, setTargets] = useState(initialTargets);
  const [audit, setAudit] = useState(initialAudit);
  const [contingency] = useState(initialContingency);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [positionCode, setPositionCode] = useState<(typeof POSITIONS)[number]>("secretary");
  const [permissionCode, setPermissionCode] = useState<ExecutiveGrantablePermissionCode>(
    permissionCodes[0] ?? ATTENDANCE_MANAGEMENT_PERMISSION,
  );
  const grantablePermissionCodes = Array.from(
    new Set([...permissionCodes, ATTENDANCE_MANAGEMENT_PERMISSION]),
  );
  const [reference, setReference] = useState("");
  const [applicationId, setApplicationId] = useState("");
  const [protectedEntries, setProtectedEntries] = useState<
    readonly (ConsentEvidenceEntry | SafeguardingEntry)[]
  >([]);
  const [protectedKind, setProtectedKind] = useState<"consent" | "safeguarding">(
    workflow === "safeguarding" ? "safeguarding" : "consent",
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(initialLoadError);
  const [protectedBusy, setProtectedBusy] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditBusy, setAuditBusy] = useState(false);
  const [auditActionCode, setAuditActionCode] = useState("");
  const [auditHasMore, setAuditHasMore] = useState(initialAudit.length === 50);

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
  const workflowSection = workflow
    ? getTechnicalDirectorGovernanceWorkflow(workflow)?.section
    : undefined;
  const showExecutive =
    !workflowSection ||
    ["assign-role", "revoke-role", "grant-permission", "revoke-permission"].includes(
      workflowSection,
    );
  const showProtected = !workflowSection
    ? canReadConsent || canReadSafeguarding
    : workflowSection === "consent-evidence"
      ? canReadConsent
      : workflowSection === "safeguarding" && canReadSafeguarding;
  const showAudit = (!workflowSection || workflowSection === "security-audit") && canReadAudit;
  const showContingency =
    (!workflowSection || workflowSection === "contingency") && canManageContingency;

  async function refreshTargets() {
    try {
      const response = await fetch("/api/technical-director/governance/targets", {
        cache: "no-store",
      });
      if (!response.ok) throw new Error("targets_unavailable");
      setTargets((await response.json()) as GovernanceTarget[]);
      setLoadError(null);
    } catch {
      setLoadError("The eligible account list could not be refreshed. Please retry.");
    }
  }

  async function mutate(path: string, method: "POST" | "DELETE", body: unknown) {
    setFeedback(null);
    setError(null);
    try {
      const response = await fetch(path, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
      });
      const payload = (await response.json()) as { message?: string };
      if (!response.ok) {
        setError(payload.message ?? "The workflow could not be completed.");
        return false;
      }
      setFeedback("Operation completed and recorded.");
      await refreshTargets();
      return true;
    } catch {
      setError("The workflow response was not received. Please retry.");
      return false;
    }
  }

  async function handleAssignRole(event: React.FormEvent) {
    event.preventDefault();
    if (
      !window.confirm(
        `Assign ${positionCode} to ${selected?.email ?? "the selected account"} in this parish?`,
      )
    ) {
      return;
    }
    await mutate("/api/technical-director/governance/roles", "POST", {
      accountId: selectedAccountId,
      positionCode,
      appointmentReference: reference,
    });
  }

  async function handleRevokeRole() {
    if (!selected?.appointmentId) return;
    if (
      !window.confirm(
        `Revoke the ${selected.positionCode ?? "executive"} role for ${selected.email}? This action is recorded in the audit history.`,
      )
    ) {
      return;
    }
    await mutate("/api/technical-director/governance/roles", "DELETE", {
      appointmentId: selected.appointmentId,
      reasonReference: reference,
    });
  }

  async function handleGrantPermission(event: React.FormEvent) {
    event.preventDefault();
    if (
      !window.confirm(
        `Grant ${permissionCode} to ${selected?.email ?? "the selected account"}? The server will enforce the role permission ceiling.`,
      )
    ) {
      return;
    }
    await mutate("/api/technical-director/governance/permissions", "POST", {
      accountId: selectedAccountId,
      permissionCode,
      grantReference: reference,
    });
  }

  async function handleRevokePermission(grantId: string) {
    const grant = selected?.permissionGrants.find((item) => item.grantId === grantId);
    if (
      !grant ||
      !window.confirm(
        `Revoke ${grant.permissionCode} for ${selected?.email}? This action is recorded in the audit history.`,
      )
    ) {
      return;
    }
    await mutate("/api/technical-director/governance/permissions", "DELETE", {
      grantId,
      reasonReference: reference,
    });
  }

  async function handleProtectedRead(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    setProtectedEntries([]);
    setProtectedBusy(true);
    try {
      const response = await fetch(
        `/api/technical-director/governance/protected?kind=${protectedKind}&applicationId=${applicationId}`,
        { cache: "no-store" },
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
    } catch {
      setError("The protected-information response was not received. Please retry.");
    } finally {
      setProtectedBusy(false);
    }
  }

  async function loadAudit(before?: string, append = false) {
    setAuditBusy(true);
    setAuditError(null);
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (auditActionCode.trim()) params.set("actionCode", auditActionCode.trim());
      if (before) params.set("before", before);
      const response = await fetch(
        `/api/technical-director/governance/audit?${params.toString()}`,
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error("audit_unavailable");
      const entries = (await response.json()) as AuthorizationAuditEntry[];
      setAudit((current) => (append ? [...current, ...entries] : entries));
      setAuditHasMore(entries.length === 50);
    } catch {
      setAuditError("The security audit events could not be loaded. Please retry.");
    } finally {
      setAuditBusy(false);
    }
  }

  async function refreshAudit(event?: React.FormEvent) {
    event?.preventDefault();
    await loadAudit();
  }

  async function loadOlderAudit() {
    const before = audit[audit.length - 1]?.occurredAt;
    if (!before) return;
    await loadAudit(before, true);
  }

  return (
    <div className="space-y-6">
      {loadError ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900"
        >
          {loadError}
        </p>
      ) : null}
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

      {showExecutive && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-emerald-950">Executive governance</h2>
          <p className="mt-1 text-sm text-slate-600">
            Select an eligible account, review its live appointment and grants, then confirm a
            parish-scoped change.
          </p>
          {!loadError && targets.length === 0 ? (
            <p role="status" className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
              No eligible parish accounts are currently available for this workflow.
            </p>
          ) : null}
          <label className="mt-5 block text-sm font-medium text-slate-700">
            Eligible account
            <select
              value={selectedAccountId}
              onChange={(event) => setSelectedAccountId(event.target.value)}
              disabled={Boolean(loadError) || targets.length === 0}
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
            {canAssign && (!workflowSection || workflowSection === "assign-role") && (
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
            {canRevokeRole && (!workflowSection || workflowSection === "revoke-role") && (
              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="font-semibold text-slate-900">Revoke role</h3>
                <p className="mt-2 text-xs text-slate-600">
                  Revocation is final and audit-recorded.
                </p>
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
            {canGrant && (!workflowSection || workflowSection === "grant-permission") && (
              <form
                onSubmit={handleGrantPermission}
                className="rounded-xl border border-slate-200 p-4"
              >
                <h3 className="font-semibold text-slate-900">Grant permission</h3>
                <select
                  value={permissionCode}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (
                      grantablePermissionCodes.includes(value as ExecutiveGrantablePermissionCode)
                    ) {
                      setPermissionCode(value as ExecutiveGrantablePermissionCode);
                    }
                  }}
                  className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2"
                >
                  {grantablePermissionCodes.map((code) => (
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
            {canRevokePermission &&
              selected &&
              (!workflowSection || workflowSection === "revoke-permission") && (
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
      )}

      {showProtected && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-emerald-950">
            {workflowSection === "consent-evidence"
              ? "Guidance consent evidence"
              : workflowSection === "safeguarding"
                ? "Safeguarding information"
                : "Protected information"}
          </h2>
          <form onSubmit={handleProtectedRead} className="mt-4 flex flex-wrap gap-3">
            {!workflowSection ? (
              <select
                value={protectedKind}
                onChange={(event) => setProtectedKind(event.target.value as typeof protectedKind)}
                className="rounded-xl border border-slate-300 px-3 py-2"
              >
                {canReadConsent && <option value="consent">Guidance consent evidence</option>}
                {canReadSafeguarding && (
                  <option value="safeguarding">Safeguarding information</option>
                )}
              </select>
            ) : null}
            <input
              value={applicationId}
              onChange={(event) => setApplicationId(event.target.value)}
              placeholder="Application UUID"
              className="min-w-72 flex-1 rounded-xl border border-slate-300 px-3 py-2"
            />
            <button
              type="submit"
              disabled={protectedBusy || !applicationId.trim()}
              className="rounded-xl bg-emerald-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {protectedBusy ? "Loading…" : "Read authorized records"}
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
          {protectedEntries.length === 0 && !protectedBusy ? (
            <p role="status" className="mt-3 text-sm text-slate-600">
              No protected records are currently displayed. Enter an application reference to
              request authorized metadata.
            </p>
          ) : null}
        </section>
      )}

      {showAudit && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div>
            <h2 className="text-lg font-semibold text-emerald-950">Security audit</h2>
            <p className="mt-1 text-sm text-slate-600">
              Events are read-only and restricted to the active parish scope.
            </p>
          </div>
          <form onSubmit={refreshAudit} className="mt-4 flex flex-wrap gap-3">
            <label className="min-w-64 flex-1 text-sm font-medium text-slate-700">
              Filter by action code
              <input
                value={auditActionCode}
                onChange={(event) => setAuditActionCode(event.target.value)}
                maxLength={200}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
                placeholder="Optional exact action code"
              />
            </label>
            <button
              type="submit"
              disabled={auditBusy}
              className="self-end rounded-xl bg-emerald-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {auditBusy ? "Loading…" : "Apply filter"}
            </button>
          </form>
          {auditError ? (
            <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-900">
              {auditError}
            </p>
          ) : null}
          <div className="mt-4 space-y-2">
            {audit.map((entry) => (
              <div key={entry.auditId} className="rounded-xl bg-slate-50 p-3 text-xs">
                <strong>{entry.actionCode}</strong> · {entry.occurredAt}
              </div>
            ))}
          </div>
          {audit.length === 0 && !auditBusy && !auditError ? (
            <p role="status" className="mt-3 text-sm text-slate-600">
              No membership review security events are available in this parish scope.
            </p>
          ) : null}
          {auditHasMore && audit.length > 0 && (
            <button
              type="button"
              onClick={loadOlderAudit}
              disabled={auditBusy}
              className="mt-4 text-sm font-semibold text-emerald-900 disabled:opacity-50"
            >
              {auditBusy ? "Loading…" : "Load older events"}
            </button>
          )}
        </section>
      )}

      {showContingency && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-6">
          <h2 className="text-lg font-semibold text-amber-950">Contingency authority</h2>
          <p className="mt-2 text-sm text-amber-900">
            Activation remains server-controlled and is unavailable from this browser endpoint. Use
            the server-only contingency CLI with a current Technical Admin session; no service-role
            credentials or browser activation path are used.
          </p>
          {contingency.map((item) => (
            <div key={item.delegationId} className="mt-3 rounded-xl bg-white p-3 text-xs">
              Active interval: {item.startsAt} to {item.expiresAt}
            </div>
          ))}
          {contingency.length === 0 ? (
            <p role="status" className="mt-3 rounded-xl bg-white p-3 text-sm text-amber-950">
              No active contingency authority is recorded for this parish.
            </p>
          ) : null}
        </section>
      )}
    </div>
  );
}
