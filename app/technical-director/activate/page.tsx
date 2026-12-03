import Link from "next/link";
import { getTechnicalDirectorActivationPage } from "@/modules/td-activation/composition";
import { OwnerActivationPanel } from "@/modules/td-activation/presentation/owner-activation-panel";

export const dynamic = "force-dynamic";

export default async function TechnicalDirectorActivationPage() {
  const { state, disclosure } = await getTechnicalDirectorActivationPage();
  if (state.kind === "permitted") {
    return (
      <main className="min-h-screen bg-[#f7f8f4] px-4 py-10 sm:px-8">
        <div className="mx-auto max-w-4xl">
          <OwnerActivationPanel
            ownerEmail={state.ownerEmail}
            ownerUid={state.ownerUid}
            disclosure={disclosure}
          />
        </div>
      </main>
    );
  }

  const message =
    state.kind === "unauthenticated"
      ? "Sign in with the designated project owner identity to continue."
      : state.kind === "disabled"
        ? "Owner activation is not enabled for this application environment."
        : "This account is not designated to initiate the Technical Director appointment.";
  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f8f4] px-4 py-10">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-2xl font-bold text-emerald-950">Technical Director activation</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">{message}</p>
        {state.kind === "unauthenticated" ? (
          <Link
            href="/applicant/sign-in"
            className="mt-5 inline-flex rounded-lg bg-emerald-900 px-4 py-3 text-sm font-semibold text-white"
          >
            Sign in
          </Link>
        ) : null}
      </section>
    </main>
  );
}
