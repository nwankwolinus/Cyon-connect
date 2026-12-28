import { NextResponse } from "next/server";
import { readStoredMembershipApplicationPhoto } from "@/modules/membership-application/composition-photo";
import {
  getMembershipReviewPhotoPath,
  logReviewServiceException,
  logReviewServiceFailure,
} from "@/modules/membership-review/composition";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = {
  "cache-control": "private, no-store",
  "cross-origin-resource-policy": "same-origin",
  "x-content-type-options": "nosniff",
  vary: "cookie",
};

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly reference: string }> },
): Promise<Response> {
  const { reference } = await context.params;
  const photo = await getMembershipReviewPhotoPath(reference);
  if (photo.kind === "unauthenticated")
    return NextResponse.json({ message: "Sign in to continue." }, { status: 401, headers });
  if (photo.kind === "denied")
    return NextResponse.json(
      { message: "Your account cannot access this application photograph." },
      { status: 403, headers },
    );
  if (photo.kind === "invalid")
    return NextResponse.json({ message: "Photograph not found." }, { status: 404, headers });
  if (photo.kind === "missing")
    return NextResponse.json(
      { message: "No photograph was submitted with this application." },
      { status: 404, headers },
    );
  if (photo.kind !== "permitted")
    return NextResponse.json(
      { message: "The photograph could not be retrieved. Please retry." },
      { status: 503, headers },
    );

  try {
    const bytes = await readStoredMembershipApplicationPhoto(photo.objectPath);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: { ...headers, "content-type": "image/jpeg", "content-length": String(bytes.length) },
    });
  } catch (error) {
    if (error instanceof Error) {
      logReviewServiceFailure("read_stored_membership_application_photo", error);
    } else {
      logReviewServiceException("read_stored_membership_application_photo", error);
    }
    return NextResponse.json(
      { message: "The submitted photograph could not be retrieved." },
      { status: 503, headers },
    );
  }
}
