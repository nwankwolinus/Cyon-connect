import type { AttendanceActorCapabilities } from "./contracts";

export function hasExecutiveAttendanceAccess(capabilities: AttendanceActorCapabilities): boolean {
  return (
    capabilities.canCreateSession ||
    capabilities.canReadSession ||
    capabilities.canManageQr ||
    capabilities.canManualMark ||
    capabilities.canCorrectRecord ||
    capabilities.canReadReport
  );
}
