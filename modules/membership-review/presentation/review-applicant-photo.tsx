"use client";

import * as React from "react";
import Image from "next/image";
import { useState } from "react";

export function ReviewApplicantPhoto({
  applicationReference,
  photoAvailable,
  applicantName,
}: {
  readonly applicationReference: string;
  readonly photoAvailable: boolean | null;
  readonly applicantName: string;
}) {
  const [loadError, setLoadError] = useState(false);
  const [enlarged, setEnlarged] = useState(false);
  const src = `/api/membership-review/${encodeURIComponent(applicationReference)}/photo`;

  if (photoAvailable === false) {
    return <PhotoPlaceholder message="No photograph was submitted with this application." />;
  }
  if (photoAvailable === null || loadError) {
    return (
      <PhotoPlaceholder
        message={
          photoAvailable === null
            ? "Photograph availability could not be verified."
            : "The submitted photograph could not be loaded."
        }
      />
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setEnlarged(true)}
        aria-label={`Enlarge ${applicantName}'s submitted photograph`}
        className="block rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
      >
        <Image
          src={src}
          alt={`Photograph submitted by ${applicantName}`}
          width={220}
          height={220}
          unoptimized
          onError={() => setLoadError(true)}
          className="h-52 w-52 rounded-xl border border-slate-200 bg-slate-100 object-cover"
        />
        <span className="mt-2 block text-center text-xs font-semibold text-emerald-900 underline">
          Enlarge photograph
        </span>
      </button>
      {enlarged ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Submitted photograph for ${applicantName}`}
          className="fixed inset-0 z-50 grid place-items-center bg-slate-950/80 p-4"
        >
          <div className="relative max-h-full max-w-full rounded-xl bg-white p-3">
            <button
              type="button"
              onClick={() => setEnlarged(false)}
              className="mb-2 min-h-10 rounded-md border border-slate-300 px-4 text-sm font-semibold text-slate-900"
            >
              Close photograph
            </button>
            <Image
              src={src}
              alt={`Enlarged photograph submitted by ${applicantName}`}
              width={720}
              height={720}
              unoptimized
              onError={() => {
                setLoadError(true);
                setEnlarged(false);
              }}
              className="max-h-[80vh] w-auto max-w-[90vw] object-contain"
            />
          </div>
        </div>
      ) : null}
    </>
  );
}

function PhotoPlaceholder({ message }: { readonly message: string }) {
  return (
    <div
      role="status"
      className="grid h-52 w-52 place-items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-sm text-slate-600"
    >
      {message}
    </div>
  );
}
