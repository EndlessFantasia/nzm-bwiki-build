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
  const fallbackFooter = useRef<HTMLElement>(null);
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
  // Keep the footer at the original source bottom-2 position. Only reserve
  // space if the last visible Home card would actually intersect it. Offset
  // geometry deliberately ignores the source entrance animations.
  useLayoutEffect(() => {
    if (filing?.kind !== "bwiki-preview") return;
    const footer = staticFooter ?? fallbackFooter.current;
    const shell = footer?.closest<HTMLElement>(".home-shell");
    if (!footer || !shell) return;
    const previousPadding = shell.style.paddingBottom;
    let reserved = 0;
    const fit = () => {
      const last = Array.from(shell.querySelectorAll<HTMLElement>(".home-community,.home-shortcuts"))
        .filter(element => element.offsetHeight > 0).at(-1);
      if (!last) return;
      // Padding by twice the required clearance moves a centered flex group
      // only by the necessary amount. Reset the baseline on each resize.
      shell.style.paddingBottom = previousPadding;
      const clearance = footer.offsetTop - last.offsetTop - last.offsetHeight;
      reserved = Math.max(0, Math.ceil((4 - clearance) * 2));
      if (reserved) shell.style.paddingBottom = `${reserved}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(shell);
    observer.observe(footer);
    for (const element of shell.querySelectorAll(".home-community,.home-shortcuts")) observer.observe(element);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
      shell.style.paddingBottom = previousPadding;
    };
  }, [staticFooter, filing?.kind]);
  if (!filing) return null;

  if (filing.kind === "bwiki-preview") {
    if (staticFooter) return <div ref={staticSlot} data-bwiki-filing-slot="" style={{ display: "contents" }} />;
    return (
      <footer
        ref={fallbackFooter}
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
