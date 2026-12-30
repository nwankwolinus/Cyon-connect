"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ParishCyonBrand } from "@/components/branding/parish-cyon-brand";

type PlatformNavigationProps = {
  readonly showAttendanceManagement?: boolean;
};

const links = [
  { label: "Home", href: "/", key: "home" },
  { label: "Community", href: "/#community", key: "community" },
  { label: "Events", href: "/#activities", key: "events" },
  { label: "Attendance", href: "/attendance", key: "attendance" },
  { label: "Profile", href: "/applicant", key: "profile" },
] as const;

export function PlatformNavigation({ showAttendanceManagement = false }: PlatformNavigationProps) {
  const pathname = usePathname();
  const [hash, setHash] = useState("");

  useEffect(() => {
    const updateHash = () => setHash(window.location.hash);
    updateHash();
    window.addEventListener("hashchange", updateHash);
    return () => window.removeEventListener("hashchange", updateHash);
  }, []);

  const activeKey =
    pathname === "/"
      ? hash === "#community"
        ? "community"
        : hash === "#activities"
          ? "events"
          : "home"
      : pathname.startsWith("/attendance/manage")
        ? "management"
        : pathname.startsWith("/attendance")
          ? "attendance"
          : pathname.startsWith("/applicant")
            ? "profile"
            : "";

  return (
    <header className="border-b border-slate-200/80 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 sm:px-8 lg:flex-row lg:items-center lg:justify-between">
        <Link
          href="/"
          aria-label="CYON Connect home"
          className="w-fit rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-800"
        >
          <ParishCyonBrand />
        </Link>
        <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {links.map((link) => {
            const active = activeKey === link.key;
            return (
              <Link
                key={link.key}
                href={link.href}
                onClick={() =>
                  setHash(link.href.includes("#") ? link.href.slice(link.href.indexOf("#")) : "")
                }
                aria-current={active ? "page" : undefined}
                className={`rounded-xl px-3 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 ${
                  active ? "bg-emerald-950 text-white" : "text-emerald-950 hover:bg-emerald-50"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
          {showAttendanceManagement ? (
            <Link
              href="/attendance/manage"
              aria-current={activeKey === "management" ? "page" : undefined}
              className={`rounded-xl px-3 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 ${
                activeKey === "management"
                  ? "bg-emerald-950 text-white"
                  : "text-emerald-950 hover:bg-emerald-50"
              }`}
            >
              Attendance Management
            </Link>
          ) : null}
        </nav>
      </div>
    </header>
  );
}
