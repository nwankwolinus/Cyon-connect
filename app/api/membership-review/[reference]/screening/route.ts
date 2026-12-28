import { NextResponse } from "next/server";
import { hasTrustedAppOrigin } from "@/infrastructure/config/public";
import { readBoundedRequestBody } from "@/infrastructure/http/read-bounded-request-body";
import { recordMembershipApplicationScreening } from "@/modules/membership-review/composition";

export const dynamic = "force-dynamic";
const headers = { "cache-control": "no-store", vary: "cookie" };
const maxBodyBytes = 16 * 1024;

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly reference: string }> },
): Promise<Response> {
  if (!hasTrustedAppOrigin(request))
    return NextResponse.json(
      { message: "Request could not be accepted." },
      { status: 403, headers },
    );
  const bodyText = await readBoundedRequestBody(request, maxBodyBytes);
  if (bodyText.kind === "too_large")
    return NextResponse.json(
      { message: "Screening request is too large." },
      { status: 413, headers },
    );
  if (bodyText.kind === "invalid")
    return NextResponse.json({ message: "Invalid screening request." }, { status: 400, headers });
  let body: unknown;
  try {
    body = JSON.parse(bodyText.text);
  } catch {
    return NextResponse.json({ message: "Invalid screening request." }, { status: 400, headers });
  }
  const { reference } = await context.params;
  const result = await recordMembershipApplicationScreening(reference, body);
  if (result.kind === "saved")
    return NextResponse.json({ message: "Screening recorded." }, { status: 200, headers });
  if (result.kind === "unauthenticated")
    return NextResponse.json({ message: "Sign in to continue." }, { status: 401, headers });
  if (result.kind === "invalid")
    return NextResponse.json({ message: "Invalid screening request." }, { status: 400, headers });
  if (result.kind === "denied")
    return NextResponse.json(
      { message: "Your current parish appointment cannot screen this application." },
      { status: 403, headers },
    );
  if (result.kind === "conflict")
    return NextResponse.json(
      { message: "The application changed. Refresh and review it again." },
      { status: 409, headers },
    );
  return NextResponse.json(
    { message: "Screening is temporarily unavailable." },
    { status: 503, headers },
  );
}
