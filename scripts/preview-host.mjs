import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import { resolveIcpFiling, bwikiFilingLayout } from "../runtime/filing-mode.ts";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
// Preview-specific prepaint layout: the initial legal footer is visible,
// centered in the same home content area, independently of bundle requests.
// Once React commits, its source component moves this exact DOM instance
// into a display:contents slot directly after the original shortcuts.
function renderStaticFiling(){
 const filing=resolveIcpFiling("127.0.0.1","bwiki");
 const c=bwikiFilingLayout;
 if(filing?.kind!=="bwiki-preview")throw Error("Expected local BWIKI filing");
 return `<style>
 .nzm-native-shell:has([data-bwiki-filing-parking]){position:relative}
 [data-bwiki-filing-parking]{position:absolute;left:var(--nzm-host-sidebar-width,0px);right:0;bottom:8px;display:flex;justify-content:center;pointer-events:none;--site-sidebar-width:var(--nzm-host-sidebar-width,0px)}
 [data-bwiki-static-filing]{box-sizing:border-box;display:flex;position:absolute;bottom:8px;left:50%;translate:-50% 0;flex-direction:column;align-items:center;row-gap:2px;margin:0;text-align:center;font:11px/12px Arial,Helvetica,sans-serif;color:var(--color-zinc-500,oklch(.552 .016 285.938));opacity:1;animation:none;--bwiki-filing-clearance:2rem;pointer-events:auto}
 [data-bwiki-filing-parking]>[data-bwiki-static-filing]{position:static;translate:none}
 [data-bwiki-static-filing] [data-bwiki-company-row]{display:flex;width:fit-content;max-width:100%;flex-wrap:wrap;align-items:center;justify-content:center;column-gap:8px;row-gap:2px}
 [data-bwiki-static-filing] [data-bwiki-company]{min-width:0;flex:1 1 12rem}
 [data-bwiki-static-filing] [data-bwiki-registration-row]{display:flex;max-width:100%;flex-wrap:wrap;align-items:center;justify-content:center;column-gap:12px;row-gap:2px}
 [data-bwiki-static-filing] [data-bwiki-registration-row]>span,[data-bwiki-static-filing] [data-bwiki-registration-row]>a{max-width:100%}
 [data-bwiki-static-filing] a{color:inherit;text-decoration:none;transition:color .15s}
 [data-bwiki-static-filing] [data-bwiki-registration-row]>a{white-space:nowrap}
 [data-bwiki-static-filing] a:hover{color:var(--color-zinc-300,#d4d4d8)}
 [data-bwiki-static-filing] [data-bwiki-logo]{display:inline-flex;flex-shrink:0;align-items:center;justify-content:center;opacity:.6;height:12px;min-width:47.04px;transition:opacity .15s}
 [data-bwiki-static-filing] [data-bwiki-logo]:hover{opacity:1}
 [data-bwiki-static-filing] [data-bwiki-logo] img{display:block;width:auto;height:12px}
 [data-bwiki-static-filing] [data-bwiki-logo-fallback]{font-size:9px;line-height:12px}
 [data-bwiki-static-filing] [hidden]{display:none!important}
 @media(min-width:640px){[data-bwiki-static-filing] [data-bwiki-company-row]{column-gap:12px}}
 @media(min-width:1024px){[data-bwiki-static-filing]{--bwiki-filing-clearance:6rem}}
 @media(min-width:1280px){[data-bwiki-filing-parking]{padding-right:64px}}
 @media(min-width:1536px){[data-bwiki-filing-parking]{padding-right:112px}}
 </style><div data-bwiki-filing-parking><footer data-bwiki-preview-filing="" data-bwiki-static-filing="" class="${esc(c.footer)}" style="width:${esc(c.width)}">
 <div data-bwiki-company-row class="${esc(c.companyRow)}"><a data-bwiki-logo href="${esc(filing.logo.href)}" target="_blank" rel="noopener noreferrer" title="bilibili" class="${esc(c.logo)}"><img src="${esc(filing.logo.src)}" alt="${esc(filing.logo.label)}" width="196" height="50" class="${esc(c.logoImage)}"><span data-bwiki-logo-fallback hidden>${esc(filing.logo.label)}</span></a><span data-bwiki-company class="${esc(c.company)}">${esc(filing.company)}</span></div>
 <div data-bwiki-registration-row class="${esc(c.registrationsRow)}"><span class="${esc(c.registrations)}">${esc(filing.registrations)}</span><a href="${esc(filing.icp.href)}" target="_blank" rel="noopener noreferrer" class="${esc(c.link)}">${esc(filing.icp.label)}</a><a href="${esc(filing.police.href)}" target="_blank" rel="noopener noreferrer" class="${esc(c.link)}">${esc(filing.police.label)}</a></div>
 </footer></div><script>(()=>{const f=document.querySelector("[data-bwiki-static-filing]"),img=f?.querySelector("img"),fallback=f?.querySelector("[data-bwiki-logo-fallback]");if(!img||!fallback)return;const fail=()=>{img.hidden=true;fallback.hidden=false};img.addEventListener("error",fail,{once:true});if(img.complete&&!img.naturalWidth)fail()})()</script>`;
}
const tokenBlock=fs.readFileSync(path.join(root,".cache/source/app/globals.css"),"utf8").match(/:root\s*\{([\s\S]*?)\}/)?.[1];
if(!tokenBlock)throw Error("Missing pinned source theme tokens");
const css=`
html:has(.nzm-native-shell){${tokenBlock};--nzm-host-header-height:56px;--nzm-host-sticky-height:56px;--nzm-host-sidebar-width:0px;--nzm-host-chrome:56px;color-scheme:dark;background:var(--canvas)!important;scrollbar-gutter:stable;scrollbar-width:thin;scrollbar-color:var(--scrollbar-thumb) transparent;font-size:16px}
body:has(.nzm-native-shell){font:16px/1.5 Arial,Helvetica,sans-serif!important;color:var(--foreground)!important;background:var(--canvas)!important;margin:0!important;padding:0!important}
.nzm-native-shell,.nzm-native-shell *{scrollbar-width:thin;scrollbar-color:var(--scrollbar-thumb) transparent}
html:has(.nzm-native-shell)::-webkit-scrollbar,.nzm-native-shell ::-webkit-scrollbar{width:8px;height:8px}
html:has(.nzm-native-shell)::-webkit-scrollbar-track,.nzm-native-shell ::-webkit-scrollbar-track{background:transparent}
html:has(.nzm-native-shell)::-webkit-scrollbar-thumb,.nzm-native-shell ::-webkit-scrollbar-thumb{background:var(--scrollbar-thumb);border-radius:4px}
html:has(.nzm-native-shell)::-webkit-scrollbar-thumb:hover,.nzm-native-shell ::-webkit-scrollbar-thumb:hover{background:var(--scrollbar-thumb-hover)}
#mw-content-text:has(.nzm-native-shell){max-width:none!important;margin:0!important;padding:0!important}
.nzm-native-shell{min-height:100dvh;background:var(--canvas);color:var(--foreground)}
.nzm-native-header,.nzm-native-header-inner,.nzm-native-sidebar,.nzm-native-main,.nzm-native-brand-row,.nzm-native-nav-section,.nzm-native-nav-item,.nzm-native-content,.nzm-native-footer{box-sizing:border-box}
.nzm-native-content,.nzm-native-main{min-width:0}
.nzm-native-header{position:sticky;top:0;z-index:40;height:var(--nzm-host-header-height);border-bottom:1px solid var(--line);background:var(--surface-1)}
.nzm-native-header-inner{display:flex;height:100%;width:100%;align-items:center;justify-content:space-between;gap:8px;padding:0 12px}
.nzm-native-header-context{display:none;min-width:0;align-items:center;gap:8px;font:14px/20px Arial,Helvetica,sans-serif;color:var(--foreground-subtle)}
.nzm-native-header-context strong{font-weight:500;color:var(--foreground-secondary)}
.nzm-native-header-context span[aria-hidden]{color:var(--foreground-faint)}
.nzm-native-brand{display:flex;min-height:44px;min-width:0;align-items:center;gap:8px;color:var(--foreground-strong)!important;text-decoration:none!important;font-weight:700;font-size:16px;white-space:nowrap}
.nzm-native-brand:hover{color:var(--foreground-secondary)!important}
.nzm-native-brand img{width:30px;height:auto;flex:none}
.nzm-native-brand span{overflow:hidden;text-overflow:ellipsis}
.nzm-native-mobile-brand{min-width:0;display:flex;align-items:center}
.nzm-native-mobile-brand .nzm-native-brand{font-size:18px}
.nzm-native-mobile-brand .nzm-native-brand img{width:26px}
.nzm-native-header-tools{display:flex;height:100%;flex-shrink:0;align-items:center;gap:2px}
.nzm-native-tool,.nzm-native-nav-toggle{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;min-width:44px;padding:0;border:0;border-radius:var(--site-radius-control);background:transparent;color:var(--foreground-muted)!important;font:inherit;text-decoration:none!important;cursor:pointer}
.nzm-native-tool:hover,.nzm-native-nav-toggle:hover{background:var(--surface-3);color:var(--foreground-strong)!important}
.nzm-native-tool:focus-visible,.nzm-native-nav-toggle:focus-visible,.nzm-native-nav-item:focus-visible{outline:0;text-decoration:underline;text-underline-offset:4px}
.nzm-native-tool svg,.nzm-native-nav-toggle svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.nzm-native-tool span,.nzm-native-tool kbd{display:none}
.nzm-native-tool kbd{font:12px/16px monospace;color:var(--foreground-subtle);padding:2px 6px;background:var(--surface-3);border:1px solid var(--line);border-radius:var(--site-radius-badge)}
.nzm-native-sidebar{display:none;position:relative;background:var(--surface-1);color:var(--foreground);border-right:1px solid var(--line)}
.nzm-native-sidebar[data-open="true"]{display:flex;flex-direction:column}
.nzm-native-brand-row{display:none;height:var(--nzm-host-header-height);flex-shrink:0;align-items:center;border-bottom:1px solid var(--line);padding:0 16px}
.nzm-native-sidebar nav{display:flex;min-height:0;flex:1;flex-direction:column}
.nzm-native-nav-scroll{min-height:0;flex:1;overflow-y:auto;padding:12px}
.nzm-native-nav-featured{margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid var(--line-subtle)}
.nzm-native-nav-section{margin:12px 0 0;padding:0}
.nzm-native-nav-section:first-child,.nzm-native-nav-featured+.nzm-native-nav-section{margin-top:0}
.nzm-native-nav-section[data-id="tools"]{padding-top:12px;border-top:1px solid var(--line-subtle)}
.nzm-native-nav-label{margin:0 0 4px!important;padding:0 12px!important;border:0!important;color:var(--foreground-subtle)!important;font:600 12px/16px Arial,Helvetica,sans-serif!important}
.nzm-native-nav-item{position:relative;display:flex;align-items:center;min-height:44px;padding:0 16px;margin:0 0 2px;border-radius:var(--site-radius-control);color:var(--foreground-secondary)!important;text-decoration:none!important;font:14px/20px Arial,Helvetica,sans-serif;overflow-wrap:anywhere}
.nzm-native-nav-item:last-child{margin-bottom:0}
.nzm-native-nav-item span{padding-left:12px}
.nzm-native-nav-featured .nzm-native-nav-item span{padding-left:0}
.nzm-native-nav-item:hover{background:color-mix(in oklab,var(--surface-3) 65%,transparent);color:var(--foreground-strong)!important}
.nzm-native-nav-item[aria-current=page]{background:var(--surface-3);color:var(--foreground-strong)!important}
.nzm-native-nav-item[aria-current=page]::before{content:"";position:absolute;left:8px;width:2px;height:20px;border-radius:999px;background:var(--accent)}
.nzm-native-footer{margin-top:auto;border-top:1px solid var(--line);padding:8px 12px;flex-shrink:0}
.nzm-native-footer-row{display:flex;align-items:center;gap:2px}
.nzm-native-footer-row .nzm-native-nav-item{flex:1;min-width:0;margin:0}
.nzm-native-platform summary{font:11px/20px Arial,Helvetica,sans-serif;color:var(--foreground-subtle);cursor:pointer;list-style:none;padding:2px 4px;white-space:nowrap}
.nzm-native-platform summary:hover{color:var(--foreground-strong);background:var(--surface-3);border-radius:var(--site-radius-control)}
.nzm-native-platform-panel{padding:6px 12px 10px;color:var(--foreground-subtle);font-size:12px}
.nzm-native-platform-panel a,.nzm-native-platform-panel button{display:block;color:var(--foreground-secondary);margin:4px 0;text-decoration:none;border:0;background:none;padding:0;font:inherit;cursor:pointer}
.nzm-native-platform-panel a:hover,.nzm-native-platform-panel button:hover{text-decoration:underline}
.nzm-native-search{box-sizing:border-box;padding:12px;background:var(--surface-1);border-bottom:1px solid var(--line)}
.nzm-native-search[hidden]{display:none!important}
.nzm-native-search input{box-sizing:border-box;width:100%;max-width:500px;height:38px;padding:0 12px;color:var(--foreground);background:var(--surface-3);border:1px solid var(--line);border-radius:var(--site-radius-control);font:inherit}
.nzm-native-search input:focus{outline:2px solid var(--accent);outline-offset:1px}
.nzm-native-results{list-style:none;padding:0;margin:8px 0 0;max-width:500px}
.nzm-native-results:not(:empty){border:1px solid var(--line);border-radius:var(--site-radius-control);background:var(--surface-2);max-height:250px;overflow-y:auto}
.nzm-native-results a{display:block;padding:8px 12px;color:var(--foreground-secondary)!important;text-decoration:none!important;border-bottom:1px solid var(--line-subtle)}
.nzm-native-results a:hover,.nzm-native-results a:focus{background:var(--surface-3);color:var(--foreground-strong)!important}
.nzm-native-main{padding:0;margin:0;overflow:visible}
@media(min-width:640px){.nzm-native-header-inner{padding:0 16px}}
@media(min-width:1024px){
 html:has(.nzm-native-shell){--nzm-host-sidebar-width:184px}
 .nzm-native-content{padding-left:var(--nzm-host-sidebar-width);container-type:inline-size}
 .nzm-native-sidebar{position:fixed;inset:0 auto 0 0;z-index:40;width:var(--nzm-host-sidebar-width);height:100dvh;display:flex;flex-direction:column;box-shadow:8px 0 28px rgba(0,0,0,.14)}
 .nzm-native-brand-row{display:flex}
 .nzm-native-nav-item{min-height:40px}
 .nzm-native-nav-featured .nzm-native-nav-item{min-height:36px}
 .nzm-native-nav-featured .nzm-native-nav-item[aria-current=page]::before{height:16px}
 .nzm-native-header-context{display:flex}
 .nzm-native-mobile-brand,.nzm-native-nav-toggle{display:none}
 .nzm-native-tool[data-nzm-search-open]{padding:0 12px}
 .nzm-native-tool svg{width:16px;height:16px}
 .nzm-native-tool span,.nzm-native-tool kbd{display:inline}
}
@media(min-width:1280px){.nzm-native-header-inner{padding:0 24px}}
@media(max-width:1023px){
 html:has(.nzm-native-shell){scrollbar-gutter:auto}
 .nzm-native-sidebar{border-right:0;border-bottom:1px solid var(--line)}
 .nzm-native-sidebar[data-open="true"]{position:relative;max-height:calc(100dvh - var(--nzm-host-header-height))}
 .nzm-native-sidebar[data-open="true"] .nzm-native-brand-row{display:flex}
 .nzm-native-nav-scroll{max-height:55dvh}
 .nzm-native-tool svg{width:16px;height:16px}
}
`;
const svg=body=>`<svg aria-hidden="true" viewBox="0 0 24 24">${body}</svg>`;
const icons={search:svg('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>'),command:svg('<path d="M9 7V6a2 2 0 1 0-2 2h10a2 2 0 1 0-2-2v12a2 2 0 1 0 2-2H7a2 2 0 1 0 2 2z"/>'),github:svg('<path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.9a3.3 3.3 0 0 0-.9-2.6c3-.3 6.1-1.4 6.1-6.5A5 5 0 0 0 19 4.5a4.7 4.7 0 0 0-.1-3.5s-1.1-.3-3.6 1.3a13.4 13.4 0 0 0-6.5 0C6.3.7 5.2 1 5.2 1A4.7 4.7 0 0 0 5 4.5a5 5 0 0 0-1.2 3.5c0 5.1 3.1 6.2 6.1 6.5a3.3 3.3 0 0 0-.9 2.6V21"/>'),menu:svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),back:svg('<path d="m12 19-7-7 7-7M5 12h14"/>')};
export function createPreviewHost(manifest,dist){
 const byPath=new Map(manifest.routes.map(route=>[route.path,route]));
 function resolve(href){let u;try{u=new URL(href,"http://local.invalid")}catch{return null}if(u.origin!=="http://local.invalid")return null;let route=byPath.get(u.pathname);if(!route){try{route=byPath.get(decodeURIComponent(u.pathname))}catch{}}if(!route)return null;const q=new URLSearchParams(u.search);q.set("title",route.title);return {route,link:"/view?"+q.toString()+u.hash}}
 const fallbackGroups=[["图鉴",["/weapons","/perks","/enemies"]],["玩法",["/tower-defense","/overlimit","/origin","/lighthouse","/survival"]],["攻略资料",["/multiplier","/season-talents","/builds","/posts"]],["工具",["/records"]]];
 const item=href=>({id:href.slice(1),href,label:byPath.get(href)?.title??href});
 let nav=manifest.navigation;
 if(!nav)for(const file of ["navigation.json","assets/navigation.json"]){try{const raw=JSON.parse(fs.readFileSync(path.join(dist,file),"utf8"));nav=raw.navigation??raw;if(nav.sections)break}catch{}}
 if(!nav?.sections)nav={featured:[item("/s4-5")],sections:fallbackGroups.map(([label,hrefs])=>({id:label,label,items:hrefs.map(item)})),footer:item("/credits")};
 const footer=(Array.isArray(nav.footer)?nav.footer:[nav.footer]).filter(Boolean);
 const allItems=[...(nav.featured??[]),...(nav.sections??[]).flatMap(s=>s.items??[]),...footer];
 const home=resolve("/")?.link??"/view?title=%E9%A6%96%E9%A1%B5";
 const brand=`<a href="${esc(home)}" class="nzm-native-brand"><img src="/logo.png" alt=""><span>逆战未来 维基</span></a>`;
 return(route,content)=>{
  const state=route.navigation??null,matched=allItems.filter(x=>x?.href&&x.href!=="/"&&(route.path===x.href||route.path.startsWith(x.href+"/"))).sort((a,b)=>b.href.length-a.href.length)[0];
  const activeId=state?.activeItemId??matched?.id??null,active=allItems.find(x=>x?.id===activeId);
  const section=state?.sectionLabel??(nav.sections??[]).find(s=>s.items?.some(x=>x.id===activeId))?.label;
  const context=state?.itemLabel??active?.label??route.title;
  const link=x=>{if(!x?.href||x.href==="/damage"||x.href==="/")return "";const t=resolve(x.href);return t?`<a class="nzm-native-nav-item"${activeId===x.id?' aria-current="page"':''} href="${esc(t.link)}"><span>${esc(x.label??t.route.title)}</span></a>`:""};
  const sections=(nav.sections??[]).map(s=>{const links=(s.items??[]).map(link).join("");return links?`<section class="nzm-native-nav-section" data-id="${esc(s.id)}"><h2 class="nzm-native-nav-label">${esc(s.label)}</h2>${links}</section>`:""}).join("");
  const featured=(nav.featured??[]).map(link).join("");
  const back=active&&resolve(active.href)?.route.path!==route.path?resolve(active.href):null;
  return `<style>${css}</style><div class="nzm-native-shell" data-nzm-preview-host><div class="nzm-native-content">
<header class="nzm-native-header"><div class="nzm-native-header-inner">
<div class="nzm-native-mobile-brand">${back?`<a class="nzm-native-tool" href="${esc(back.link)}" aria-label="返回${esc(active.label)}">${icons.back}</a>`:brand}</div>
<div class="nzm-native-header-context">${section?`<span>${esc(section)}</span><span aria-hidden="true">/</span>`:""}<strong>${esc(context)}</strong></div>
<div class="nzm-native-header-tools"><button class="nzm-native-tool" type="button" data-nzm-search-open aria-label="搜索资料" title="搜索资料 Ctrl+P">${icons.search}<span>搜索</span><kbd>Ctrl+P</kbd></button><button class="nzm-native-tool" type="button" data-nzm-command-open aria-label="命令面板" title="命令面板 Ctrl+Shift+P">${icons.command}</button><a class="nzm-native-tool" href="https://github.com/EndlessFantasia/nzm-wiki" aria-label="GitHub" title="GitHub" target="_blank" rel="noopener noreferrer">${icons.github}</a><button class="nzm-native-nav-toggle" type="button" aria-label="栏目导航" aria-expanded="false" aria-controls="nzm-native-sidebar">${icons.menu}</button></div></div></header>
<div class="nzm-native-search" hidden role="search"><input type="search" aria-label="搜索图鉴与词条" placeholder="搜索图鉴、武器、插件与词条…" autocomplete="off"><ul class="nzm-native-results" aria-label="搜索结果"></ul></div>
<aside class="nzm-native-sidebar" id="nzm-native-sidebar"><div class="nzm-native-brand-row">${brand}</div><nav aria-label="站点栏目"><div class="nzm-native-nav-scroll">${featured?`<div class="nzm-native-nav-featured">${featured}</div>`:""}${sections}</div><div class="nzm-native-footer"><div class="nzm-native-footer-row">${footer.map(link).join("")}<details class="nzm-native-platform"><summary title="BWIKI 本地预览控制">BWIKI</summary><div class="nzm-native-platform-panel"><a href="/?title=${encodeURIComponent(route.title)}">本地编辑</a><button type="button" data-host-search>词条搜索</button><span title="本地预览不与生产站通信">登录（离线）</span></div></details></div></div></nav></aside>
<main class="nzm-native-main">${content}</main></div>${route.path==="/"?renderStaticFiling():""}</div>
<script>(()=>{const root=document.querySelector("[data-nzm-preview-host]");const toggle=root.querySelector(".nzm-native-nav-toggle"),side=root.querySelector(".nzm-native-sidebar");toggle.addEventListener("click",()=>{const open=toggle.getAttribute("aria-expanded")!=="true";toggle.setAttribute("aria-expanded",String(open));side.dataset.open=String(open)});
const panel=root.querySelector(".nzm-native-search"),input=panel.querySelector("input"),results=panel.querySelector(".nzm-native-results");const openFallback=()=>{panel.hidden=false;input.focus()};const shortcut=shift=>document.dispatchEvent(new KeyboardEvent("keydown",{key:"p",ctrlKey:true,shiftKey:shift,bubbles:true,cancelable:true}));
root.querySelector("[data-nzm-search-open]").addEventListener("click",()=>{shortcut(false);setTimeout(()=>{if(!document.querySelector('.palette, dialog[open], [role="dialog"][aria-modal="true"]'))openFallback()},160)});
root.querySelector("[data-nzm-command-open]").addEventListener("click",()=>{shortcut(true);setTimeout(()=>{if(!document.querySelector('.palette, dialog[open], [role="dialog"][aria-modal="true"]'))openFallback()},160)});
root.querySelector("[data-host-search]").addEventListener("click",openFallback);
let dataPromise,serial=0;const getData=()=>dataPromise??=(fetch("/release.json").then(r=>{if(!r.ok)throw Error("release unavailable");return r.json()}).then(m=>m.routes));
async function search(){const id=++serial,q=input.value.trim().toLowerCase();results.replaceChildren();if(!q)return;try{const data=await getData();if(id!==serial)return;const matches=data.filter(x=>(x.title+" "+x.path).toLowerCase().includes(q)).sort((a,b)=>Number(!a.title.toLowerCase().startsWith(q))-Number(!b.title.toLowerCase().startsWith(q))||a.title.length-b.title.length).slice(0,12);for(const match of matches){const li=document.createElement("li"),a=document.createElement("a");a.textContent=match.title;a.href="/view?title="+encodeURIComponent(match.title);li.append(a);results.append(li)}if(!matches.length){const li=document.createElement("li");li.textContent="没有匹配的词条";li.style.padding="10px";results.append(li)}}catch{const li=document.createElement("li");li.textContent="未能读取本地词条索引";results.append(li)}}
input.addEventListener("input",search);input.addEventListener("keydown",e=>{if(e.key==="Escape"){input.value="";results.replaceChildren();panel.hidden=true}if(e.key==="Enter"){const first=results.querySelector("a");if(first){e.preventDefault();first.click()}}});})();</script>`;
 };
}
