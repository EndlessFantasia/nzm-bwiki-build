"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { resolveIcpFiling } from "@/lib/icp-filing";

const subscribe = () => () => {};
const getSnapshot = () => resolveIcpFiling(
  window.location.hostname,
  process.env.NEXT_PUBLIC_SITE_MODE ?? "auto",
  process.env.NODE_ENV === "development",
);
const getServerSnapshot = () => null;

// Native nzwl .bz-bar appearance, restricted to the local BWIKI preview.
// The source homepage and its tool use the measured footer height, rather
// than being covered by a fixed regulatory bar.
const bwikiFooterCss = `
[data-bwiki-preview-filing] {
  position: fixed;
  left: var(--nzm-host-sidebar-width, 0px);
  right: 0;
  bottom: 0;
  z-index: 1600;
  box-sizing: border-box;
  min-height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 2px 18px;
  padding: 4px 14px;
  background: rgba(5,8,15,.94);
  border-top: 1px solid rgba(63,211,255,.12);
  font: 11px/1.3 sans-serif;
  color: #5f7292;
  letter-spacing: .3px;
  text-align: center;
}
[data-bwiki-preview-filing] span,
[data-bwiki-preview-filing] a { white-space: nowrap; }
[data-bwiki-preview-filing] a {
  color: #5f7292;
  text-decoration: none;
  transition: color .15s;
}
[data-bwiki-preview-filing] a:hover { color: #7de3ff; }
[data-bwiki-preview-filing] .bwiki-preview-logo {
  display: inline-flex;
  align-items: center;
  opacity: .5;
  transition: opacity .15s;
}
[data-bwiki-preview-filing] .bwiki-preview-logo:hover { opacity: .95; }
[data-bwiki-preview-filing] .bwiki-preview-logo img {
  display: block;
  height: 16px;
  width: auto;
}
html:has([data-bwiki-preview-filing]) [data-nzm-root] .home-page {
  height: calc(100dvh - var(--site-header-height, 56px) - var(--nzm-bwiki-footer-height, 26px)) !important;
}
html:has([data-bwiki-preview-filing]) [data-nzm-root] div.fixed.z-50[style*="bottom:"] {
  translate: 0 calc(-1 * var(--nzm-bwiki-footer-height, 26px));
}
@media(max-width:860px) {
  [data-bwiki-preview-filing] {
    gap: 2px 10px;
    font-size: 10px;
    padding: 3px 8px;
  }
  [data-bwiki-preview-filing] .bwiki-preview-logo img { height: 12px; }
  [data-bwiki-preview-filing] > span,
  [data-bwiki-preview-filing] > a { max-width: 100%; overflow-wrap: anywhere; }
}
@media(max-width:360px) {
  [data-bwiki-preview-filing] > span,
  [data-bwiki-preview-filing] > a { white-space: normal; }
}
`;

export function IcpFilingNotice() {
  const filing = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [logoFailed, setLogoFailed] = useState(false);
  const previewFooter = useRef<HTMLElement>(null);
  useEffect(() => {
    if (filing?.kind !== "bwiki-preview" || !previewFooter.current) return;
    const element = previewFooter.current;
    const root = document.documentElement;
    const name = "--nzm-bwiki-footer-height";
    const previous = root.style.getPropertyValue(name);
    const measure = () => root.style.setProperty(name, `${Math.ceil(element.getBoundingClientRect().height)}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      if (previous) root.style.setProperty(name, previous);
      else root.style.removeProperty(name);
    };
  }, [filing]);
  if (!filing) return null;

  if (filing.kind === "bwiki-preview") {
    return createPortal(
      <><style>{bwikiFooterCss}</style><footer data-bwiki-preview-filing="" ref={previewFooter}>
        <a href={filing.logo.href} target="_blank" rel="noopener noreferrer" title="bilibili" className="bwiki-preview-logo">
          {!logoFailed ? <img src={filing.logo.src} alt={filing.logo.label} onError={() => setLogoFailed(true)} /> : <span>{filing.logo.label}</span>}
        </a>
        <span>{filing.company}</span>
        <span>{filing.registrations}</span>
        <a href={filing.icp.href} target="_blank" rel="noopener noreferrer">{filing.icp.label}</a>
        <a href={filing.police.href} target="_blank" rel="noopener noreferrer">{filing.police.label}</a>
      </footer></>,
      document.body,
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
