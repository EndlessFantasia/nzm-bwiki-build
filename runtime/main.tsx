import React from 'react';
import {createRoot, type Root} from 'react-dom/client';
import registry from 'nzm:registry';
import {resolvePublicAsset} from './asset-path';
import {config, hrefFor, type Release} from './bridge';
import {readReleaseJson} from './native-json';

type Wire = any;
const modules=new Map<string,Promise<Record<string,unknown>>>();
const loaded=new Map<string,Record<string,unknown>>();
function load(id:string) {
 if(!modules.has(id)) {
  const entry=registry[id];
  if(!entry)throw new Error('Missing compiled component '+id);
  modules.set(id,entry().then(m=>{loaded.set(id,m);return m;}));
 }
 return modules.get(id)!;
}
function collect(value:Wire,ids:Set<string>) {
 if(!value||typeof value!=='object')return;
 if(value.$==='c')ids.add(value.id);
 if(Array.isArray(value))value.forEach(x=>collect(x,ids));
 else Object.values(value).forEach(x=>collect(x,ids));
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
  if(value.k!=null)p.key=value.k;
  return React.createElement(component,p);
 }
 default:return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,decode(v)]));
 }
}
const roots=new Map<HTMLElement,Root>();
async function getManifest() {
 const c=config();if(c.manifest)return c.manifest;
 return c.manifest=await readReleaseJson(c.manifestUrl||'/release.json') as Release;
}
async function mount(el:HTMLElement) {
 if(roots.has(el)||el.dataset.nzmLoading==='1')return;
 el.dataset.nzmLoading='1';
 try{
  const manifest=await getManifest();
  const c=config(); const title=new URLSearchParams(location.search).get('title');
  const data=el.dataset.nzmData;
  const route=manifest.routes.find(r=>r.data===data||r.path===el.dataset.nzmRoute||r.path===c.route||r.title===title);
  if(route)c.route=route.path;
  const url=data||route?.data;
  if(!url)throw new Error('No published route for this page');
  const payload=await readReleaseJson(url,route?.dataParts);
  const selected=route?.dataKey==null?payload:payload?.[route.dataKey];
  const raw=typeof selected==='string'?JSON.parse(selected):selected;
  if(raw===undefined)throw new Error('Missing published route data key '+route?.dataKey);
  const tree=raw.tree??raw;
  const ids=new Set<string>();collect(tree,ids);
  const queue=[...ids];
  const workers=Array.from({length:Math.min(2,queue.length)},async()=>{while(queue.length){const next=queue.shift()!;await load(next);}});
  await Promise.all(workers);
  el.classList.add('nzm-widget');
  el.replaceChildren();
  const content=document.createElement('div');content.setAttribute('data-nzm-content','');el.append(content);
  const portal=document.createElement('div');portal.setAttribute('data-nzm-portal','');el.append(portal);
  const root=createRoot(content);roots.set(el,root); root.render(decode(tree));el.dataset.nzmMounted='1';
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



