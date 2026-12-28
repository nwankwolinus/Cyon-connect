import Link from "next/link";
import { getMembershipReviewQueue } from "@/modules/membership-review/composition";
import {
  ReviewQueue,
  type ReviewQueueWorkflow,
} from "@/modules/membership-review/presentation/review-queue";

export const dynamic = "force-dynamic";

function parseWorkflow(value: string | undefined): ReviewQueueWorkflow {
  switch (value) {
    case "details":
    case "approve":
    case "reject":
    case "queue":
      return value;
    default:
      return "queue";
  }
}

export default async function MembershipReviewQueuePage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly workflow?: string; readonly from?: string }>;
}) {
  const params = await searchParams;
  const workflow = parseWorkflow(params.workflow);
  const fromTechnicalAdmin = params.from === "technical-admin";
  const result = await getMembershipReviewQueue({ limit: 25 });
  if (result.kind === "permitted") {
    return (
      <main className="min-h-screen bg-[#f7f8f4] px-4 py-8 sm:px-8">
        <div className="mx-auto max-w-5xl">
          <ReviewQueue
            initialPage={result.value}
            workflow={workflow}
            fromTechnicalAdmin={fromTechnicalAdmin}
          />
        </div>
      </main>
    );
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f8f4] px-4 py-8">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-2xl font-bold text-emerald-950">Review access unavailable</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Sign in with an authorized parish reviewer account. If you believe your access should be
          active, contact the project administrator.
        </p>
        <Link
          href="/applicant/sign-in"
          className="mt-5 inline-flex rounded-md bg-emerald-950 px-4 py-3 text-sm font-semibold text-white"
        >
          Sign in
        </Link>
      </section>
    </main>
  );
}
