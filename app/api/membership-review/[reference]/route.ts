import { NextResponse } from "next/server";
import { getMembershipReviewApplicationDetail } from "@/modules/membership-review/composition";

export const dynamic = "force-dynamic";
const headers = { "cache-control": "no-store", vary: "cookie" };

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly reference: string }> },
): Promise<Response> {
  const { reference } = await context.params;
  const result = await getMembershipReviewApplicationDetail(reference);
  if (result.kind === "permitted") return NextResponse.json(result.value, { status: 200, headers });
  if (result.kind === "unauthenticated")
    return NextResponse.json({ message: "Sign in to continue." }, { status: 401, headers });
  if (result.kind === "denied")
    return NextResponse.json(
      { message: "Your current parish appointment cannot read application details." },
      { status: 403, headers },
    );
  if (result.kind === "invalid" || result.kind === "not_found")
    return NextResponse.json(
      { message: "No application is available in your parish review scope." },
      { status: 404, headers },
    );
  return NextResponse.json(
    { message: "Application is temporarily unavailable." },
    { status: 503, headers },
  );
}
