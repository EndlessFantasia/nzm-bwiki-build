"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { bwikiFilingLayout, resolveIcpFiling } from "@/lib/icp-filing";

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
  const staticSlot = useRef<HTMLDivElement>(null);
  const staticFooter = filing?.kind === "bwiki-preview" && typeof document !== "undefined"
    ? document.querySelector<HTMLElement>("[data-bwiki-static-filing]")
    : null;
  // The local host has preloaded this exact DOM instance before any runtime
  // requests. Move it to the original Home child position in the initial
  // layout effect, before painting. It retains the same links and logo.
  useLayoutEffect(() => {
    const slot = staticSlot.current;
    if (!slot || !staticFooter) return;
    const parking = staticFooter.parentElement;
    slot.appendChild(staticFooter);
    staticFooter.dataset.bwikiMounted = "";
    return () => {
      delete staticFooter.dataset.bwikiMounted;
      if (parking?.isConnected) parking.appendChild(staticFooter);
    };
  }, [staticFooter]);
  if (!filing) return null;

  if (filing.kind === "bwiki-preview") {
    if (staticFooter) return <div ref={staticSlot} data-bwiki-filing-slot="" style={{ display: "contents" }} />;
    return (
      <footer
        data-bwiki-preview-filing=""
        className={bwikiFilingLayout.footer}
        style={{ width: bwikiFilingLayout.width }}
      >
        <div className={bwikiFilingLayout.companyRow}>
          <a href={filing.logo.href} target="_blank" rel="noopener noreferrer" title="bilibili" className={bwikiFilingLayout.logo}>
            {!logoFailed
              ? <img src={filing.logo.src} alt={filing.logo.label} width={196} height={50} className={bwikiFilingLayout.logoImage} onError={() => setLogoFailed(true)} />
              : <span>{filing.logo.label}</span>}
          </a>
          <span className={bwikiFilingLayout.company}>{filing.company}</span>
        </div>
        <div className={bwikiFilingLayout.registrationsRow}>
          <span className={bwikiFilingLayout.registrations}>{filing.registrations}</span>
          <a href={filing.icp.href} target="_blank" rel="noopener noreferrer" className={bwikiFilingLayout.link}>{filing.icp.label}</a>
          <a href={filing.police.href} target="_blank" rel="noopener noreferrer" className={bwikiFilingLayout.link}>{filing.police.label}</a>
        </div>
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
