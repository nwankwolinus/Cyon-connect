import { NextResponse } from "next/server";
import type { GovernanceOutcome } from "../application/governance-contracts";

export const tdGovernanceHeaders = {
  "cache-control": "no-store",
  vary: "cookie",
};

export function mapGovernanceOutcome(outcome: GovernanceOutcome, successStatus: number): Response {
  if (outcome.kind === "permitted") {
    return NextResponse.json(outcome.value ?? { completed: true }, {
      status: successStatus,
      headers: tdGovernanceHeaders,
    });
  }
  const status =
    outcome.kind === "unauthenticated"
      ? 401
      : outcome.kind === "denied"
        ? 403
        : outcome.kind === "invalid"
          ? 400
          : 503;
  return NextResponse.json(
    { message: "Technical Director workflow could not be completed." },
    { status, headers: tdGovernanceHeaders },
  );
}
