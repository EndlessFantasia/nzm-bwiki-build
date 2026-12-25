import assert from 'node:assert/strict';
import {POINTER,sha256,bootstrapIndex,loadActiveIndex,diffManagedPlan,classifyDeltaLive} from './bwiki-managed-index.mjs';
import {bootstrapManagedIndex,publishIncremental,retryableReadError} from './bwiki-incremental-publish.mjs';
import {BwikiApiError} from './bwiki-api.mjs';
const op=(title,phase,contentModel,text)=>({title,phase,contentModel,text,sha256:sha256(text),bytes:Buffer.byteLength(text)});
const marker='<!-- NZM-BWIKI managed component route; source https://nzm-wiki.com/ -->\n';
const data=(text)=>op('MediaWiki:NZM/resource/data/'+sha256(text)+'.json','stage-native-resources','json',text);
const route=(title,text)=>op(title,'stage-routes','wikitext',marker+text);
const fixed=route('Weapons','{{#widget:NZM|route=/weapons}}');
const oldData=data('{"v":1}'),newData=data('{"v":2}'),added=route('Perks/Added','{{#widget:NZM|route=/perks/added}}');
const make=(version,commit,items)=>{
 const pointer={version,commit,manifest:'release-'+version,manifestSha256:sha256(version)};
 const pointerOp=op(POINTER,'activate-pointer','json',JSON.stringify(pointer,null,4));
 const ops=[...items,pointerOp];return {plan:{version,commit,sandbox:false,operations:ops},ops};
};
const A=make('a','a'.repeat(40),[fixed,oldData]),B=make('b','b'.repeat(40),[fixed,newData,added]);
const remote=new Map(),reads=[],writes=[],records=[];let rev=100,timeoutTitle=null,readFailureTitle=null,preFailureTitle=null,persistentReadTitle=null,thirdPartyTitle=null,persistentPreFailureTitle=null,afterWriteReadFailureTitle=null,postAttempts=[];
const put=(title,text,model)=>{const p={title,text,contentModel:model,exists:true,revId:++rev,startTimestamp:'2026-12-24T12:00:00Z',timestamp:'2026-12-24T12:00:00Z'};remote.set(title,p);return p;};
const api={
 readPage:async title=>{reads.push(title);if(persistentReadTitle===title)throw new BwikiApiError("http-567",{retryAfterMs:2000});if(readFailureTitle===title){readFailureTitle=null;throw new BwikiApiError('http-567',{retryAfterMs:1000});}return remote.get(title)||{title,exists:false,revId:null,startTimestamp:'2026-12-24T12:00:00Z'};},
 readPages:async titles=>Promise.all(titles.map(title=>api.readPage(title))),
 editPage:async fields=>{
  assert(fields.deferVerification===true);
  postAttempts.push(fields.title);const before=remote.get(fields.title);
  assert.equal(before?.revId??null,fields.baseline.revId);
  if(persistentPreFailureTitle===fields.title)throw new BwikiApiError('http-567',{uncertain:true,retryAfterMs:2000});
  if(preFailureTitle===fields.title){preFailureTitle=null;throw new BwikiApiError('http-567',{uncertain:true,retryAfterMs:2000});}
  if(thirdPartyTitle===fields.title){thirdPartyTitle=null;put(fields.title,'human edit',fields.contentModel);throw new BwikiApiError('transport-or-invalid-json',{uncertain:true});}
  const after=put(fields.title,fields.text,fields.contentModel);Object.assign(after,{parentId:before?.revId??0,user:'3494356482787443',comment:fields.summary});writes.push(fields.title);
  if(afterWriteReadFailureTitle===fields.title){afterWriteReadFailureTitle=null;readFailureTitle=fields.title;}
  if(timeoutTitle===fields.title){timeoutTitle=null;throw new BwikiApiError('transport-or-invalid-json',{uncertain:true});}
  return {status:'edited-unverified',title:fields.title,revId:after.revId};
 }
};
const checkpoint={record:async r=>records.push(r),backup:async()=> 'public-backup.json'};
const waits=[],recovery={sleep:async ms=>waits.push(ms),baseDelayMs:1,wafDelayMs:10,maxCooldownMs:10000};
for(const o of A.ops)put(o.title,o.text,o.contentModel);
const firstRecords=A.ops.map(o=>({version:A.plan.version,mode:o.title===POINTER?'activate':'stage',title:o.title,status:'verified',revId:remote.get(o.title).revId,sha256:o.sha256})).concat([{version:'a',mode:'stage',status:'complete'},{version:'a',mode:'activate',status:'complete'}]);
assert.throws(()=>bootstrapIndex(A.plan,firstRecords.slice(0,-1),remote.get(POINTER)),/must be complete/);
// Simulate a pointer POST committing while transport failed during bootstrap.
// The same invocation must reconcile without another POST.
timeoutTitle=POINTER;
const boot=await bootstrapManagedIndex({api,publication:A,records:firstRecords,checkpoint,recovery});
assert.equal(boot.status,'bootstrapped');assert.equal(writes.length,2);
assert.equal(postAttempts.filter(t=>t===POINTER).length,1);
assert.equal((await bootstrapManagedIndex({api,publication:A,records:firstRecords,checkpoint,recovery})).status,'already-bootstrapped');
assert.equal((await loadActiveIndex(api)).index.entries.length,2);
reads.length=0;writes.length=0;postAttempts.length=0;
timeoutTitle=added.title;preFailureTitle=newData.title;
const resumed=await publishIncremental({api,publication:B,checkpoint,log:()=>{},recovery});
assert.equal(resumed.status,'activated');assert.equal(resumed.added,2);assert.equal(resumed.unchanged,1);assert.equal(resumed.retired,1);
assert(!reads.includes(fixed.title)&&!reads.includes(oldData.title));
assert(remote.has(oldData.title));assert.equal(writes.length,4);assert(writes[2].startsWith('MediaWiki:NZM/index/'));assert.equal(writes[3],POINTER);
assert.equal(postAttempts.filter(t=>t===added.title).length,1); // commit-before-timeout recovered
assert.equal(postAttempts.filter(t=>t===newData.title).length,2); // confirmed missing then CAS retry
assert(waits.includes(2000)); // Retry-After honored
reads.length=0;writes.length=0;
assert.equal((await publishIncremental({api,publication:B,checkpoint,log:()=>{},recovery})).status,'already-active');
assert.equal(writes.length,0);assert(!reads.includes(fixed.title));
// Persistent 567 after ambiguous committed write: no blind POST replay, no
// pointer advance, bounded wait then uncertainty remains fatal.
const extra=route('Perks/Extra','new route');
const D=make('d','d'.repeat(40),[fixed,newData,added,extra]);
const originalRead=api.readPage;
api.readPage=async title=>{if(title===extra.title&&remote.has(title)){persistentReadTitle=title;}return originalRead(title);};
timeoutTitle=extra.title;postAttempts.length=0;
await assert.rejects(publishIncremental({api,publication:D,checkpoint,log:()=>{},recovery}),e=>e.uncertain===true&&!retryableReadError(e));
assert.equal(postAttempts.filter(t=>t===extra.title).length,1);
assert.equal((await loadActiveIndex(api)).pointer.version,'b');
api.readPage=originalRead;persistentReadTitle=null;
assert.equal((await publishIncremental({api,publication:D,checkpoint,log:()=>{},recovery})).status,'activated');
assert.equal(postAttempts.filter(t=>t===extra.title).length,1); // exact live skip on explicit replay
// Known successful POST followed by HTTP 567 GET: verify the returned revid
// after cooldown; never repeat a known acknowledged POST.
const ackPage=route('Perks/Ack','known acknowledgement'),F=make('f','f'.repeat(40),[fixed,newData,added,extra,ackPage]);
afterWriteReadFailureTitle=ackPage.title;postAttempts.length=0;
assert.equal((await publishIncremental({api,publication:F,checkpoint,log:()=>{},recovery})).status,'activated');
assert.equal(postAttempts.filter(t=>t===ackPage.title).length,1);
// Repeated failed-before-commit POST, but exact missing baseline freshly
// verified after every attempt: safe nonuncertain EX_TEMPFAIL75 equivalent.
const retryPage=route('Perks/Retry','safe retry'),G=make('g','1'.repeat(40),[fixed,newData,added,extra,ackPage,retryPage]);
persistentPreFailureTitle=retryPage.title;postAttempts.length=0;
await assert.rejects(publishIncremental({api,publication:G,checkpoint,log:()=>{},recovery:{...recovery,maxAttempts:2}}),e=>e.code==='http-567'&&!e.uncertain&&retryableReadError(e));
assert.equal(postAttempts.filter(t=>t===retryPage.title).length,2);assert(!remote.has(retryPage.title));
persistentPreFailureTitle=null;
// Ambiguous createonly timeout + read-replica lag returning missing + retry
// hitting articleexists: must verify exact created revision via readback.
const lagPage=route('Perks/LagCreate','replica lag create'),H=make('h','2'.repeat(40),[fixed,newData,added,extra,ackPage,lagPage]);
const realReadPages=api.readPages,realEditPage=api.editPage;
let lagPhase=0;
api.editPage=async args=>{
 if(args.title===lagPage.title){
  lagPhase++;
  if(lagPhase===1){const after=put(args.title,args.text,args.contentModel);Object.assign(after,{parentId:0,user:'3494356482787443',comment:args.summary});throw new BwikiApiError('transport-or-invalid-json',{uncertain:true});}
  if(lagPhase===2)throw new BwikiApiError('articleexists');
 }
 return realEditPage(args);
};
api.readPages=async(titles,opts)=>{
 if(titles.length===1&&titles[0]===lagPage.title&&lagPhase===1)return [{title:lagPage.title,exists:false,revId:null,text:null,contentModel:null}];
 return realReadPages(titles,opts);
};
assert.equal((await publishIncremental({api,publication:H,checkpoint,log:()=>{},recovery})).status,'activated');
assert.equal(lagPhase,2);
api.readPages=realReadPages;api.editPage=realEditPage;
// Concurrent third-party edit after unknown POST must fail rather than retry.
const other=route('Perks/Other','new other'),E=make('e','e'.repeat(40),[fixed,newData,added,extra,ackPage,other]);
thirdPartyTitle=other.title;postAttempts.length=0;
await assert.rejects(publishIncremental({api,publication:E,checkpoint,log:()=>{},recovery}),e=>e.code==='editconflict');
assert.equal(postAttempts.filter(t=>t===other.title).length,1);
assert.equal((await loadActiveIndex(api)).pointer.version,'h');
writes.length=0;const C=make('c','c'.repeat(40),[route('Weapons','changed route stub'),newData,added,extra,ackPage]);
put(fixed.title,'Human edit',fixed.contentModel);
await assert.rejects(publishIncremental({api,publication:C,checkpoint,log:()=>{},recovery}),/concurrently changed title/);assert.equal(writes.length,0);
// Explicit HTTP read error is retryable; post-edit readback failure is not.
assert(retryableReadError(new BwikiApiError('http-567',{retryAfterMs:1000})));
assert(!retryableReadError(new BwikiApiError('http-567',{uncertain:true,retryAfterMs:1000})));
const active=await loadActiveIndex(api);
assert.throws(()=>classifyDeltaLive({op:fixed,prior:active.index.entries.find(e=>e.title===fixed.title)},{title:fixed.title,exists:false}),/unexpectedly missing/);
const bad={...remote.get(POINTER)};remote.set(POINTER,{...bad,text:JSON.stringify({version:'b',commit:'b'.repeat(40),manifest:'none',manifestSha256:sha256('none')})});
await assert.rejects(publishIncremental({api,publication:B,checkpoint,log:()=>{}}),/bootstrap required/);
console.log('Managed incremental A→B, bootstrap timeout, delta-only reads, retired preservation, partial replay, conflict and no-index fail-closed passed');
