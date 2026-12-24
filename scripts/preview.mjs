import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import net from "node:net";
import { createHash } from "node:crypto";
import { createPreviewHost } from "./preview-host.mjs";

// Reuse the actual bwiki-cli local preview, without calling loadConfig,
// constructing a BwikiClient, reading credentials, or contacting BWIKI.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliRepo = process.env.NZM_BWIKI_CLI_REPO ?? "D:\\Workspace\\bwiki-cli";
const cliRevision = "9c042c410b39aa0f7cd5a835682f7f3823d02096";
const cliDir = path.join(root, ".cache", "preview-cli");
const dist = path.resolve(root, process.env.NZM_PREVIEW_DIST ?? "dist");
const manifestPath = path.join(dist, "release.json");
const publicDir = fs.existsSync(path.join(dist, "public"))
  ? path.join(dist, "public") : path.join(root, ".cache", "source", "public");

const ts = createRequire(path.join(cliRepo, "package.json"))("typescript");
fs.mkdirSync(cliDir, { recursive: true });
function readTracked(file) {
  return execFileSync("git", ["-C", cliRepo, "show", `${cliRevision}:src/${file}`], { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 });
}
function replaceChecked(source, from, to) {
  if (!source.includes(from)) throw new Error("Pinned CLI source does not match preview adapter: " + from);
  return source.replace(from, to);
}
for (const file of ["preview.ts", "workspace.ts", "diff.ts"]) {
  let source = readTracked(file);
  if (file === "preview.ts") {
    source = replaceChecked(source, 'const MIME_MAP: Record<string, string> = {',
      'const MIME_MAP: Record<string, string> = { ".mjs":"text/javascript; charset=utf-8", ".woff2":"font/woff2", ".woff":"font/woff", ".ttf":"font/ttf",');
    source = replaceChecked(source, 'const server = http.createServer(async (req, res) => {',
      'const server = http.createServer(async (req, res) => {\n    res.setHeader("Content-Security-Policy", "default-src \'self\' data: blob:; script-src \'self\' \'unsafe-inline\'; style-src \'self\' \'unsafe-inline\'; connect-src \'self\'; img-src \'self\' data: blob: https://static.biligame.net; font-src \'self\' data:; frame-src \'self\'; worker-src \'self\' blob:; object-src \'none\'");');
    // Permit only local generated/static resources, not user workspace files.
    const assetCondition = 'url.pathname.startsWith("/bwiki/") ||';
    source = replaceChecked(source, 'const sitePrefix = `/${cfg.site}/`;',
      'const sitePrefix = `/${cfg.site}/`;\n      if (url.pathname === "/favicon.ico") { res.writeHead(204); res.end(); return; }\n      if (url.pathname === "/site") { res.writeHead(302,{Location:"/view?title="+encodeURIComponent("首页")}); res.end(); return; }');
    source = replaceChecked(source, assetCondition,
      'url.pathname.startsWith("/assets/") || url.pathname.startsWith("/data/") || url.pathname.startsWith("/public/") || url.pathname === "/release.json" || url.pathname === "/weapon-stats.json" || ' + assetCondition);
    source = replaceChecked(source, '<link rel="stylesheet" href="/__common__.css" id="common-css" />',
      '<link rel="stylesheet" href="/__common__.css" id="common-css" />\n  <link rel="stylesheet" href="/assets/site.css" />');
    // Permit every path in the isolated public directory after a normal
    // preview endpoint lookup, including font and miscellaneous media assets.
    const last404 = '      res.writeHead(404);\n      res.end("Not found");\n    } catch';
    source = replaceChecked(source, last404, `      if (req.method === "GET") {
        const roots = [cfg.staticOutDir, cfg.staticPublicDir].filter(Boolean);
        const rel = decodeURIComponent(url.pathname.slice(1));
        for (const root of roots) {
          const candidate = path.resolve(root, rel);
          if (candidate.startsWith(path.resolve(root) + path.sep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
            const ext = path.extname(candidate).toLowerCase();
            const extraMime = { ".mjs":"text/javascript; charset=utf-8", ".json":"application/json; charset=utf-8", ".woff2":"font/woff2", ".svg":"image/svg+xml" };
            res.writeHead(200, {"Content-Type":extraMime[ext] ?? MIME_MAP[ext] ?? "application/octet-stream", "Cache-Control":"no-cache"});
            fs.createReadStream(candidate).pipe(res);
            return;
          }
        }
      }
${last404}`);
    // No upstream redirects inside the local preview.
    source = source.replace('res.writeHead(302, { Location: `https://wiki.biligame.com${url.pathname}${url.search}` });', 'res.writeHead(404);');
  }
  const result = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022, verbatimModuleSyntax: false } });
  fs.writeFileSync(path.join(cliDir, file.replace(/\.ts$/, ".mjs")), result.outputText.replace(/from "(\.\/[^"]+)\.js"/g, 'from "$1.mjs"'));
}
const { WorkspaceManager } = await import(pathToFileURL(path.join(cliDir, "workspace.mjs")));
const { startPreviewServer } = await import(pathToFileURL(path.join(cliDir, "preview.mjs")));
const manifestBytes = fs.readFileSync(manifestPath);
const manifest = JSON.parse(manifestBytes.toString("utf8"));
const routes = manifest.routes;
if (!Array.isArray(routes) || !routes.length) throw new Error("No routes in dist/release.json");
const workspace = path.join(root, ".cache", "preview-workspace",
  (String(manifest.version).replace(/[^a-zA-Z0-9._-]/g, "_") || "unknown") + "-" + createHash("sha256").update(manifestBytes).digest("hex").slice(0, 10));
const ws = new WorkspaceManager(workspace, "nzwl");
ws.ensureDirs();
const entries = new Map();
for (const route of routes) {
  if (!route.path || !route.title) throw new Error("Route is missing path or title");
  if (entries.has(route.title)) throw new Error("Duplicate native BWIKI title: " + route.title);
  const {absPath,relPath} = ws.getPageAbsPath(route.title);
  if (!absPath.startsWith(path.resolve(ws.pagesDir) + path.sep)) throw new Error("Unsafe route title");
  fs.mkdirSync(path.dirname(absPath), {recursive:true});
  const generatedPage = path.resolve(dist, "bwiki-workspace", "pages", relPath);
  if (generatedPage.startsWith(path.join(dist,"bwiki-workspace","pages") + path.sep) && fs.existsSync(generatedPage)) {
    fs.copyFileSync(generatedPage, absPath);
  } else {
    fs.writeFileSync(absPath, `{{#widget:NZM|route=${route.path}}}\n`, "utf8");
  }
  entries.set(route.title, route);
}
const common = ws.getPageAbsPath("MediaWiki:Common.css").absPath;
fs.mkdirSync(path.dirname(common), {recursive:true});
fs.writeFileSync(common, "/* Local BWIKI shell, generated preview only. No upstream parse. */\n", "utf8");
const esc = (value) => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const urlFor = (value) => "/" + String(value).replace(/^\/+/, "");
const jsString = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");
const runtime = urlFor(typeof manifest.runtime === "string" ? manifest.runtime : manifest.runtime?.path ?? "/assets/runtime.js");
const host = createPreviewHost(manifest,dist);
const renderRoute = (route) => {
  const data = urlFor(route.data);
  return `<div class="mw-parser-output">${host(route,`<div id="nzm-root" class="nzm-widget" data-nzm-root data-nzm-route="${esc(route.path)}" data-route="${esc(route.path)}" data-nzm-data="${esc(data)}"></div>`)}</div>
<script>window.__NZM_PREVIEW__=${jsString({route:route.path,manifestUrl:"/release.json",data})};window.__NZM_BWIKI__=${jsString({preview:true,route:route.path,assetBase:""})}</script>
<script type="module" src="${esc(runtime)}"></script>`;
};
const offlineClient = Object.freeze({
  async parseWikitext(title) {
    const route = entries.get(title);
    return {title,html:route ? renderRoute(route) : "<p>Offline preview: generated page unavailable.</p>",warnings:[],categories:[],templates:[]};
  },
  async getPage() { throw new Error("Upstream disabled in offline preview"); },
});
const requestedPort = Number(process.env.NZM_PREVIEW_PORT ?? 4327);
if (!Number.isInteger(requestedPort) || requestedPort < 1024 || requestedPort > 65525) throw new Error("Invalid preview port");
async function available(port) {
  return new Promise(resolve => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });
}
let port = requestedPort;
while (!(await available(port))) {
  if (++port > requestedPort + 10) throw new Error("No available loopback preview port");
}
await startPreviewServer({
  site:"nzwl",apiUrl:"http://127.0.0.1:0/disabled",siteBaseUrl:"http://127.0.0.1:"+port,
  workspaceDir:workspace,readDelayMs:0,writeDelayMs:0,previewPort:port,
  staticOutDir:dist,staticPublicDir:publicDir,userAgent:"NZM offline preview",auth:{mode:"anonymous",source:"disabled"}
}, offlineClient, ws, {port});
console.log(`NZM ${manifest.version}: ${routes.length} generated routes, offline BWIKI preview http://127.0.0.1:${port}/`);
