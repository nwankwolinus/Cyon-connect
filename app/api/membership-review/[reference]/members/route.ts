import { NextResponse } from "next/server";
import { searchMembershipReviewMemberMatches } from "@/modules/membership-review/composition";

export const dynamic = "force-dynamic";
const headers = { "cache-control": "private, no-store", vary: "cookie" };

export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly reference: string }> },
): Promise<Response> {
  const { reference } = await context.params;
  const search = new URL(request.url).searchParams.get("search") ?? "";
  const result = await searchMembershipReviewMemberMatches(reference, search);
  if (result.kind === "permitted")
    return NextResponse.json({ matches: result.value }, { status: 200, headers });
  if (result.kind === "unauthenticated")
    return NextResponse.json({ message: "Sign in to continue." }, { status: 401, headers });
  if (result.kind === "denied")
    return NextResponse.json(
      { message: "Your current parish appointment cannot search member matches." },
      { status: 403, headers },
    );
  if (result.kind === "invalid")
    return NextResponse.json(
      { message: "Enter at least two characters to search for an existing member." },
      { status: 400, headers },
    );
  return NextResponse.json(
    { message: "Member matches could not be loaded. Please retry." },
    { status: 503, headers },
  );
}
