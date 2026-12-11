import type {
  AuthorizationAuditEntry,
  ConsentEvidenceEntry,
  ContingencyStatus,
  GovernanceOutcome,
  GovernanceResult,
  GovernanceTarget,
  SafeguardingEntry,
} from "./governance-contracts";

export interface TechnicalDirectorGovernanceRepository {
  listTargets(search?: string): Promise<GovernanceResult<readonly GovernanceTarget[]>>;
  assignRole(input: {
    readonly accountId: string;
    readonly positionCode: string;
    readonly appointmentReference: string;
  }): Promise<GovernanceOutcome>;
  revokeRole(input: {
    readonly appointmentId: string;
    readonly reasonReference: string;
  }): Promise<GovernanceOutcome>;
  grantPermission(input: {
    readonly accountId: string;
    readonly permissionCode: string;
    readonly grantReference: string;
    readonly expiresAt?: string;
  }): Promise<GovernanceOutcome>;
  revokePermission(input: {
    readonly grantId: string;
    readonly reasonReference: string;
  }): Promise<GovernanceOutcome>;
  readConsentEvidence(
    applicationId: string,
  ): Promise<GovernanceResult<readonly ConsentEvidenceEntry[]>>;
  readSafeguarding(applicationId: string): Promise<GovernanceResult<readonly SafeguardingEntry[]>>;
  readAudit(input: {
    readonly actionCode?: string;
    readonly before?: string;
    readonly limit: number;
  }): Promise<GovernanceResult<readonly AuthorizationAuditEntry[]>>;
  getContingencyStatus(): Promise<GovernanceResult<readonly ContingencyStatus[]>>;
}

export function createTechnicalDirectorGovernanceServices(
  repository: TechnicalDirectorGovernanceRepository,
) {
  return {
    listTargets(search?: string) {
      return repository.listTargets(search);
    },
    assignRole(input: {
      readonly accountId: string;
      readonly positionCode: string;
      readonly appointmentReference: string;
    }) {
      return repository.assignRole(input);
    },
    revokeRole(input: { readonly appointmentId: string; readonly reasonReference: string }) {
      return repository.revokeRole(input);
    },
    grantPermission(input: {
      readonly accountId: string;
      readonly permissionCode: string;
      readonly grantReference: string;
      readonly expiresAt?: string;
    }) {
      return repository.grantPermission(input);
    },
    revokePermission(input: { readonly grantId: string; readonly reasonReference: string }) {
      return repository.revokePermission(input);
    },
    readConsentEvidence(applicationId: string) {
      return repository.readConsentEvidence(applicationId);
    },
    readSafeguarding(applicationId: string) {
      return repository.readSafeguarding(applicationId);
    },
    readAudit(input: {
      readonly actionCode?: string;
      readonly before?: string;
      readonly limit: number;
    }) {
      return repository.readAudit(input);
    },
    getContingencyStatus() {
      return repository.getContingencyStatus();
    },
  };
}
