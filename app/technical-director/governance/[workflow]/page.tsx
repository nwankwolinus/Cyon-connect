import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import React, { type ReactNode } from "react";
import {
  createTechnicalDirectorGovernanceServiceRoot,
  getTechnicalDirectorWorkspaceAccess,
} from "@/modules/td-workspace/composition";
import type {
  AuthorizationAuditEntry,
  ContingencyStatus,
  GovernanceTarget,
} from "@/modules/td-workspace/composition";
import { TechnicalDirectorGovernance } from "@/modules/td-workspace/presentation/technical-director-governance";
import { getTechnicalDirectorGovernanceWorkflow } from "@/modules/td-workspace/presentation/workflow-routes";

export const dynamic = "force-dynamic";

export default async function TechnicalDirectorGovernanceWorkflowPage({
  params,
}: {
  readonly params: Promise<{ readonly workflow: string }>;
}) {
  const { workflow: slug } = await params;
  const workflow = getTechnicalDirectorGovernanceWorkflow(slug);
  if (!workflow) notFound();

  const access = await getTechnicalDirectorWorkspaceAccess();
  if (access.kind === "unauthenticated") redirect("/applicant/sign-in");
  if (access.kind !== "permitted") redirect("/technical-director");

  if (!access.context.permissionCodes.includes(workflow.permissionCode)) {
    return (
      <PortalShell title={workflow.title} description={workflow.description}>
        <section
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950"
        >
          This Technical Admin appointment does not have the permission required for this workflow.
        </section>
      </PortalShell>
    );
  }

  const services = createTechnicalDirectorGovernanceServiceRoot();
  let initialTargets: readonly GovernanceTarget[] = [];
  let initialAudit: readonly AuthorizationAuditEntry[] = [];
  let initialContingency: readonly ContingencyStatus[] = [];
  let loadError: string | null = null;

  if (
    workflow.section === "assign-role" ||
    workflow.section === "revoke-role" ||
    workflow.section === "grant-permission" ||
    workflow.section === "revoke-permission"
  ) {
    const result = await services.listTargets();
    if (result.kind === "permitted") {
      initialTargets = result.value;
    } else {
      loadError = "Eligible parish accounts could not be loaded. Please retry.";
    }
  } else if (workflow.section === "security-audit") {
    const result = await services.readAudit({ limit: 50 });
    if (result.kind === "permitted") {
      initialAudit = result.value;
    } else {
      loadError = "The parish membership review audit could not be loaded. Please retry.";
    }
  } else if (workflow.section === "contingency") {
    const result = await services.getContingencyStatus();
    if (result.kind === "permitted") {
      initialContingency = result.value;
    } else {
      loadError = "Contingency status could not be loaded. Please retry.";
    }
  }

  return (
    <PortalShell title={workflow.title} description={workflow.description}>
      <TechnicalDirectorGovernance
        key={workflow.slug}
        permissionCodes={access.context.permissionCodes}
        initialTargets={initialTargets}
        initialAudit={initialAudit}
        initialContingency={initialContingency}
        workflow={workflow.slug}
        initialLoadError={loadError}
      />
    </PortalShell>
  );
}

function PortalShell({
  title,
  description,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-[#f7f8f4] px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <Link
            href="/technical-director"
            className="text-sm font-semibold text-emerald-900 underline"
          >
            Technical Admin Workspace
          </Link>
          <Link
            href="/technical-director/governance"
            className="text-sm font-semibold text-emerald-900 underline"
          >
            Return to Technical Admin Governance
          </Link>
        </header>
        <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-3xl font-bold text-emerald-950">{title}</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">{description}</p>
        </section>
        {children}
      </div>
    </main>
  );
}
