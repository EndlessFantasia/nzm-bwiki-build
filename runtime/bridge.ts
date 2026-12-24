export type Route = { path: string; title: string; data: string; dataKey?: string; dataParts?:string[] };
export type Release = { version: string; routes: Route[]; assetMap?: Record<string,string> };
export type Config = {
 manifest?: Release; manifestUrl?: string; route?: string; assetBase?: string;
 assetMap?: Record<string,string>; assetParts?: Record<string,string[]>; hrefForRoute?: (route: Route) => string;
 wikiBase?: string; preview?: boolean;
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
function safeDecode(s:string) {try{return decodeURIComponent(s)}catch{return s}}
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
  history[replace?'replaceState':'pushState'](null,'',url.href); notifyNavigation();
 } else if(replace)location.replace(actual); else location.assign(actual);
}



