import assert from "node:assert/strict";
import { resolveIcpFiling } from "../runtime/filing-mode.ts";

const tests = [
  ["nzm-wiki.com", "auto", false, "primary"],
  ["nzm-wiki.com", "bwiki", false, "primary"],
  ["endlessfantasia.github.io", "auto", false, null],
  ["lostlightll.github.io", "bwiki", false, null],
  ["wiki.biligame.com", "bwiki", false, null],
  ["wiki.biligame.com", "auto", false, null],
  ["127.0.0.1", "bwiki", false, "bwiki-preview"],
  ["localhost", "bwiki", true, "bwiki-preview"],
  ["localhost", "auto", true, "primary"],
  ["localhost", "auto", false, null],
  ["example.com", "bwiki", false, null],
];
for (const [host, mode, dev, kind] of tests) {
  const filing = resolveIcpFiling(host, mode, dev);
  assert.equal(filing?.kind ?? null, kind, `${host} ${mode}`);
  if (kind === "primary") {
    assert.equal(filing.label, "ICP备案号：闽ICP备2024059713号-8");
    assert.equal(filing.href, "https://beian.miit.gov.cn/");
  }
}
const preview = resolveIcpFiling("127.0.0.1", "bwiki");
assert.equal(preview.company, "芜湖享游网络技术有限公司 © 2009-2026 BILIBILI ALL RIGHTS RESERVED.");
assert.equal(preview.registrations, "皖网文[2023]1840-026号 · 皖B2-20180007-2");
assert.deepEqual(preview.icp, { label: "皖ICP证：皖B2-20180007", href: "https://beian.miit.gov.cn/" });
assert.deepEqual(preview.police, { label: "沪公网安备 31011002002714号", href: "https://beian.mps.gov.cn/#/query/webSearch?code=31011002002714" });
assert.deepEqual(preview.logo, { label: "BILIBILI", href: "https://www.bilibili.com", src: "https://static.biligame.net/common/images/bilibili-logo-game.png" });
assert.equal(resolveIcpFiling("localhost", "bwiki"), preview);
assert.equal(JSON.stringify(preview).includes("闽ICP"), false);
console.log(`${tests.length} exact hostname/build-mode checks + complete platform footer and official links passed.`);
