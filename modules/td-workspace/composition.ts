import "server-only";
import { getTechnicalDirectorWorkspaceAccess as getAccess } from "./infrastructure/supabase-technical-director-workspace";

export {
  postLoginDestination,
  type TechnicalDirectorWorkspaceAccess,
  type TechnicalDirectorWorkspaceContext,
} from "./application/workspace-access";

export function getTechnicalDirectorWorkspaceAccess() {
  return getAccess();
}
