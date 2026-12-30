import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TechnicalDirectorGovernance } from "@/modules/td-workspace/presentation/technical-director-governance";
import { TD_PERMISSION_CEILING } from "@/shared/technical-director-permissions";

describe("Technical Admin governance presentation", () => {
  it("renders available actions and honest server-controlled contingency status", () => {
    const markup = renderToStaticMarkup(
      createElement(TechnicalDirectorGovernance, {
        permissionCodes: [...TD_PERMISSION_CEILING],
        initialTargets: [],
        initialAudit: [],
        initialContingency: [],
      }),
    );
    expect(markup).toContain("Executive governance");
    expect(markup).toContain("Assign role");
    expect(markup).toContain("Grant permission");
    expect(markup).toContain("attendance.manage");
    expect(markup).toContain("vice_president");
    expect(markup).toContain("Protected information");
    expect(markup).toContain("Security audit");
    expect(markup).toContain("Activation remains server-controlled");
    expect(markup).not.toContain("Workflow pending");
  });

  it("does not render unavailable workflow controls without permissions", () => {
    const markup = renderToStaticMarkup(
      createElement(TechnicalDirectorGovernance, {
        permissionCodes: [],
        initialTargets: [],
        initialAudit: [],
        initialContingency: [],
      }),
    );
    expect(markup).toContain("Executive governance");
    expect(markup).not.toContain("Assign role");
    expect(markup).not.toContain("Protected information");
    expect(markup).not.toContain("Security audit");
    expect(markup).not.toContain("Contingency authority");
  });
});
