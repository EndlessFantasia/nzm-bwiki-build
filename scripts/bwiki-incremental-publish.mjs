import {canonicalWikiJson} from './bwiki-wikitext.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {BwikiApiClient,BwikiApiError} from './bwiki-api.mjs';
import {loadPublication,newCheckpoint} from './bwiki-publish.mjs';
import {POINTER,ADOPTABLE_SYSTEM_TITLES,sha256,bootstrapIndex,loadActiveIndex,diffManagedPlan,classifyDeltaLive,completeDeltaIndex,pointerWithIndex,pointerBaseSha256} from './bwiki-managed-index.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const UID='3494356482787443';
const check=(x,m)=>{if(!x)throw new Error(m);};
const same=(page,title,text,model)=>page?.exists===true&&page.title===title&&page.text===text&&page.contentModel===model&&Number.isSafeInteger(page.revId)&&page.revId>0;
const pointerText=p=>canonicalWikiJson(p);
const transient=new Set(['http-567','http-514','http-429','http-500','http-502','http-503','http-504','maxlag','ratelimited','readonly','transport-or-invalid-json','retry-after-exceeds-ci-budget']);
export function retryableReadError(e){return e instanceof BwikiApiError&&!e.uncertain&&transient.has(e.code);}
function errorRecord(e){return {status:'failure',code:e instanceof BwikiApiError?e.code:'publication-conflict-or-invalid',uncertain:e instanceof BwikiApiError&&e.uncertain,retryable:retryableReadError(e),...(Number.isSafeInteger(e?.retryAfterMs)?{retryAfterMs:e.retryAfterMs}:{})};}
async function readFreshPointer(api,baseline){
 const live=await api.readPage(POINTER);
 check(same(live,POINTER,baseline.text,'json')&&live.revId===baseline.revId,'Active pointer changed concurrently; stop without activation');
 return live;
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const recoverable=e=>e instanceof BwikiApiError&&transient.has(e.code);
const sameBaseline=(live,baseline)=>live?.title===baseline.title&&live.exists===baseline.exists&&(!live.exists||live.revId===baseline.revId&&live.text===baseline.text&&live.contentModel===baseline.contentModel);
function uncertain(error){return new BwikiApiError(error instanceof BwikiApiError?error.code:'post-edit-verification-failed',{uncertain:true,retryAfterMs:error instanceof BwikiApiError?error.retryAfterMs:null});}
async function writeVerified(api,fields,{checkpoint,recovery={}}={}){
 const {sleep=delay,maxAttempts=3,maxReads=3,maxCooldownMs=300000,baseDelayMs=5000,wafDelayMs=60000}=recovery;
 let baseline=fields.baseline,acks=null,totalCooldown=0,waits=0,hadAmbiguous=false;
 async function cooldown(error){
  const floor=['http-567','http-514','http-429','ratelimited'].includes(error?.code)?wafDelayMs:baseDelayMs;
  const ms=Math.max(error?.retryAfterMs??0,floor*Math.pow(2,Math.min(waits++,5)));
  if(ms>maxCooldownMs-totalCooldown)throw uncertain(error);
  totalCooldown+=ms;
  await checkpoint?.record({title:fields.title,status:'recovery-cooldown',code:error?.code||'transport-or-invalid-json',retryAfterMs:ms});
  await sleep(ms);
 }
 function confirmed(live){
  if(!same(live,fields.title,fields.text,fields.contentModel))return false;
  if(acks!==null)return live.revId===acks;
  // A lost POST response has no returned revid; confirm a newly created
  // exact revision attributed to this release, not an unrelated same-text edit.
  return live.revId>(baseline.revId??0)&&live.parentId===(baseline.exists?baseline.revId:0)&&live.user===UID&&live.comment===fields.summary;
 }
 for(let attempt=1;attempt<=maxAttempts;attempt++){
  let failure;
  try{
   const result=await api.editPage({...fields,baseline,deferVerification:true});
   if(result.status!=='edited-unverified'||result.title!==fields.title||!Number.isSafeInteger(result.revId)||result.revId<=0)throw new BwikiApiError('edit-result-unverified',{uncertain:true});
   acks=result.revId;
   try{
    const live=await api.readPage(fields.title);
    if(confirmed(live))return result;
    if(!sameBaseline(live,baseline))throw new BwikiApiError('post-edit-verification-failed',{uncertain:true});
    failure=new BwikiApiError('transport-or-invalid-json',{uncertain:true});
   }catch(error){if(!recoverable(error))throw error;failure=uncertain(error);}
  }catch(error){
   if(!recoverable(error)&&!(hadAmbiguous&&error instanceof BwikiApiError&&(error.code==='editconflict'||error.code==='articleexists')))throw error;
   failure=error;
  }
  hadAmbiguous ||= !!failure.uncertain;
  let safeRetry=false;
  // Acknowledged revision may only be read back, never written again.
  for(let readAttempt=0;readAttempt<maxReads;readAttempt++){
   await cooldown(failure);
   let live;
   try{live=(await api.readPages([fields.title],{includeAttribution:true}))[0];}
   catch(error){if(!recoverable(error))throw uncertain(error);failure=uncertain(error);continue;}
   if(confirmed(live)){
    await checkpoint?.record({title:fields.title,status:'recovered-verified',revId:live.revId,sha256:sha256(fields.text)});
    return {status:'edited-unverified',title:fields.title,revId:live.revId};
   }
   if(!sameBaseline(live,baseline))throw new BwikiApiError('editconflict',{uncertain:false});
   // Old baseline is still current. A known-success response means the
   // read may lag; never repeat that POST. With unknown/failed-before-commit
   // response, fresh exact CAS baseline permits another attempt safely.
   if(acks!==null){failure=new BwikiApiError('transport-or-invalid-json',{uncertain:true});continue;}
   if(failure.code==='editconflict'||failure.code==='articleexists')throw failure;
   baseline=live;safeRetry=true;
   await checkpoint?.record({title:fields.title,status:'recovery-baseline-confirmed',baselineRevId:baseline.revId,sha256:sha256(fields.text)});
   break;
  }
  if(!safeRetry)throw uncertain(failure);
  if(attempt===maxAttempts)throw new BwikiApiError(failure.code,{uncertain:false,retryAfterMs:failure.retryAfterMs});
 }
 throw new BwikiApiError('transport-or-invalid-json',{uncertain:true});
}async function immutableIndex(api,artifact,checkpoint,recovery){
 const live=await api.readPage(artifact.title);
 check(live.title===artifact.title,'Managed index canonical title mismatch');
 if(live.exists){check(same(live,artifact.title,artifact.text,'json'),'Immutable managed index conflict');return live.revId;}
 await checkpoint.record({title:artifact.title,status:'pending-index',sha256:artifact.sha256,baselineRevId:null});
 const result=await writeVerified(api,{title:artifact.title,text:artifact.text,contentModel:'json',baseline:live,summary:'NZM Wiki immutable managed index'},{checkpoint,recovery});
 await checkpoint.record({title:artifact.title,status:'verified-index',revId:result.revId,sha256:artifact.sha256});
 return result.revId;
}
async function activate(api,baseline,pointer,checkpoint,recovery){
 const text=pointerText(pointer),fresh=await readFreshPointer(api,baseline);
 if(fresh.text===text)return fresh.revId;
 const backupFile=await checkpoint.backup({title:POINTER},fresh);
 await checkpoint.record({title:POINTER,status:'pending',baselineRevId:fresh.revId,baselineSha256:sha256(fresh.text),sha256:sha256(text),backupFile});
 const result=await writeVerified(api,{title:POINTER,text,contentModel:'json',baseline:fresh,summary:'NZM Wiki activate verified incremental release '+pointer.version},{checkpoint,recovery});
 await checkpoint.record({title:POINTER,status:'verified',revId:result.revId,sha256:sha256(text),backupFile});return result.revId;
}
export async function bootstrapManagedIndex({api,publication,records,checkpoint,recovery,adoptSystemTitles=false}){
 const live=await api.readPage(POINTER);
 // If bootstrap pointer POST committed but the response/readback timed out,
 // resume as a read-only exact verification rather than creating a new index.
 if(live.exists&&JSON.parse(live.text).managedIndex){
  const active=await loadActiveIndex(api),desired=JSON.parse(publication.ops.find(o=>o.title===POINTER).text),delta=diffManagedPlan(publication.plan,active);
  check(pointerBaseSha256(desired)===active.index.pointerBaseSha256&&!delta.work.length&&!delta.retired.length,'Existing index does not match the explicitly verified bootstrap release');
  await checkpoint.record({status:'complete',pointerRevId:active.pointerBaseline.revId,indexSha256:active.pointer.managedIndex.sha256});
  return {status:'already-bootstrapped',pointerRevId:active.pointerBaseline.revId,indexSha256:active.pointer.managedIndex.sha256};
 }
 const liveOverrides=new Map();
 if(adoptSystemTitles){
  const systemTitles=publication.ops.map(o=>o.title).filter(t=>ADOPTABLE_SYSTEM_TITLES.has(t));
  if(systemTitles.length){
   const livePages=await api.readPages(systemTitles);
   for(const page of livePages)if(page?.exists)liveOverrides.set(page.title,page);
  }
 }
 const prepared=bootstrapIndex(publication.plan,records,live,{liveOverrides});
 await immutableIndex(api,prepared.artifact,checkpoint,recovery);
 const revId=await activate(api,live,prepared.pointer,checkpoint,recovery);
 await checkpoint.record({status:'complete',pointerRevId:revId,indexSha256:prepared.artifact.sha256});
 return {status:'bootstrapped',pointerRevId:revId,indexSha256:prepared.artifact.sha256,adoptedSystemTitles:[...liveOverrides.keys()]};
}
export async function publishIncremental({api,publication,checkpoint,assertSource=async()=>{},log=console.log,recovery,dryRun=false,adoptSystemTitles=false}){
 const active=await loadActiveIndex(api),{plan,ops}=publication;
 const delta=diffManagedPlan(plan,active),byTitle=new Map(ops.map(op=>[op.title,op]));
 const pointerOp=byTitle.get(POINTER);check(pointerOp&&sha256(pointerOp.text)===pointerOp.sha256,'Exact desired pointer unavailable');
 const targetPointer=JSON.parse(pointerOp.text);
 check(targetPointer.version===plan.version&&targetPointer.commit===plan.commit&&!targetPointer.managedIndex,'Desired pointer invalid');
 const counts={added:delta.added.length,changed:delta.changed.length,unchanged:delta.unchanged.length,retired:delta.retired.length};
 log('Managed delta: '+JSON.stringify(counts));
 if(dryRun){
  return {status:'dry-run',...counts,addedTitles:delta.added.map(i=>i.op.title),changedTitles:delta.changed.map(i=>i.op.title),retiredTitles:delta.retired.map(e=>e.title)};
 }
 // Re-running an already activated pinned plan must not produce a fresh
 // managed index or pointer revision. Confirm exact pointer manifest binding.
 if(!delta.work.length&&!delta.retired.length&&active.pointer.version===plan.version&&active.pointer.commit===plan.commit&&active.index.pointerBaseSha256===pointerBaseSha256(targetPointer)){
  await checkpoint.record({status:'complete',pointerRevId:active.pointerBaseline.revId,indexSha256:active.pointer.managedIndex.sha256,...counts});
  return {status:'already-active',...counts};
 }
 const records=[];
 // Local full-plan operations were already validated; only missing/changed
 // candidates touch the remote API. Existing unchanged rows are never read.
 const items=delta.work.map(item=>({...item,op:byTitle.get(item.op.title)}));
 const phaseOrder=['stage-native-resources','stage-loader','stage-native-ui','stage-routes','stage-navigation','activate-homepage'];
 items.sort((a,b)=>phaseOrder.indexOf(a.op.phase)-phaseOrder.indexOf(b.op.phase));
 for(let i=0;i<items.length;){
  let group=[],bytes=0;
  while(i<items.length&&group.length<20&&(group.length===0||bytes+items[i].op.bytes<=4*1024*1024)){group.push(items[i++]);bytes+=group.at(-1).op.bytes;}
  // Pointer guard before each mutating group. Actions concurrency must also
  // serialize deploy jobs; CAS is the final protection against stale writers.
  await readFreshPointer(api,active.pointerBaseline);
  const livePages=await api.readPages(group.map(item=>item.op.title));
  const decisions=group.map((item,j)=>({item,live:livePages[j],decision:classifyDeltaLive(item,livePages[j],{adoptSystemTitles})}));
  // All candidates in this group must classify successfully before any write.
  for(const {item:{op},live,decision} of decisions){
   let revId=live.revId,backupFile;
   if(decision!=='unchanged'){
    if(decision==='update')backupFile=await checkpoint.backup(op,live);
    await checkpoint.record({title:op.title,status:'pending',baselineRevId:live.revId,baselineSha256:live.exists?sha256(live.text):null,sha256:op.sha256,backupFile});
    // Existing API performs exact revision/text/model post-write readback.
    // Ambiguous failures stop; fresh rerun against the same active index
    // treats an already committed exact desired revision as unchanged.
    const result=await writeVerified(api,{title:op.title,text:op.text,baseline:live,contentModel:op.contentModel,summary:'NZM Wiki incremental release '+plan.version},{checkpoint,recovery});
    revId=result.revId;
   }
   const record={version:plan.version,mode:'stage',title:op.title,status:decision==='unchanged'?'unchanged':'verified',revId,sha256:op.sha256};
   await checkpoint.record({...record,backupFile});records.push(record);
   log(record.status+': '+op.title+' rev '+revId);
  }
 }
 const artifact=completeDeltaIndex(plan,delta,records,targetPointer);
 await assertSource(plan.commit);
 await readFreshPointer(api,active.pointerBaseline);
 await immutableIndex(api,artifact,checkpoint,recovery);
 // Final source/head and active revision check after immutable index write.
 await assertSource(plan.commit);
 const revId=await activate(api,active.pointerBaseline,pointerWithIndex(targetPointer,artifact),checkpoint,recovery);
 await checkpoint.record({status:'complete',pointerRevId:revId,indexSha256:artifact.sha256,...counts});
 return {status:'activated',pointerRevId:revId,indexSha256:artifact.sha256,...counts};
}
function args(argv){
 const out={verified:[]};
 for(let i=0;i<argv.length;){
  const key=argv[i++];
  if(key==='--bootstrap'){check(!out.bootstrap,'Duplicate bootstrap');out.bootstrap=true;continue;}
  if(key==='--dry-run'){check(!out.dryRun,'Duplicate dry-run');out.dryRun=true;continue;}
  if(key==='--adopt-system-ui'){check(!out.adoptSystemTitles,'Duplicate adopt-system-ui');out.adoptSystemTitles=true;continue;}
  const value=argv[i++];check(value&&['--plan','--checkpoint','--verified-checkpoint'].includes(key),'Invalid incremental argument');
  if(key==='--verified-checkpoint')out.verified.push(value);else {check(!out[key],'Duplicate argument');out[key]=value;}
 }
 check(out['--plan']&&out['--checkpoint'],'Required --plan and --checkpoint');
 check(!(out.bootstrap&&out.dryRun),'Cannot combine --bootstrap and --dry-run');
 check(out.bootstrap?out.verified.length>0:out.verified.length===0,'Verified checkpoints only with explicit --bootstrap');
 return out;
}
function cachePath(value){
 const cache=path.join(ROOT,'.cache'),target=path.resolve(ROOT,value),r=path.relative(cache,target);
 check(r&&!r.startsWith('..'+path.sep)&&r!=='..'&&!path.isAbsolute(r),'Path must be under isolated .cache/');
 return target;
}
async function assertCurrentSource(commit){
 const headers={Accept:'application/vnd.github+json','User-Agent':'NZM-Wiki-Build'};
 if(process.env.GITHUB_TOKEN)headers.Authorization='Bearer '+process.env.GITHUB_TOKEN;
 const response=await fetch('https://api.github.com/repos/EndlessFantasia/nzm-wiki/git/ref/heads/main',{headers,redirect:'error',signal:AbortSignal.timeout(20000)});
 check(response.ok,'Cannot confirm source main head; stop before activation');
 const info=await response.json();check(info.object?.sha===commit,'Main content advanced during deployment; do not activate stale release');
}
async function main(){
 const a=args(process.argv.slice(2)),env=process.env;
 const actions=env.GITHUB_ACTIONS==='true'&&env.CI==='true'&&env.GITHUB_REF==='refs/heads/main'&&env.BWIKI_PROTECTED_DEPLOY==='1';
 const bootstrapLocal=a.bootstrap&&env.BWIKI_LOCAL_DEPLOY==='1'&&!env.CI&&!env.GITHUB_ACTIONS&&!env.GITHUB_REF;
 const dryRunLocal=a.dryRun&&env.BWIKI_LOCAL_DEPLOY==='1'&&!env.CI&&!env.GITHUB_ACTIONS&&!env.GITHUB_REF;
 check(actions||bootstrapLocal||dryRunLocal,'Protected Actions or explicit one-time local bootstrap/dry-run required');
 check(env.BWIKI_SESSDATA,'Missing authorized session');
 const checkpointDir=cachePath(a['--checkpoint']);await fs.mkdir(checkpointDir,{recursive:true});
 try{
  const publication=await loadPublication(cachePath(a['--plan']),'stage'),plan=publication.plan;
  check(/^[a-f0-9]{40}$/.test(env.BWIKI_RELEASE_SOURCE_SHA||'')&&plan.commit===env.BWIKI_RELEASE_SOURCE_SHA,'Release source must match explicitly pinned commit');
  const checkpoint=await newCheckpoint(checkpointDir,a.bootstrap?'activate':'stage',plan.version);
  const allowWrite=!a.dryRun;
  const api=new BwikiApiClient({cookie:'SESSDATA='+env.BWIKI_SESSDATA,expectedUser:UID,allowWrite,allowLocalWrite:bootstrapLocal,minIntervalMs:2500,timeoutMs:60000,maxPageBytes:2*1024*1024-1});
  const identity=await api.authenticate();check(identity.name===UID&&(!allowWrite||['edit','editinterface','createpage'].every(r=>identity.rights.includes(r))),'Intended publisher lacks permissions');
  let result;
  if(a.bootstrap){
   const records=[];
   for(const filename of a.verified){const text=await fs.readFile(cachePath(filename),'utf8');for(const line of text.split(/\r?\n/).filter(Boolean))records.push(JSON.parse(line));}
   result=await bootstrapManagedIndex({api,publication,records,checkpoint,adoptSystemTitles:!!a.adoptSystemTitles});
  }else result=await publishIncremental({api,publication,checkpoint,assertSource:assertCurrentSource,dryRun:!!a.dryRun,adoptSystemTitles:!!a.adoptSystemTitles});
  console.log(JSON.stringify(result));
 }catch(error){
  // Public-safe diagnostics only; never save response/body/session/headers.
  const safe=errorRecord(error);await fs.writeFile(path.join(checkpointDir,'failure.json'),JSON.stringify(safe,null,2));
  console.error(error instanceof BwikiApiError?error.message:'Incremental publication stopped: '+(error instanceof Error?error.message:'unknown failure'));
  process.exitCode=safe.retryable?75:1;
 }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{console.error('Incremental publication preflight failed');process.exitCode=1;});
