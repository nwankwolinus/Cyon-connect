import React from "react";

export default function TechnicalDirectorWorkspaceLoading() {
  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f8f4] px-4 py-8" aria-busy="true">
      <div
        role="status"
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm"
      >
        <p className="text-xs font-bold uppercase tracking-[0.15em] text-emerald-800">
          Technical Director Workspace
        </p>
        <p className="mt-3 text-sm font-medium text-slate-700">
          Verifying your Technical Director appointment...
        </p>
      </div>
    </main>
  );
}
