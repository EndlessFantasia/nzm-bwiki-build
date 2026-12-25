import React from 'react';
import {createRoot, type Root} from 'react-dom/client';
import registry from 'nzm:registry';
import './bwiki-native-compat.js';
import {resolveCorsAsset, resolvePublicAsset} from './asset-path';
import {config, hrefFor, notifyNavigation, resolveRouteForUrl, type Release, type Route, type SpaNavOptions} from './bridge';
import {readReleaseJson} from './native-json';

type Wire = any;
const modules=new Map<string,Promise<Record<string,unknown>>>();
const loaded=new Map<string,Record<string,unknown>>();
const jsonMemory=new Map<string,Promise<any>>();

function load(id:string) {
 if(!modules.has(id)) {
  const entry=registry[id];
  if(!entry)throw new Error('Missing compiled component '+id);
  modules.set(id,entry().then(m=>{loaded.set(id,m);return m;}));
 }
 return modules.get(id)!;
}
function readCachedJson(url:string, parts?:string[]) {
 const key=parts?.length?parts.join('|'):url;
 if(!jsonMemory.has(key)) {
  const p=readReleaseJson(url,parts).catch(err=>{jsonMemory.delete(key);throw err;});
  jsonMemory.set(key,p);
 }
 return jsonMemory.get(key)!;
}
function collect(value:Wire,ids:Set<string>) {
 if(!value||typeof value!=='object')return;
 if(value.$==='c')ids.add(value.id);
 if(Array.isArray(value))value.forEach(x=>collect(x,ids));
 else Object.values(value).forEach(x=>collect(x,ids));
}
function rewriteCssUrl(val:unknown):unknown {
 if(typeof val!=='string'||!val.includes('url('))return val;
 return val.replace(/url\((["']?)([^)"']+)\1\)/g,(_m,q,u)=>`url(${q}${resolveCorsAsset(u)}${q})`);
}
function decode(value:Wire):any {
 if(value===null||typeof value!=='object')return value;
 if(Array.isArray(value))return value.map(decode);
 switch(value.$) {
 case 'u':return undefined;
 case 'date':return new Date(value.v);
 case 'bigint':return BigInt(value.v);
 case 'num':return Number(value.v);
 case 'map':return new Map(value.v.map((x:any)=>x.map(decode)));
 case 'set':return new Set(value.v.map(decode));
 case 'o':return Object.fromEntries(Object.entries(value.v).map(([k,v])=>[k,decode(v)]));
 case 'e':{
  const t=value.t;
  let component:any=typeof t==='string'?t:t.$==='fragment'?React.Fragment:t.$==='suspense'?React.Suspense:loaded.get(t.id)?.[t.name];
  if(!component)throw new Error('Missing component: '+JSON.stringify(t));
  const p=Object.fromEntries(Object.entries(value.p||{}).map(([k,v])=>[k,decode(v)]));
  if(typeof t==='string' && t==='a' && typeof p.href==='string' && p.href.startsWith('/') && !p.href.startsWith('//') && !p.href.startsWith('/view?'))p.href=hrefFor(p.href);
  if(typeof t==='string' && ['img','video','source','audio'].includes(t)){if(typeof p.src==='string')p.src=resolvePublicAsset(p.src);if(typeof p.poster==='string')p.poster=resolvePublicAsset(p.poster);}
  if(p.style && typeof p.style==='object') {
   if('maskImage' in p.style)p.style={...p.style,maskImage:rewriteCssUrl(p.style.maskImage)};
   if('WebkitMaskImage' in p.style)p.style={...p.style,WebkitMaskImage:rewriteCssUrl(p.style.WebkitMaskImage)};
   if('--glyph' in p.style)p.style={...p.style,'--glyph':rewriteCssUrl(p.style['--glyph'])};
  }
  if(value.k!=null)p.key=value.k;
  return React.createElement(component,p);
 }
 default:return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,decode(v)]));
 }
}
const roots=new Map<HTMLElement,Root>();
let primaryEl:HTMLElement|null=null;
let navSerial=0;
let spaWired=false;

async function getManifest() {
 const c=config();if(c.manifest)return c.manifest;
 return c.manifest=await readCachedJson(c.manifestUrl||'/release.json') as Release;
}
async function loadRouteTree(route:Route, explicitUrl?:string) {
 const url=explicitUrl||route.data;
 if(!url)throw new Error('No published route for this page');
 const payload=await readCachedJson(url,route.dataParts);
 const selected=route.dataKey==null?payload:payload?.[route.dataKey];
 const raw=typeof selected==='string'?JSON.parse(selected):selected;
 if(raw===undefined)throw new Error('Missing published route data key '+route.dataKey);
 const tree=raw.tree??raw;
 const ids=new Set<string>();collect(tree,ids);
 const queue=[...ids];
 const workers=Array.from({length:Math.min(2,queue.length)},async()=>{while(queue.length){const next=queue.shift()!;await load(next);}});
 await Promise.all(workers);
 return tree;
}
async function spaNavigate(route:Route, targetUrl:string, opts:SpaNavOptions={}) {
 const el=primaryEl;
 const root=el?roots.get(el):null;
 if(!el||!root){if(opts.replace)location.replace(targetUrl);else location.assign(targetUrl);return;}
 const serial=++navSerial;
 const c=config();
 const prevUrl=location.href;
 if(!opts.fromPopstate && targetUrl!==prevUrl){
  try{history[opts.replace?'replaceState':'pushState']({nzmRoute:route.path},'',targetUrl);}catch{}
 }
 c.route=route.path;
 el.dataset.nzmRoute=route.path;
 (window as any).__NZM_BWIKI_SHELL__?.syncRoute?.(route.path,route.title);
 document.documentElement.setAttribute('data-nzm-navigating','1');
 try{
  const tree=await loadRouteTree(route);
  if(serial!==navSerial)return;
  root.render(React.createElement(React.Fragment,{key:route.path},decode(tree)));
  notifyNavigation();
  if(opts.scroll!==false){
   const hash=new URL(targetUrl,location.href).hash;
   const target=hash&&hash.length>1?document.getElementById(decodeURIComponent(hash.slice(1))):null;
   if(target)target.scrollIntoView();else window.scrollTo(0,0);
  }
 }catch(error){
  console.error('[NZM BWIKI SPA]',error);
  if(serial===navSerial && !opts.fromPopstate){
   if(opts.replace)location.replace(targetUrl);else location.assign(targetUrl);
  }
 }finally{
  if(serial===navSerial)document.documentElement.removeAttribute('data-nzm-navigating');
 }
}
function wireSpa() {
 if(spaWired)return;
 spaWired=true;
 config().spaNavigate=spaNavigate;
 document.addEventListener('click',event=>{
  if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const target=event.target instanceof Element?event.target.closest('a[href]'):null;
  if(!(target instanceof HTMLAnchorElement))return;
  if(!target.closest('[data-nzm-bwiki-shell],[data-nzm-root]'))return;
  if(target.target&&target.target!=='_self')return;
  if(target.hasAttribute('download')||target.hasAttribute('data-nzm-hard-nav'))return;
  const rawHref=target.getAttribute('href')||'';
  if(!rawHref||rawHref.startsWith('#')||rawHref.startsWith('javascript:'))return;
  let url:URL;
  try{url=new URL(target.href,location.href);}catch{return;}
  const route=resolveRouteForUrl(url);
  if(!route)return;
  const cur=new URL(location.href);
  if(url.pathname===cur.pathname&&url.search===cur.search){
   if(url.hash===cur.hash){event.preventDefault();return;}
   return;
  }
  event.preventDefault();
  void spaNavigate(route,url.href,{replace:false,scroll:true});
 });
 let prefetching=false;
 document.addEventListener('pointerenter',event=>{
  if(prefetching)return;
  const target=event.target instanceof Element?event.target.closest('[data-nzm-bwiki-shell] a[href]'):null;
  if(!(target instanceof HTMLAnchorElement))return;
  let url:URL;
  try{url=new URL(target.href,location.href);}catch{return;}
  const route=resolveRouteForUrl(url);
  if(!route||!route.data)return;
  const key=route.dataParts?.length?route.dataParts.join('|'):route.data;
  if(jsonMemory.has(key))return;
  prefetching=true;
  void readCachedJson(route.data,route.dataParts).catch(()=>{}).finally(()=>{prefetching=false;});
 },true);
 window.addEventListener('popstate',()=>{
  const url=new URL(location.href);
  const route=resolveRouteForUrl(url);
  if(!route||!primaryEl||!roots.has(primaryEl))return;
  if(route.path===config().route){notifyNavigation();return;}
  void spaNavigate(route,url.href,{fromPopstate:true,scroll:false});
 });
}
async function mount(el:HTMLElement) {
 if(roots.has(el)||el.dataset.nzmLoading==='1')return;
 el.dataset.nzmLoading='1';
 try{
  // Failsafe: guarantee custom UI shell even if MediaWiki:Common.js (load.php?modules=site) was delayed or 514'd.
  (window as any).__NZM_BWIKI_INSTALL_SHELL__?.();
  const manifest=await getManifest();
  const c=config(); const title=new URLSearchParams(location.search).get('title');
  const data=el.dataset.nzmData;
  const route=manifest.routes.find(r=>r.data===data||r.path===el.dataset.nzmRoute||r.path===c.route||r.title===title);
  if(!route)throw new Error('No published route for this page');
  c.route=route.path;
  el.dataset.nzmRoute=route.path;
  (window as any).__NZM_BWIKI_SHELL__?.syncRoute?.(route.path,route.title);
  const tree=await loadRouteTree(route,data);
  el.classList.add('nzm-widget');
  el.replaceChildren();
  const content=document.createElement('div');content.setAttribute('data-nzm-content','');el.append(content);
  const portal=document.createElement('div');portal.setAttribute('data-nzm-portal','');el.append(portal);
  const root=createRoot(content);roots.set(el,root); primaryEl=el;
  root.render(React.createElement(React.Fragment,{key:route.path},decode(tree)));el.dataset.nzmMounted='1';
  wireSpa();
 }catch(error){
  console.error('[NZM BWIKI]',error);
  el.textContent='NZM Wiki 加载失败，可前往主站查看。';
  const a=document.createElement('a');a.href='https://nzm-wiki.com'+(config().route||'/');a.textContent=' 前往主站';el.append(a);
 }finally{delete el.dataset.nzmLoading}
}
export function mountAll(){document.querySelectorAll<HTMLElement>('[data-nzm-root]').forEach(el=>void mount(el));}
export function unmount(el:HTMLElement){roots.get(el)?.unmount();roots.delete(el);}
function ready(){
 mountAll();
 const mw=(window as any).mw;
 mw?.hook?.('wikipage.content')?.add?.(mountAll);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
