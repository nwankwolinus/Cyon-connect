import "server-only";
import { getTechnicalDirectorWorkspaceAccess as getAccess } from "./infrastructure/supabase-technical-director-workspace";
import { createTechnicalDirectorGovernanceServices } from "./application/governance-services";
import { createSupabaseTechnicalDirectorGovernanceRepository } from "./infrastructure/supabase-td-governance-repository";

export {
  postLoginDestination,
  type TechnicalDirectorWorkspaceAccess,
  type TechnicalDirectorWorkspaceContext,
} from "./application/workspace-access";
export type {
  AuthorizationAuditEntry,
  ContingencyStatus,
  GovernanceTarget,
} from "./application/governance-contracts";

export function getTechnicalDirectorWorkspaceAccess() {
  return getAccess();
}

export function createTechnicalDirectorGovernanceServiceRoot() {
  return createTechnicalDirectorGovernanceServices(
    createSupabaseTechnicalDirectorGovernanceRepository(),
  );
}
