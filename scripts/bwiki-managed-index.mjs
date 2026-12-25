import {canonicalWikiJson} from './bwiki-wikitext.mjs';
import {NATIVE_UI_MODELS,NATIVE_UI_TITLES} from './bwiki-native-ui.mjs';
import crypto from 'node:crypto';
export const POINTER='MediaWiki:NZM/ActiveRelease.json';
export const ADOPTABLE_SYSTEM_TITLES=new Set([...NATIVE_UI_TITLES,'MediaWiki:Sidebar','MediaWiki:NZM/Loader.js','Widget:NZM']);
const INDEX_PREFIX='MediaWiki:NZM/index/';
const MAX_BYTES=1024*1024;
const HEX=/^[a-f0-9]{64}$/;
const COMMIT=/^[a-f0-9]{40}$/;
const VERSION=/^[a-zA-Z0-9.-]{1,120}$/;
const MODEL=new Set(['wikitext','javascript','css','json','text']);
const VERIFIED=new Set(['unchanged','verified','verified-import']);
const check=(x,m)=>{if(!x)throw new Error(m);};
export const sha256=text=>crypto.createHash('sha256').update(text,'utf8').digest('hex');
const sortKeys=v=>Array.isArray(v)?v.map(sortKeys):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sortKeys(v[k])])):v;
const canonical=v=>canonicalWikiJson(sortKeys(v));
const titleKey=t=>t.replaceAll('_',' ').replace(/\s+/g,' ').toLowerCase();
const raw=title=>'/nzwl/index.php?title='+encodeURIComponent(title)+'&action=raw&ctype=application%2Fjson';
const basePointer=pointer=>{const {managedIndex,...base}=pointer;return base;};
export const pointerBaseSha256=pointer=>sha256(canonical(basePointer(pointer)));
const safeTitle=t=>typeof t==='string'&&t.length>0&&Buffer.byteLength(t)<=255&&!/[\x00-\x1f\x7f%#<>\[\]{}|\\]/u.test(t)&&t!==POINTER&&!t.startsWith(INDEX_PREFIX);
const immutable=t=>t.startsWith('MediaWiki:NZM/resource/')||t.startsWith('MediaWiki:NZM/release/');
function planOps(plan){
 check(plan.sandbox===false&&VERSION.test(plan.version)&&COMMIT.test(plan.commit)&&Array.isArray(plan.operations),'Invalid production plan');
 const ops=new Map(),keys=new Set();
 for(const op of plan.operations){
  check(typeof op.title==='string'&&HEX.test(op.sha256)&&MODEL.has(op.contentModel),'Invalid operation metadata');
  const key=titleKey(op.title);check(!keys.has(key),'Duplicate normalized plan title');keys.add(key);
  if(op.title===POINTER)continue;
  check(safeTitle(op.title),'Managed title invalid or reserved');
  ops.set(op.title,op);
 }
 check(plan.operations.filter(o=>o.title===POINTER).length===1,'Expected exactly one active pointer');
 return ops;
}
function validatePointer(pointer){
 check(pointer&&VERSION.test(pointer.version)&&COMMIT.test(pointer.commit)&&HEX.test(pointer.manifestSha256)&&typeof pointer.manifest==='string','Invalid active pointer binding');
}
function verifyCheckpoint(records,plan,{requireComplete=false,expectedTitles}={}){
 check(Array.isArray(records),'Checkpoint required');
 const latest=new Map(),complete=new Set();
 for(const r of records){
  // Only trusted locally generated checkpoint output; do not serialize arbitrary
  // record properties, backup filename, error message or any filesystem metadata.
  if(r.version!==plan.version)continue;
  if(r.mode==='stage'||r.mode==='activate'){
   if(r.status==='complete')complete.add(r.mode);
   else if(typeof r.title==='string')latest.set(r.title,r);
  }
 }
 if(requireComplete)check(complete.has('stage')&&complete.has('activate'),'Both stage and activate must be complete');
 const confirmed=new Map();
 for(const title of expectedTitles){
  const op=plan.operations.find(o=>o.title===title),r=latest.get(title);
  check(op&&r&&VERIFIED.has(r.status)&&r.sha256===op.sha256&&Number.isSafeInteger(r.revId)&&r.revId>0,'Missing exact verified checkpoint: '+title);
  confirmed.set(title,r.revId);
 }
 return confirmed;
}
function entry(op,revId,plan){return {title:op.title,model:op.contentModel,sha256:op.sha256,revId,source:plan.commit,version:plan.version};}
function validateEntry(e){
 check(e&&safeTitle(e.title)&&MODEL.has(e.model)&&HEX.test(e.sha256)&&Number.isSafeInteger(e.revId)&&e.revId>0&&COMMIT.test(e.source)&&VERSION.test(e.version),'Invalid managed index row');
 // Pick exact fields; reject unknown keys rather than letting extra metadata
 // accidentally become a publicly managed index.
 check(Object.keys(e).sort().join(',')==='model,revId,sha256,source,title,version','Unexpected managed index metadata');
}
export function indexArtifact(entries,pointer){
 validatePointer(pointer);
 const rows=[...entries].sort((a,b)=>a.title<b.title?-1:a.title>b.title?1:0);
 const keys=new Set();for(const e of rows){validateEntry(e);const k=titleKey(e.title);check(!keys.has(k),'Duplicate normalized managed index title');keys.add(k);}
 const index={schema:1,version:pointer.version,commit:pointer.commit,manifestSha256:pointer.manifestSha256,pointerBaseSha256:pointerBaseSha256(pointer),entries:rows};
 const text=canonical(index);check(Buffer.byteLength(text)<=MAX_BYTES,'Managed index exceeds conservative 1 MiB; design shards before continuing');
 const hash=sha256(text),title=INDEX_PREFIX+hash+'.json';
 return {index,text,sha256:hash,title,contentModel:'json',url:raw(title)};
}
export function pointerWithIndex(pointer,artifact){
 validatePointer(pointer);
 check(artifact.index.version===pointer.version&&artifact.index.commit===pointer.commit&&artifact.index.pointerBaseSha256===pointerBaseSha256(pointer),'Managed index points to another release');
 return {...basePointer(pointer),managedIndex:{url:artifact.url,sha256:artifact.sha256,version:pointer.version,commit:pointer.commit}};
}
export function bootstrapIndex(plan,records,activeBaseline,{liveOverrides}={}){
 const ops=planOps(plan),pointerOp=plan.operations.find(o=>o.title===POINTER);
 check(activeBaseline?.exists===true&&activeBaseline.title===POINTER&&activeBaseline.contentModel==='json'&&sha256(activeBaseline.text)===pointerOp.sha256,'Active pointer differs from verified first release');
 const pointer=JSON.parse(activeBaseline.text);validatePointer(pointer);
 check(!pointer.managedIndex&&pointer.version===plan.version&&pointer.commit===plan.commit,'Bootstrap allowed only on exact first unindexed release');
 const overrides=liveOverrides instanceof Map?liveOverrides:new Map();
 for(const [title,live] of overrides){
  check(ADOPTABLE_SYSTEM_TITLES.has(title)&&ops.has(title),'Live bootstrap override limited to owned system titles: '+title);
  check(live?.exists===true&&live.title===title&&live.contentModel===ops.get(title).contentModel&&typeof live.text==='string'&&Number.isSafeInteger(live.revId)&&live.revId>0,'Invalid live override for '+title);
 }
 const expectedTitles=[...[...ops.keys()].filter(t=>!overrides.has(t)),POINTER];
 const confirmed=verifyCheckpoint(records,plan,{requireComplete:true,expectedTitles});
 check(activeBaseline.revId===confirmed.get(POINTER),'Active pointer changed after checkpoint');
 const rows=[...ops.values()].map(op=>{
  const live=overrides.get(op.title);
  if(live)return {title:op.title,model:live.contentModel,sha256:sha256(live.text),revId:live.revId,source:plan.commit,version:plan.version};
  return entry(op,confirmed.get(op.title),plan);
 });
 const artifact=indexArtifact(rows,pointer);
 return {artifact,pointer:pointerWithIndex(pointer,artifact),pointerBaseline:activeBaseline};
}
export function validateActiveIndex(pointerBaseline,indexBaseline){
 check(pointerBaseline?.exists===true&&pointerBaseline.title===POINTER&&pointerBaseline.contentModel==='json'&&Number.isSafeInteger(pointerBaseline.revId)&&pointerBaseline.revId>0,'Active pointer unavailable');
 const pointer=JSON.parse(pointerBaseline.text);validatePointer(pointer);
 const ref=pointer.managedIndex;
 check(ref&&HEX.test(ref.sha256)&&ref.version===pointer.version&&ref.commit===pointer.commit&&ref.url===raw(INDEX_PREFIX+ref.sha256+'.json'),'Missing or invalid active managed-index reference; stop without full publish');
 check(indexBaseline?.exists===true&&indexBaseline.title===INDEX_PREFIX+ref.sha256+'.json'&&indexBaseline.contentModel==='json'&&sha256(indexBaseline.text)===ref.sha256,'Managed index exact hash/model mismatch');
 const index=JSON.parse(indexBaseline.text);
 check(index.schema===1&&index.version===pointer.version&&index.commit===pointer.commit&&index.manifestSha256===pointer.manifestSha256&&index.pointerBaseSha256===pointerBaseSha256(pointer)&&Array.isArray(index.entries),'Managed index stale or unbound; stop');
 check(canonical(index)===indexBaseline.text&&Object.keys(index).sort().join(',')==='commit,entries,manifestSha256,pointerBaseSha256,schema,version','Noncanonical or unexpected managed index data');
 const keys=new Set();for(const e of index.entries){validateEntry(e);const k=titleKey(e.title);check(!keys.has(k),'Duplicate managed index row');keys.add(k);}
 return {pointer,pointerBaseline,index};
}
export async function loadActiveIndex(api){
 const baseline=await api.readPage(POINTER);
 check(baseline?.exists&&baseline.contentModel==='json','No active pointer');
 const pointer=JSON.parse(baseline.text),ref=pointer.managedIndex;
 check(ref&&HEX.test(ref.sha256)&&ref.url===raw(INDEX_PREFIX+ref.sha256+'.json'),'Managed index missing; explicit verified bootstrap required');
 return validateActiveIndex(baseline,await api.readPage(INDEX_PREFIX+ref.sha256+'.json'));
}
export function diffManagedPlan(plan,active){
 const ops=planOps(plan),old=new Map(active.index.entries.map(e=>[e.title,e]));
 const managedUi=active.index.entries.filter(e=>Object.hasOwn(NATIVE_UI_MODELS,e.title));
 if(managedUi.length)check(managedUi.length===NATIVE_UI_TITLES.length&&plan.nativeUi?.schema===1&&NATIVE_UI_TITLES.every(t=>ops.get(t)?.phase==='stage-native-ui'&&ops.get(t)?.contentModel===NATIVE_UI_MODELS[t]),'Managed native UI cannot be silently dropped from incremental plan');
 const unchanged=[],changed=[],added=[];
 for(const op of ops.values()){
  const prior=old.get(op.title);
  if(prior&&prior.sha256===op.sha256&&prior.model===op.contentModel)unchanged.push({op,prior});
  else if(prior){check(!immutable(op.title),'Immutable resource changed at same address: '+op.title);changed.push({op,prior});}
  else added.push({op,prior:null});
 }
 const retired=active.index.entries.filter(e=>!ops.has(e.title));
 // Retired titles persist remotely, not in the current index. Reappearance
 // is rechecked as a new candidate: exact live match may be reused; divergent
 // history is an explicit conflict, never silently overwritten.
 return {unchanged,changed,added,retired,work:[...added,...changed].sort((a,b)=>[...plan.operations].findIndex(o=>o.title===a.op.title)-[...plan.operations].findIndex(o=>o.title===b.op.title)),previous:active.index.entries.map(e=>({title:e.title,sha256:e.sha256,contentModel:e.model,revId:e.revId}))};
}
export function classifyDeltaLive(item,live,{adoptSystemTitles=false}={}){
 const {op,prior}=item;
 check(live?.title===op.title&&typeof live.exists==='boolean','Exact live title required');
 if(!live.exists){check(!prior,'Managed page unexpectedly missing: '+op.title);return 'create';}
 check(live.contentModel===op.contentModel&&typeof live.text==='string'&&Number.isSafeInteger(live.revId),'Live model/revision mismatch: '+op.title);
 const hash=sha256(live.text);if(hash===op.sha256)return 'unchanged';
 if(adoptSystemTitles&&ADOPTABLE_SYSTEM_TITLES.has(op.title)){
  check(!immutable(op.title),'Immutable resource cannot be updated: '+op.title);
  return 'update';
 }
 check(prior&&prior.sha256===hash&&prior.model===live.contentModel&&prior.revId===live.revId,'Unmanaged/concurrently changed title: '+op.title);
 check(!immutable(op.title),'Immutable resource cannot be updated: '+op.title);
 return 'update';
}
export function completeDeltaIndex(plan,delta,records,targetPointer){
 const confirmed=verifyCheckpoint(records,plan,{expectedTitles:delta.work.map(i=>i.op.title)});
 const existing=delta.unchanged.map(i=>i.prior);
 const changed=delta.work.map(i=>entry(i.op,confirmed.get(i.op.title),plan));

 check(targetPointer.version===plan.version&&targetPointer.commit===plan.commit,'New pointer does not bind desired plan');
 return indexArtifact([...existing,...changed],targetPointer);
}
