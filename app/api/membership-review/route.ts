import { NextResponse } from "next/server";
import {
  getMembershipReviewQueue,
  parseReviewQueueQuery,
} from "@/modules/membership-review/composition";

export const dynamic = "force-dynamic";
const headers = { "cache-control": "no-store", vary: "cookie" };

export async function GET(request: Request): Promise<Response> {
  const query = parseReviewQueueQuery(new URL(request.url).searchParams);
  if (!query)
    return NextResponse.json(
      { message: "Review queue query is invalid." },
      { status: 400, headers },
    );

  const result = await getMembershipReviewQueue(query);
  if (result.kind === "permitted") return NextResponse.json(result.value, { status: 200, headers });
  if (result.kind === "unauthenticated")
    return NextResponse.json({ message: "Sign in to continue." }, { status: 401, headers });
  if (result.kind === "denied")
    return NextResponse.json(
      { message: "Review access is unavailable." },
      { status: 403, headers },
    );
  if (result.kind === "invalid")
    return NextResponse.json(
      { message: "Review queue query is invalid." },
      { status: 400, headers },
    );
  return NextResponse.json(
    { message: "Review queue is temporarily unavailable." },
    { status: 503, headers },
  );
}
