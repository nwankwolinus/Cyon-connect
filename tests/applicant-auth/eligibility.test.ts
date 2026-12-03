import { describe, expect, it } from "vitest";
import {
  evaluateApplicantEligibility,
  evaluateMembershipSubmissionEligibility,
  getCurrentParishDate,
} from "@/modules/applicant-auth/infrastructure/applicant-eligibility";

describe("server-side applicant age eligibility", () => {
  it("uses exact birthdays, a minimum age of 16, and no maximum age", () => {
    expect(evaluateApplicantEligibility("2010-11-10", "2026-11-09")).toBe("ineligible");
    expect(evaluateApplicantEligibility("2010-11-09", "2026-11-09")).toBe("eligible");
    expect(evaluateApplicantEligibility("1986-11-09", "2026-11-09")).toBe("eligible");
    expect(evaluateApplicantEligibility("1986-11-10", "2026-11-09")).toBe("eligible");
    expect(evaluateApplicantEligibility("1985-11-09", "2026-11-09")).toBe("eligible");
    expect(evaluateApplicantEligibility("1926-11-09", "2026-11-09")).toBe("eligible");
  });

  it("rejects malformed, impossible, and future dates without returning DOB data", () => {
    expect(evaluateApplicantEligibility("not-a-date", "2026-11-09")).toBe("invalid");
    expect(evaluateApplicantEligibility("2026-02-30", "2026-11-09")).toBe("invalid");
    expect(evaluateApplicantEligibility("2026-11-10", "2026-11-09")).toBe("invalid");
  });

  it("uses the operational parish calendar date rather than UTC date", () => {
    expect(getCurrentParishDate(new Date("2026-01-01T23:30:00.000Z"))).toBe("2026-01-02");
  });

  it("blocks minors until consent is verified and has no maximum adult age", () => {
    expect(evaluateMembershipSubmissionEligibility("2010-11-09", "2026-11-09")).toBe(
      "guardian_consent_required",
    );
    expect(evaluateMembershipSubmissionEligibility("2008-11-09", "2026-11-09")).toBe("eligible");
    expect(evaluateMembershipSubmissionEligibility("1986-11-09", "2026-11-09")).toBe("eligible");
    expect(evaluateMembershipSubmissionEligibility("2010-11-10", "2026-11-09")).toBe("ineligible");
    expect(evaluateMembershipSubmissionEligibility("1985-11-09", "2026-11-09")).toBe("eligible");
    expect(evaluateMembershipSubmissionEligibility("1926-11-09", "2026-11-09")).toBe("eligible");
  });

  it("uses exact 16th and 18th birthday boundaries and validates leap-day dates", () => {
    expect(evaluateMembershipSubmissionEligibility("2010-11-27", "2026-11-26")).toBe("ineligible");
    expect(evaluateMembershipSubmissionEligibility("2010-11-26", "2026-11-26")).toBe("guardian_consent_required");
    expect(evaluateMembershipSubmissionEligibility("2008-11-27", "2026-11-26")).toBe("guardian_consent_required");
    expect(evaluateMembershipSubmissionEligibility("2008-11-26", "2026-11-26")).toBe("eligible");
    expect(evaluateMembershipSubmissionEligibility("1920-02-29", "2026-02-28")).toBe("eligible");
    expect(evaluateMembershipSubmissionEligibility("2027-01-01", "2026-12-31")).toBe("invalid");
    expect(evaluateMembershipSubmissionEligibility("2000-02-30", "2026-12-31")).toBe("invalid");
  });
});
