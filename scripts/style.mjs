import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const root = fileURLToPath(new URL('..', import.meta.url));
const source = path.resolve(process.env.NZM_SOURCE_DIR || path.join(root, '.cache/source'));
const out = path.resolve(process.env.NZM_DIST_DIR || path.join(root, 'dist'));
const req = createRequire(path.join(source, 'package.json'));
const tailwindPath = req.resolve('@tailwindcss/postcss');
const tw = req('@tailwindcss/postcss');
const deps = createRequire(tailwindPath);
const postcss = deps('postcss');
const lightning = deps('lightningcss');
// Split only top-level selectors. Commas in :is(), :where(), attributes,
// quoted strings and escaped CSS utility selectors must remain intact.
function selectors(str) {
  let depth = 0, quote = '', escape = false, start = 0, list = [];
  for (let i=0; i<str.length; i++) {
    const c=str[i];
    if (escape) { escape=false; continue; }
    if (c==='\\') {escape=true; continue;}
    if (quote) {if(c===quote) quote=''; continue;}
    if (c==='"'||c==="'") {quote=c; continue;}
    if(c==='('||c==='[') depth++;
    else if(c===')'||c===']') depth--;
    else if(c===','&&depth===0) {list.push(str.slice(start,i)); start=i+1;}
  }
  list.push(str.slice(start)); return list.map(v=>v.trim()).filter(Boolean);
}
function scopedSelector(selector) {
  const scope='.nzm-widget';
  // Only a document-level selector at the beginning can become the widget
  // boundary. Root-like selectors inside :not()/custom selectors stay scoped.
  const rootish=/^(?::root|:host(?![\w-])|html(?![\w-])|body(?![\w-]))/;
  if(rootish.test(selector)) {
    let result=selector.replace(rootish,scope);
    // html body ... previously referred to the same document content root.
    result=result.replace(/^\.nzm-widget\s+(?:html|body)(?![\w-])/ ,scope);
    return result;
  }
  if(selector==='*') return scope+', '+scope+' *';
  return scope+' '+selector;
}
function scopeCss(css, from) {
  let ast=postcss.parse(css,{from});
  // Lower native CSS nesting *before* applying our scope. Tailwind v4 emits
  // e.g. `.space-y-3 { :where(& > :not(:last-child)) {...} }`. If scoped
  // first, `&` pulls the entire `.nzm-widget` anchor into :where(), making
  // the rule zero-specificity. After layer flattening the scoped preflight's
  // margin/border reset then wins. Prefixing a lowered selector instead keeps
  // the host anchor outside :where() while preserving the utility's intended
  // relative specificity (explicit child margin utilities still win).
  let nested=false;
  ast.walkRules(rule=>{for(let p=rule.parent;p&&p.type!=='root';p=p.parent)if(p.type==='rule'){nested=true;break;}});
  if(nested){
    const lowered=lightning.transform({filename:from,code:Buffer.from(css),minify:false,include:lightning.Features.Nesting}).code.toString('utf8');
    ast=postcss.parse(lowered,{from});
    console.log(`Lowered CSS nesting before widget scoping: ${path.basename(from)}`);
  }
  ast.walkRules(rule=>{
    let parent=rule.parent;
    while(parent && parent.type!=='root') {
      // Preserve nested selectors and @keyframes steps.
      if(parent.type==='rule' || (parent.type==='atrule' && /keyframes$/i.test(parent.name))) return;
      parent=parent.parent;
    }
    rule.selector=selectors(rule.selector).map(scopedSelector).join(', ');
  });
  // MediaWiki skin styles are unlayered. Tailwind's browser cascade layers
  // would make every component utility lose against them regardless of
  // selector specificity. Preserve emitted Tailwind layer order, but expose
  const layers=[]; ast.walkAtRules('layer',rule=>layers.push(rule));
  for(const layer of layers.reverse()) {
    if(layer.nodes) layer.replaceWith(...layer.nodes); else layer.remove();
  }
  return ast;
}
const globals=path.join(source,'app/globals.css');
const input=await fs.readFile(globals,'utf8');
const result=await postcss([tw({base:source,optimize:false})]).process(input,{from:globals,map:false});
const ast=scopeCss(result.css,globals);
// esbuild extracts CSS Modules from real client components into the runtime
// entry and split chunk CSS bundles. Native Wiki does not have Next's automatic
// CSS chunk loader, so include every unique generated CSS bundle explicitly
// without repeating identical rules, and guard against Quirks-mode ASCII
// case-insensitive class collisions (live BWIKI has no <!DOCTYPE html>).
const cssCandidates=[path.join(out,'assets/runtime.css')];
const chunkDir=path.join(out,'assets/chunks');
if(await fs.stat(chunkDir).catch(()=>null)){
  for(const name of (await fs.readdir(chunkDir)).filter(f=>f.endsWith('.css')).sort()){
    cssCandidates.push(path.join(chunkDir,name));
  }
}
const seenCss=new Set();
const seenClasses=new Set();
const lowerToCanonical=new Map();
const moduleChunks=[];
for(const cssFile of cssCandidates){
  if(!await fs.stat(cssFile).catch(()=>null))continue;
  const raw=await fs.readFile(cssFile,'utf8');
  if(!raw.trim()||seenCss.has(raw))continue;
  seenCss.add(raw);
  const classes=[...new Set((raw.match(/\.[A-Za-z_][A-Za-z0-9_-]*/g)||[]).map(c=>c.slice(1)))];
  if(classes.length&&classes.every(c=>seenClasses.has(c)))continue;
  for(const c of classes){
    seenClasses.add(c);
    const lc=c.toLowerCase();
    if(lowerToCanonical.has(lc)&&lowerToCanonical.get(lc)!==c){
      throw new Error(`Quirks-mode case-insensitive CSS Module class collision: .${lowerToCanonical.get(lc)} vs .${c}`);
    }
    lowerToCanonical.set(lc,c);
  }
  moduleChunks.push(scopeCss(raw,cssFile).toString());
}
const modules=moduleChunks.join('\n');
if(modules)console.log(`Shared CSS Modules included (${moduleChunks.length} bundles, ${seenClasses.size} unique classes): ${Buffer.byteLength(modules)} scoped bytes`);
const katexPath=req.resolve('katex/dist/katex.min.css');
const katexDir=path.dirname(katexPath);
const math=scopeCss(await fs.readFile(katexPath,'utf8'),katexPath);
await fs.mkdir(path.join(out,'assets'),{recursive:true});
await fs.cp(path.join(katexDir,'fonts'),path.join(out,'assets/fonts'),{recursive:true});
const geistDir=path.join(root,'runtime/fonts/geist');
await fs.cp(geistDir,path.join(out,'assets/fonts/geist'),{recursive:true});
const geistFaces=await fs.readFile(path.join(geistDir,'faces.css'),'utf8');
const suffix=`
/* Native BWIKI owns page chrome: shared visual tokens remain widget-local. */
.nzm-widget {
 --site-header-height: var(--nzm-host-header-height, 0px);
 --site-sidebar-width: var(--nzm-host-sidebar-width, 0px);
 --font-geist-sans: "Geist", "Geist Fallback";
 --font-geist-mono: "Geist Mono", "Geist Mono Fallback";
 color-scheme: dark;
 min-width: 0;
 max-width: 100%;
 overflow: visible;
 scrollbar-gutter: auto;
 box-sizing: border-box;
 font-family: Arial, Helvetica, sans-serif;
 font-size: 16px;
 line-height: 1.5;
 -webkit-font-smoothing: antialiased;
 -moz-osx-font-smoothing: grayscale;
 scrollbar-width: thin;
 scrollbar-color: var(--scrollbar-thumb) transparent;
 color: var(--foreground);
 background-color: var(--canvas);
}
/* Keep the source's real single-viewport composition on both ordinary desktop
   and mobile displays. Only extremely short embedded panes require scrolling. */
@media (max-height:559px) {
 .nzm-widget:has(.home-page) { height:auto; overflow:visible; }
 .nzm-widget .home-page { height:auto; min-height:calc(100dvh - var(--site-header-height)); overflow:visible; }
}`;
// Redundant custom UI shell CSS scoped strictly to html[data-nzm-app-shell] so
// preview-host.mjs is untouched, while live BWIKI still renders full custom UI
// even if ResourceLoader (MediaWiki:Common.css) is delayed or throttled (514).
const compatRaw=await fs.readFile(path.join(root,'runtime/bwiki-native-compat.css'),'utf8');
const compatFallback=compatRaw
  .replaceAll('html:has(#mw-content-text','html[data-nzm-app-shell]:has(#mw-content-text')
  .replace(/(^|[\n,{]\s*)body:has\(#mw-content-text/gm,'$1html[data-nzm-app-shell] body:has(#mw-content-text');
const css=ast.toString()+'\n'+math.toString()+'\n'+geistFaces+'\n'+modules+'\n'+suffix+'\n'+compatFallback;
await fs.writeFile(path.join(out,'assets/site.css'),css);
console.log('Scoped original Tailwind + KaTeX CSS: '+Buffer.byteLength(css)+' bytes');



