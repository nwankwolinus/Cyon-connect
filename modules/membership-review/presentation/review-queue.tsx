"use client";

import * as React from "react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { ReviewQueueItem, ReviewQueuePage } from "../application/review-contracts";
import { rememberQueuePageCursor } from "./queue-cursor";

type QueueResponse = ReviewQueuePage;
export type ReviewQueueWorkflow = "queue" | "details" | "approve" | "reject";

export function ReviewQueue({
  initialPage,
  workflow = "queue",
  fromTechnicalAdmin = false,
  returnHref,
  returnLabel,
}: {
  readonly initialPage: QueueResponse;
  readonly workflow?: ReviewQueueWorkflow;
  readonly fromTechnicalAdmin?: boolean;
  readonly returnHref?: string;
  readonly returnLabel?: string;
}) {
  const [page, setPage] = useState(initialPage);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [cursorHistory, setCursorHistory] = useState<(string | null)[]>([null]);
  const [pageIndex, setPageIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(nextCursor: string | null, nextIndex: number, resetHistory = false) {
    setBusy(true);
    setError("");
    const params = new URLSearchParams({ limit: "25" });
    if (status) params.set("status", status);
    if (search.trim()) params.set("search", search.trim());
    if (nextCursor) params.set("cursor", nextCursor);
    try {
      const response = await fetch(`/api/membership-review?${params}`, {
        cache: "no-store",
        headers: { accept: "application/json" },
      });
      if (!response.ok) throw new Error("queue_unavailable");
      const result = (await response.json()) as QueueResponse;
      setPage(result);
      setPageIndex(nextIndex);
      if (resetHistory) setCursorHistory([null]);
      else setCursorHistory((history) => rememberQueuePageCursor(history, nextIndex, nextCursor));
    } catch {
      setError("The review queue could not be loaded. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  function searchQueue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void load(null, 0, true);
  }

  const heading = {
    queue: "Membership Application Queue",
    details: "Membership application details",
    approve: "Membership approval workflow",
    reject: "Membership rejection workflow",
  }[workflow];
  const purpose = {
    queue: "Review submitted applications within your authorized parish scope.",
    details: "Open the actual submitted application details permitted by your review authority.",
    approve: "Review an eligible application and use the existing approval workflow.",
    reject: "Review an application and submit a decision with the required rejection reason.",
  }[workflow];
  const backLink =
    returnHref && returnLabel
      ? { href: returnHref, label: returnLabel }
      : fromTechnicalAdmin
        ? {
            href: "/technical-director/governance",
            label: "Return to Technical Admin Governance",
          }
        : {
            href: "/applicant",
            label: "Back to Applicant Portal",
          };

  return (
    <section aria-labelledby="review-queue-heading" aria-busy={busy} className="space-y-6">
      <header className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.15em] text-amber-800">
              Parish staff
            </p>
            <h1
              id="review-queue-heading"
              className="mt-2 text-2xl font-bold text-emerald-950 sm:text-3xl"
            >
              {heading}
            </h1>
          </div>
          <Link
            href={backLink.href}
            className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl border border-emerald-900/20 px-4 py-2 text-sm font-semibold text-emerald-950 hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900"
          >
            ← {backLink.label}
          </Link>
        </div>
        <p className="max-w-2xl text-sm leading-6 text-slate-600">
          {purpose} Review access is limited to your current parish permissions; personal details
          are shown only where your assigned review projection allows them.
        </p>
      </header>

      <form
        onSubmit={searchQueue}
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-[1fr_12rem_auto]"
      >
        <label className="text-sm font-medium text-slate-800">
          Search by applicant name or application reference
          <input
            aria-label="Search applicant name or application reference"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={100}
            disabled={busy}
            className="mt-1 block min-h-11 w-full rounded-md border border-slate-300 px-3 text-sm"
          />
        </label>
        <label className="text-sm font-medium text-slate-800">
          Status
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            disabled={busy}
            className="mt-1 block min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="">All reviewable statuses</option>
            <option value="submitted">Submitted</option>
            <option value="under_review">Under review</option>
            <option value="on_hold">On hold</option>
          </select>
        </label>
        <button
          type="submit"
          disabled={busy}
          className="min-h-11 self-end rounded-md bg-emerald-950 px-5 text-sm font-semibold text-white disabled:opacity-60"
        >
          {busy ? "Loading…" : "Apply filters"}
        </button>
      </form>

      {error ? (
        <p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-900">
          {error}
          <button
            type="button"
            onClick={() => void load(null, 0, true)}
            className="ml-3 min-h-10 rounded-md border border-rose-300 px-3 font-semibold underline underline-offset-2"
          >
            Retry
          </button>
        </p>
      ) : null}
      {busy ? (
        <p role="status" className="text-sm text-slate-600">
          Loading applications…
        </p>
      ) : null}

      {!busy && !error && page.items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <h2 className="text-lg font-semibold text-slate-900">
            {search.trim() || status
              ? "No applications match these filters"
              : "No applications currently require review"}
          </h2>
          {search.trim() || status ? (
            <p className="mt-2 text-sm text-slate-600">
              Change or clear the search and status filters.
            </p>
          ) : null}
        </div>
      ) : !busy && !error ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <ul className="divide-y divide-slate-200" aria-busy={busy}>
            {page.items.map((item) => (
              <QueueRow
                key={item.applicationReference}
                item={item}
                workflow={workflow}
                fromTechnicalAdmin={fromTechnicalAdmin}
              />
            ))}
          </ul>
        </div>
      ) : null}

      <nav aria-label="Review queue pages" className="flex items-center justify-between">
        <button
          type="button"
          disabled={busy || !!error || pageIndex === 0}
          onClick={() => void load(cursorHistory[pageIndex - 1] ?? null, pageIndex - 1)}
          className="min-h-10 rounded-md border border-slate-300 px-4 text-sm font-medium disabled:opacity-50"
        >
          Previous
        </button>
        <span className="text-sm text-slate-600" aria-current="page">
          Page {pageIndex + 1}
        </span>
        <button
          type="button"
          disabled={busy || !!error || !page.nextCursor}
          onClick={() => page.nextCursor && void load(page.nextCursor, pageIndex + 1)}
          className="min-h-10 rounded-md border border-slate-300 px-4 text-sm font-medium disabled:opacity-50"
        >
          Next
        </button>
      </nav>
    </section>
  );
}

function QueueRow({
  item,
  workflow,
  fromTechnicalAdmin,
}: {
  readonly item: ReviewQueueItem;
  readonly workflow: ReviewQueueWorkflow;
  readonly fromTechnicalAdmin: boolean;
}) {
  const params = new URLSearchParams();
  if (workflow === "approve" || workflow === "reject") params.set("action", workflow);
  if (fromTechnicalAdmin) params.set("from", "technical-admin");
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  return (
    <li className="grid gap-2 p-4 sm:grid-cols-[1fr_auto] sm:items-center sm:px-6">
      <div>
        <h2 className="font-semibold text-slate-950">
          {item.applicantName || "Applicant name unavailable"}
        </h2>
        <p className="mt-1 break-all text-xs text-slate-600">
          Reference: {item.applicationReference}
        </p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
          <StatusBadge status={item.status} />
          <time dateTime={item.submittedAt}>
            Submitted {new Date(item.submittedAt).toLocaleDateString()}
          </time>
          {item.isResubmission ? <span>Resubmission</span> : null}
          {item.screeningOutcome ? (
            <span>Screening: {screeningLabel(item.screeningOutcome)}</span>
          ) : null}
          {item.consentGate ? (
            <span>Eligibility gate: {item.consentGate === "clear" ? "Clear" : "Blocked"}</span>
          ) : null}
        </div>
      </div>
      <Link
        href={`/membership-review/${encodeURIComponent(item.applicationReference)}${suffix}`}
        className="inline-flex min-h-10 items-center justify-center rounded-md bg-emerald-950 px-4 text-sm font-semibold text-white"
      >
        {workflow === "approve"
          ? "Review for approval"
          : workflow === "reject"
            ? "Review for rejection"
            : "View application"}
      </Link>
    </li>
  );
}

function statusLabel(status: ReviewQueueItem["status"]): string {
  switch (status) {
    case "submitted":
      return "Submitted";
    case "under_review":
      return "Under review";
    case "on_hold":
      return "On hold";
  }
}

function StatusBadge({ status }: { readonly status: ReviewQueueItem["status"] }) {
  return (
    <span className="inline-flex min-h-7 items-center rounded-full border border-emerald-800/20 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-950">
      Status: {statusLabel(status)}
    </span>
  );
}

function screeningLabel(value: NonNullable<ReviewQueueItem["screeningOutcome"]>): string {
  switch (value) {
    case "not_duplicate":
      return "No existing member identified";
    case "confirmed_duplicate":
      return "Existing member match confirmed";
    case "inconclusive":
      return "Inconclusive";
  }
}
