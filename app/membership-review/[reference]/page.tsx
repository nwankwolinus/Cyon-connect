import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getMembershipReviewApplicationDetail } from "@/modules/membership-review/composition";
import { ReviewApplicationDetailView } from "@/modules/membership-review/presentation/review-application-detail";

export const dynamic = "force-dynamic";

export default async function MembershipReviewApplicationPage({
  params,
}: {
  readonly params: Promise<{ readonly reference: string }>;
}) {
  const { reference } = await params;
  const result = await getMembershipReviewApplicationDetail(reference);
  if (result.kind === "permitted") {
    return (
      <main className="min-h-screen bg-[#f7f8f4] px-4 py-8 sm:px-8">
        <ReviewApplicationDetailView detail={result.value} />
      </main>
    );
  }
  if (result.kind === "unauthenticated") redirect("/applicant/sign-in");
  if (result.kind === "denied" || result.kind === "invalid") notFound();

  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f8f4] px-4 py-8">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-2xl font-bold text-emerald-950">Application detail unavailable</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">Please retry later.</p>
        <Link
          href="/membership-review"
          className="mt-5 inline-flex rounded-md bg-emerald-950 px-4 py-3 text-sm font-semibold text-white"
        >
          Return to review queue
        </Link>
      </section>
    </main>
  );
}
