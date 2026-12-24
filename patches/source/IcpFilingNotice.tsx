"use client";

import { useState, useSyncExternalStore } from "react";
import { resolveIcpFiling } from "@/lib/icp-filing";

const subscribe = () => () => {};
const getSnapshot = () => resolveIcpFiling(
  window.location.hostname,
  process.env.NEXT_PUBLIC_SITE_MODE ?? "auto",
  process.env.NODE_ENV === "development",
);
const getServerSnapshot = () => null;

export function IcpFilingNotice() {
  const filing = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [logoFailed, setLogoFailed] = useState(false);
  if (!filing) return null;

  if (filing.kind === "bwiki-preview") {
    return (
      <footer
        data-bwiki-preview-filing=""
        className="absolute bottom-2 left-1/2 flex -translate-x-1/2 flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-center text-[9px] leading-[1.3] text-zinc-500 [--home-bwiki-footer-clearance:2rem] sm:gap-x-3 sm:text-[11px] lg:[--home-bwiki-footer-clearance:6rem]"
        style={{ width: "min(calc(100dvw - var(--site-sidebar-width, 0px) - var(--home-bwiki-footer-clearance, 2rem)), 75rem)" }}
      >
        <a href={filing.logo.href} target="_blank" rel="noopener noreferrer" title="bilibili" className="inline-flex items-center opacity-50 transition-opacity hover:opacity-95">
          {!logoFailed ? <img src={filing.logo.src} alt={filing.logo.label} className="h-3 w-auto sm:h-4" onError={() => setLogoFailed(true)} /> : <span>{filing.logo.label}</span>}
        </a>
        <span className="whitespace-normal">{filing.company}</span>
        <span className="whitespace-nowrap">{filing.registrations}</span>
        <a href={filing.icp.href} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap transition-colors hover:text-zinc-300">{filing.icp.label}</a>
        <a href={filing.police.href} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap transition-colors hover:text-zinc-300">{filing.police.label}</a>
      </footer>
    );
  }

  return (
    <footer className="absolute inset-x-0 bottom-2 text-center text-xs text-zinc-500">
      <a
        href={filing.href}
        target="_blank"
        rel="noopener noreferrer"
        className="transition-colors hover:text-zinc-300"
      >
        {filing.label}
      </a>
    </footer>
  );
}
