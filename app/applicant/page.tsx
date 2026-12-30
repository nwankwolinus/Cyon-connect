import React from "react";
import { getVerifiedApplicant } from "@/modules/applicant-auth/composition";
import { ApplicantDashboard } from "@/components/applicant/applicant-dashboard";
import { PublicMembershipInformation } from "@/components/applicant/public-membership-information";
import {
  getMyMembershipApplicationOverview,
  isMembershipApplicationOverviewAvailable,
  isMembershipApplicationSubmissionAvailable,
} from "@/modules/membership-application/composition";
import { createConsoleLogger } from "@/infrastructure/logging/console-logger";
import { describeError } from "@/shared/logging/logger";
import { canReadMembershipReviewQueue } from "@/modules/membership-review/composition";
import { getTechnicalDirectorWorkspaceAccess } from "@/modules/td-workspace/composition";
import {
  createAttendanceServiceRoot,
  hasExecutiveAttendanceAccess,
} from "@/modules/attendance/composition";

const logger = createConsoleLogger({ module: "applicant-dashboard" });

export const dynamic = "force-dynamic";

export default async function ApplicantPage() {
  let applicant = null;
  try {
    applicant = await getVerifiedApplicant();
  } catch {
    // The public information page remains available when Auth cannot be reached.
  }
  if (!applicant) return <PublicMembershipInformation />;

  const available = await isMembershipApplicationOverviewAvailable();
  const [showReviewQueueLink, tdAccess, attendanceAccess] = await Promise.all([
    canReadMembershipReviewQueue(),
    getTechnicalDirectorWorkspaceAccess(),
    createAttendanceServiceRoot().getMyCapabilities(),
  ]);
  const showTechnicalDirectorLink = tdAccess.kind === "permitted";
  const showAttendanceManagementLink =
    attendanceAccess.kind === "permitted" &&
    hasExecutiveAttendanceAccess(attendanceAccess.value);
  if (!available)
    return (
      <ApplicantDashboard
        overview={null}
        applicantId={applicant.id}
        serviceUnavailable
        showReviewQueueLink={showReviewQueueLink}
        showTechnicalDirectorLink={showTechnicalDirectorLink}
        showAttendanceManagementLink={showAttendanceManagementLink}
      />
    );

  try {
    const overview = await getMyMembershipApplicationOverview();
    const submissionEnabled = await isMembershipApplicationSubmissionAvailable();
    return (
      <ApplicantDashboard
        overview={overview}
        applicantId={applicant.id}
        serviceUnavailable={!overview}
        submissionEnabled={submissionEnabled}
        showReviewQueueLink={showReviewQueueLink}
        showTechnicalDirectorLink={showTechnicalDirectorLink}
        showAttendanceManagementLink={showAttendanceManagementLink}
      />
    );
  } catch (error) {
    logger.error("applicant dashboard overview could not be loaded", {
      failureStage: "overview_load",
      ...describeError(error),
    });
    return (
      <ApplicantDashboard
        overview={null}
        applicantId={applicant.id}
        serviceUnavailable
        showReviewQueueLink={showReviewQueueLink}
        showTechnicalDirectorLink={showTechnicalDirectorLink}
        showAttendanceManagementLink={showAttendanceManagementLink}
      />
    );
  }
}
