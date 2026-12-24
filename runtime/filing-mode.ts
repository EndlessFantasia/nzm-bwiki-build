// Source-compatible shared helper; also shipped in patches/source-icp-mode.patch.
const filingHref = "https://beian.miit.gov.cn/";
const primaryFiling = Object.freeze({ kind: "primary" as const, label: "ICP备案号：闽ICP备2024059713号-8", href: filingHref });
// From the public native nzwl footer, not the primary NZM Wiki's registration.
// Actual BWIKI pages already provide their own native regulatory footer;
// this data is exclusively for the local, offline-shell BWIKI preview.
const bwikiFiling = Object.freeze({
  kind: "bwiki-preview" as const,
  company: "芜湖享游网络技术有限公司 © 2009-2026 BILIBILI ALL RIGHTS RESERVED.",
  registrations: "皖网文[2023]1840-026号 · 皖B2-20180007-2",
  icp: Object.freeze({ label: "皖ICP证：皖B2-20180007", href: filingHref }),
  police: Object.freeze({ label: "沪公网安备 31011002002714号", href: "https://beian.mps.gov.cn/#/query/webSearch?code=31011002002714" }),
  logo: Object.freeze({ label: "BILIBILI", href: "https://www.bilibili.com", src: "https://static.biligame.net/common/images/bilibili-logo-game.png" }),
});

// A single layout definition for the source component and the local preview's
// server-rendered, preloaded footer. Tailwind discovers these class strings
// through the clean source @source "../lib" input.
export const bwikiFilingLayout = Object.freeze({
  footer: "absolute bottom-2 left-1/2 flex -translate-x-1/2 flex-col items-center gap-y-0.5 text-center text-[11px] leading-[12px] text-zinc-500 [--bwiki-filing-clearance:2rem] lg:[--bwiki-filing-clearance:6rem]",
  width: "min(calc(100dvw - var(--site-sidebar-width, 0px) - var(--bwiki-filing-clearance, 2rem)), 75rem)",
  companyRow: "flex w-fit max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-0.5 sm:gap-x-3",
  logo: "inline-flex shrink-0 items-center opacity-60 transition-opacity hover:opacity-100",
  logoImage: "h-3 w-auto",
  company: "min-w-0 flex-[1_1_12rem]",
  registrationsRow: "flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-0.5",
  registrations: "max-w-full",
  link: "max-w-full whitespace-nowrap transition-colors hover:text-zinc-300",
});

export function resolveIcpFiling(hostname: string, mode: string = "auto", development = false) {
  const host = hostname.toLowerCase();
  const loopback = host === "localhost" || host === "127.0.0.1";
  if (host === "nzm-wiki.com") return primaryFiling;
  if (host === "github.io" || host.endsWith(".github.io")) return null;
  if (host === "wiki.biligame.com") return null;
  if (mode === "bwiki" && loopback) return bwikiFiling;
  if (mode === "auto" && development && loopback) return primaryFiling;
  return null;
}
