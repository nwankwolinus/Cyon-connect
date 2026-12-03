import "server-only";
import {
  activateTechnicalDirectorAsOwner as activate,
  getOwnerActivationPageState as getPageState,
  technicalDirectorActivationDisclosure,
} from "./infrastructure/supabase-owner-activation";
import { diagnoseOwnerIdentity as diagnose } from "./infrastructure/supabase-owner-identity-diagnostic";

export async function getTechnicalDirectorActivationPage() {
  return { state: await getPageState(), disclosure: technicalDirectorActivationDisclosure };
}

export async function activateTechnicalDirectorAsOwner(operationId: string) {
  return activate(operationId);
}

export async function diagnoseTechnicalDirectorOwnerIdentity() {
  return diagnose();
}
