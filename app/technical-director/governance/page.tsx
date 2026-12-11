import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ParishCyonBrand } from "@/components/branding/parish-cyon-brand";
import { ApplicantSignOutButton } from "@/modules/applicant-auth/presentation/sign-out-button";
import {
  createTechnicalDirectorGovernanceServiceRoot,
  getTechnicalDirectorWorkspaceAccess,
} from "@/modules/td-workspace/composition";
import { TechnicalDirectorGovernance } from "@/modules/td-workspace/presentation/technical-director-governance";

export const dynamic = "force-dynamic";

export default async function TechnicalDirectorGovernancePage() {
  const access = await getTechnicalDirectorWorkspaceAccess();
  if (access.kind === "unauthenticated") return redirect("/applicant/sign-in");
  if (access.kind !== "permitted") return redirect("/technical-director");

  const services = createTechnicalDirectorGovernanceServiceRoot();
  const [targets, audit, contingency] = await Promise.all([
    services.listTargets(),
    access.context.permissionCodes.includes("membership_review_security_audit.read")
      ? services.readAudit({ limit: 50 })
      : Promise.resolve({ kind: "permitted" as const, value: [] }),
    access.context.permissionCodes.includes("executive.contingency.activate")
      ? services.getContingencyStatus()
      : Promise.resolve({ kind: "permitted" as const, value: [] }),
  ]);

  return (
    <main className="min-h-screen bg-[#f7f8f4] px-4 py-8 sm:px-8">
      <header className="mx-auto flex max-w-6xl items-center justify-between border-b border-slate-200 pb-4">
        <ParishCyonBrand />
        <div className="flex gap-3 text-sm font-semibold">
          <Link href="/technical-director" className="text-emerald-900 underline">
            Workspace
          </Link>
          <ApplicantSignOutButton />
        </div>
      </header>
      <div className="mx-auto max-w-6xl py-8">
        <h1 className="text-3xl font-bold text-emerald-950">Technical Director Governance</h1>
        <p className="mt-2 text-sm text-slate-600">
          Live, parish-scoped administrative workflows with explicit confirmation and audit.
        </p>
        <div className="mt-6">
          <TechnicalDirectorGovernance
            permissionCodes={access.context.permissionCodes}
            initialTargets={targets.kind === "permitted" ? (targets.value ?? []) : []}
            initialAudit={audit.kind === "permitted" ? (audit.value ?? []) : []}
            initialContingency={contingency.kind === "permitted" ? (contingency.value ?? []) : []}
          />
        </div>
      </div>
    </main>
  );
}
