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
