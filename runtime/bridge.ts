export type Route = { path: string; title: string; data: string; dataKey?: string; dataParts?:string[] };
export type Release = { version: string; routes: Route[]; assetMap?: Record<string,string> };
export type SpaNavOptions = { replace?: boolean; scroll?: boolean; fromPopstate?: boolean };
export type Config = {
 manifest?: Release; manifestUrl?: string; route?: string; assetBase?: string; assetMirrorBase?: string;
 assetMap?: Record<string,string>; assetParts?: Record<string,string[]>; hrefForRoute?: (route: Route) => string;
 wikiBase?: string; preview?: boolean;
 spaNavigate?: (route: Route, targetUrl: string, opts?: SpaNavOptions) => Promise<void> | void;
};
declare global { interface Window { __NZM_BWIKI__?: Config; __NZM_PREVIEW__?: Config } }
export function config(): Config {
 return window.__NZM_BWIKI__ ||= window.__NZM_PREVIEW__ || {};
}
const listeners = new Set<() => void>();
export function notifyNavigation() { for (const callback of listeners) callback(); }
export function subscribeNavigation(callback:()=>void) { listeners.add(callback); window.addEventListener('popstate',callback); return () => { listeners.delete(callback);window.removeEventListener('popstate',callback); }; }
export function canonicalPath() { return config().route || config().manifest?.routes.find(r=>r.title===new URLSearchParams(location.search).get('title'))?.path || location.pathname; }
export function searchString() {
 const q=new URLSearchParams(location.search);
 if (location.pathname==='/view') q.delete('title');
 return q.toString();
}
function safeDecode(s:string) {try{return decodeURIComponent(s)}catch{return s}}
const normTitle=(t:string)=>t.replace(/_/g,' ').trim().replace(/\/+$/,'');
const NON_NZM_NS=/^(?:Special|MediaWiki|Widget|File|Category|Talk|User|Template|Help|Project|特殊|模板|分类|文件|用户|讨论):/i;
export function resolveRouteForUrl(url: URL): Route | null {
 if (url.origin !== location.origin) return null;
 const routes = config().manifest?.routes;
 if (!Array.isArray(routes) || !routes.length) return null;
 const sp = url.searchParams;
 if (sp.has('action') || sp.has('diff') || sp.has('oldid') || sp.has('veaction')) return null;
 const wikiBase = config().wikiBase || '/nzwl/';
 let candidateTitle: string | null = null;
 if (url.pathname === '/view') {
  candidateTitle = sp.get('title');
 } else if (url.pathname === wikiBase.replace(/\/$/, '') || url.pathname === wikiBase) {
  candidateTitle = '首页';
 } else if (url.pathname.startsWith(wikiBase)) {
  const rest = safeDecode(url.pathname.slice(wikiBase.length));
  if (rest === 'index.php') {
   candidateTitle = sp.get('title');
  } else {
   candidateTitle = rest;
  }
 }
 if (candidateTitle != null) {
  let clean = normTitle(candidateTitle);
  if (!clean) clean = '首页';
  if (NON_NZM_NS.test(clean)) return null;
  if (clean.startsWith('NZM-Sandbox/')) clean = clean.slice('NZM-Sandbox/'.length) || '首页';
  const exact = routes.find(r => normTitle(r.title) === clean);
  if (exact) return exact;
  const lower = clean.toLowerCase();
  const ci = routes.find(r => normTitle(r.title).toLowerCase() === lower);
  if (ci) return ci;
 }
 const cleanPath = safeDecode(url.pathname.replace(/\/$/, '') || '/');
 return routes.find(r => safeDecode(r.path.replace(/\/$/, '') || '/') === cleanPath) || null;
}
export function hrefFor(href: string | {pathname?:string; query?: Record<string,unknown>; hash?:string}):string {
 let input=typeof href==='string'?href:(href.pathname||canonicalPath())+(href.query?'?'+new URLSearchParams(Object.entries(href.query).map(([k,v])=>[k,String(v)])).toString():'')+(href.hash||'');
 if (!input || /^[a-z][a-z0-9+.-]*:/i.test(input) || input.startsWith('//') || input.startsWith('#')) return input;
 const url = new URL(input,'https://nzm-wiki.invalid'+canonicalPath());
 const route = config().manifest?.routes.find(r=>safeDecode(r.path.replace(/\/$/,''))===safeDecode(url.pathname.replace(/\/$/,'')));
 if (!route) {
  if(input.startsWith('?')) return queryTarget(url.searchParams.toString()) + url.hash;
  return 'https://nzm-wiki.com'+url.pathname+url.search+url.hash;
 }
 const base=config().hrefForRoute?.(route) || (config().preview === false ? (config().wikiBase||'/nzwl/')+encodeURIComponent(route.title) : '/view?title='+encodeURIComponent(route.title));
 const target = new URL(base,location.href);
 url.searchParams.forEach((v,k)=>target.searchParams.set(k,v)); target.hash=url.hash;
 return target.origin===location.origin?target.pathname+target.search+target.hash:target.href;
}
export function queryTarget(query:string) {
 const current=new URL(location.href); const title=current.searchParams.get('title'); current.search=query;
 if(location.pathname==='/view' && title) current.searchParams.set('title',title);
 return current.pathname+current.search+current.hash;
}
export function navigate(href:string, replace=false, scroll=true) {
 if (href.startsWith('?') || href.startsWith('#')) {
  const url = new URL(href.startsWith('?')?queryTarget(href.slice(1)):href,location.href);
  history[replace?'replaceState':'pushState'](null,'',url.href);
  notifyNavigation(); if(scroll)window.scrollTo(0,0); return;
 }
 const actual=hrefFor(href);
 const url=new URL(actual,location.href), cur=new URL(location.href);
 if(url.origin===cur.origin && url.pathname===cur.pathname && url.searchParams.get('title')===cur.searchParams.get('title')) {
  history[replace?'replaceState':'pushState'](null,'',url.href); notifyNavigation(); return;
 }
 const spa=config().spaNavigate;
 const route=spa?resolveRouteForUrl(url):null;
 if(spa && route) { void spa(route, url.href, { replace, scroll }); return; }
 if(replace)location.replace(actual); else location.assign(actual);
}



