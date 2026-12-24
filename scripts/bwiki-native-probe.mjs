import { BwikiApiClient } from './bwiki-api.mjs';
import { canonicalWikiText } from './bwiki-wikitext.mjs';

// Independently addressable compatibility probe. No existing site pages,
// Widget:NZM, Common.js or Common.css are edited by this test.
const EXPECTED_USER = '3494356482787443';
const BASE = 'MediaWiki:NZM/Sandbox/ProbeV1';
const raw = (title, mime) => '/nzwl/index.php?title=' + encodeURIComponent(title) + '&action=raw&ctype=' + encodeURIComponent(mime);
const marker = 'NZM-NATIVE-PROBE-V1';
const dependency = `${BASE}-Dependency.js`;
const entry = `${BASE}-Runtime.js`;
const data = `${BASE}-Data.json`;
const css = `${BASE}-Style.css`;
const widget = 'Widget:NZM-SandboxProbe';
const page = 'NZM-Sandbox/Probe';
const files = [
  { title: dependency, contentModel: 'javascript', text: `export const version=${JSON.stringify(marker)};\n` },
  { title: data, contentModel: 'json', text: JSON.stringify({ version: marker, value: 42 }) + '\n' },
  { title: css, contentModel: 'css', text: '.nzm-native-probe[data-ready="true"] { border: 1px solid #258a59; padding: 8px; }\n' },
  { title: entry, contentModel: 'javascript', text: `import { version } from ${JSON.stringify(raw(dependency,'text/javascript'))};\n`+
    `const root=document.getElementById('nzm-native-probe');\n`+
    `if(root){const link=document.createElement('link');link.rel='stylesheet';link.href=${JSON.stringify(raw(css,'text/css'))};document.head.appendChild(link);\n`+
    `const response=await fetch(${JSON.stringify(raw(data,'application/json'))},{credentials:'omit'});\n`+
    `if(!response.ok)throw new Error('Probe data unavailable');const result=await response.json();if(result.version!==version)throw new Error('Probe version mismatch');\n`+
    `root.textContent='原生资源测试 '+version+' / '+result.value;root.dataset.ready='true';const button=document.createElement('button');button.type='button';button.textContent='交互测试';button.addEventListener('click',()=>{root.dataset.clicked='true';button.textContent='交互正常'});root.appendChild(button)}\n` },
  { title: widget, contentModel: 'wikitext', text: '<div id="nzm-native-probe" class="nzm-native-probe">NZM Wiki 原生模块兼容性测试（仅测试页）</div>\n<script type="module" src="'+raw(entry,'text/javascript').replaceAll('&','&amp;')+'"></script>\n' },
  { title: page, contentModel: 'wikitext', text: '{{#widget:NZM-SandboxProbe}}\n\n来源：[https://nzm-wiki.com/ 逆战未来维基（nzm-wiki）]\n' }
].map(file => ({ ...file, text: canonicalWikiText(file.text) }));

async function main() {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.CI !== 'true' || process.env.GITHUB_REF !== 'refs/heads/main' || process.env.BWIKI_PROTECTED_DEPLOY !== '1') throw new Error('Protected main deployment only');
  const session = process.env.BWIKI_SESSDATA;
  if (!session) throw new Error('BWIKI_SESSDATA is not configured');
  // Session remains in memory, only sent to the fixed BWIKI API endpoint via
  // the client. Nothing in this script logs credentials, headers or API bodies.
  const api = new BwikiApiClient({ cookie: 'SESSDATA=' + session, expectedUser: EXPECTED_USER, allowWrite: true, minIntervalMs: 1800 });
  const identity = await api.authenticate();
  for (const right of ['edit','createpage','editinterface','editwidgets']) if (!identity.rights.includes(right)) throw new Error('Required BWIKI permission is not available');
  console.log('Verified intended BWIKI account and sandbox editing permissions.');
  // Read all baselines before touching the site. Independent probe names are
  // create-only except for exact byte-identical idempotent repeats.
  const baselines = new Map();
  for (const file of files) {
    const baseline = await api.readPage(file.title);
    if (baseline.title !== file.title || (baseline.exists && baseline.text !== file.text)) throw new Error('Sandbox title already occupied or canonicalization mismatch: ' + file.title);
    baselines.set(file.title,baseline);
  }
  for (const file of files) {
    const result = await api.editPage({ ...file,baseline:baselines.get(file.title),summary:'NZM Wiki 独立原生模块兼容性测试' });
    console.log(result.status + ': ' + file.title + ' revision ' + result.revId);
  }
  console.log('Probe staged: https://wiki.biligame.com/nzwl/NZM-Sandbox/Probe');
  console.log('No production route or existing interface page was modified.');
}
main().catch(error => { console.error(error instanceof Error ? error.message : 'BWIKI probe failed'); process.exitCode=1; });
