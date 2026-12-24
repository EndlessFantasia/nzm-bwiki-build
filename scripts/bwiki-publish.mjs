import {NATIVE_UI_MODELS,NATIVE_UI_TITLES} from './bwiki-native-ui.mjs';
import {buildImportXml} from './bwiki-import-xml.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {BwikiApiClient,BwikiApiError} from './bwiki-api.mjs';
import {canonicalWikiText} from './bwiki-wikitext.mjs';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const EXPECTED_USER='3494356482787443';
const MAX_PAGE=2*1024*1024-1;
const MAX_BATCH=20;
const STAGE=['stage-native-resources','stage-loader','stage-native-ui','stage-routes'];
const ACTIVATE=['activate-pointer','stage-navigation','activate-homepage'];
const RESOURCE=/^MediaWiki:NZM\/resource\/(?:js\/[0-9a-f]{64}\.js|css\/[0-9a-f]{64}\.css|(?:data|shards)\/[0-9a-f]{64}\.(?:json|txt))$/;
const RELEASE=/^MediaWiki:NZM\/release\/[a-zA-Z0-9.-]+\/[0-9a-f]{64}\.json$/;
const ENGLISH_ROUTE=/^[A-Z][a-z0-9-]*(?:\/[^\x00-\x1f\x7f%#<>\[\]{}|\\:]+)*$/u;
const HOME='\u9996\u9875';
const digest=text=>crypto.createHash('sha256').update(text,'utf8').digest('hex');
const hashPattern=/^[0-9a-f]{64}$/;
const marker='<!-- NZM-BWIKI managed component route; source https://nzm-wiki.com/ -->\n';
function check(condition,message){if(!condition)throw new Error(message);}
function immutable(title){return RESOURCE.test(title)||RELEASE.test(title);}
function inside(base,relative){const target=path.resolve(base,relative),rel=path.relative(base,target);check(rel&&!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep),'Artifact path escaped release directory');return target;}
async function regularFile(base,relative){
 const file=inside(base,relative),st=await fs.lstat(file);check(st.isFile()&&!st.isSymbolicLink(),'Artifact is not a regular file');
 const realBase=await fs.realpath(base),realFile=await fs.realpath(file);inside(realBase,path.relative(realBase,realFile));return file;
}
async function readJson(file){return JSON.parse(await fs.readFile(file,'utf8'));}
function validateTitle(op,sandbox){
 const {title,phase,contentModel}=op;
 check(typeof title==='string'&&Buffer.byteLength(title)<=255&&!/[\x00-\x1f\x7f%#<>\[\]{}|\\]/u.test(title)&&title.split('/').every(s=>s&&s!=='.'&&s!=='..'),'Invalid publication title');
 if(phase==='stage-native-resources'){check(immutable(title),'Resource outside immutable native namespace');const ext=title.split('.').at(-1);check(contentModel===({js:'javascript',css:'css',json:'json',txt:'text'})[ext],'Resource content model mismatch');}
 else if(phase==='stage-loader'){check(sandbox?((title==='MediaWiki:NZM/Sandbox/Loader.js'&&contentModel==='javascript')||(title==='Widget:NZM-Sandbox'&&contentModel==='wikitext')):((title==='MediaWiki:NZM/Loader.js'&&contentModel==='javascript')||(title==='Widget:NZM'&&contentModel==='wikitext')),'Invalid loader or Widget title');}
 else if(!sandbox&&phase==='stage-native-ui'){check(Object.hasOwn(NATIVE_UI_MODELS,title)&&NATIVE_UI_MODELS[title]===contentModel,'Invalid managed native UI title/model');}
 else if(phase==='stage-routes'){const route=sandbox?title.slice('NZM-Sandbox/'.length):title;check((!sandbox||title.startsWith('NZM-Sandbox/'))&&(ENGLISH_ROUTE.test(route)||(sandbox&&route===HOME))&&contentModel==='wikitext','Route title outside permitted publication namespace');}
 else if(!sandbox&&phase==='stage-navigation'){check(title==='MediaWiki:Sidebar'&&contentModel==='wikitext','Invalid navigation title');}
 else if(!sandbox&&phase==='activate-pointer'){check(title==='MediaWiki:NZM/ActiveRelease.json'&&contentModel==='json','Invalid pointer title');}
 else if(!sandbox&&phase==='activate-homepage'){check(title===HOME&&contentModel==='wikitext','Invalid homepage title');}
 else throw new Error('Publication phase not permitted');
}
export async function loadPublication(planFile,mode){
 check(['sandbox','stage','activate'].includes(mode),'Invalid publication mode');
 const plan=await readJson(planFile),base=path.dirname(path.resolve(planFile)),workspace=path.join(base,'workspace');
 check(plan.schema===1&&plan.mode==='production-plan-only'&&plan.native&&(mode==='sandbox')===plan.sandbox,'Native plan mode mismatch');
 check(/^[a-zA-Z0-9.-]{1,120}$/.test(plan.version)&&Array.isArray(plan.operations)&&plan.operations.length>0,'Invalid native release plan');
 const ops=[],seen=new Set();
 for(const op of plan.operations){
  validateTitle(op,plan.sandbox);const titleKey=op.title.replaceAll('_',' ').replace(/\s+/g,' ').toLowerCase();check(!seen.has(titleKey),'Duplicate normalized title');seen.add(titleKey);
  check(hashPattern.test(op.sha256)&&Number.isSafeInteger(op.bytes)&&op.bytes<=MAX_PAGE&&op.bytes>=0,'Invalid planned bytes/hash');
  const file=await regularFile(workspace,op.workspaceFile);const text=await fs.readFile(file,'utf8');
  check(text===canonicalWikiText(text)&&Buffer.byteLength(text)===op.bytes&&digest(text)===op.sha256,'Canonical page/hash mismatch: '+op.title);
  if(op.phase==='stage-routes'||op.phase==='activate-homepage')check(text.startsWith(marker),'Missing managed route marker: '+op.title);
  ops.push({...op,text});
 }
 check(ops.some(o=>o.title===plan.native.manifestTitle&&o.sha256===plan.native.manifestSha256&&o.phase==='stage-native-resources'),'Manifest missing from release operations');
 const metadata=new Map(ops.filter(o=>o.phase==='stage-native-resources').map(o=>[o.title,o]));
 check(Array.isArray(plan.native.nativeItems)&&plan.native.nativeItems.length===metadata.size,'Native resource inventory incomplete');
 for(const item of plan.native.nativeItems){const op=metadata.get(item.title);check(op&&op.sha256===item.sha256&&op.contentModel===item.contentModel&&op.bytes===item.bytes,'Native resource inventory mismatch');}
 check(ops.filter(o=>o.phase==='stage-loader').length===2&&ops.some(o=>o.phase==='stage-routes'),'Loader, Widget and route operations required');
 const nativeUiOps=ops.filter(o=>o.phase==='stage-native-ui');
 if(plan.nativeUi||nativeUiOps.length){
  check(!plan.sandbox&&plan.nativeUi?.schema===1&&Array.isArray(plan.nativeUi.titles)&&plan.nativeUi.titles.length===NATIVE_UI_TITLES.length&&NATIVE_UI_TITLES.every(t=>plan.nativeUi.titles.includes(t))&&nativeUiOps.length===NATIVE_UI_TITLES.length&&NATIVE_UI_TITLES.every(t=>nativeUiOps.some(o=>o.title===t)),'Managed host UI inventory incomplete');
 }
 const order=STAGE.concat(ACTIVATE);ops.sort((a,b)=>order.indexOf(a.phase)-order.indexOf(b.phase)||(a.title===plan.native.manifestTitle?1:b.title===plan.native.manifestTitle?-1:a.title.localeCompare(b.title)));
 if(!plan.sandbox){
  check(ops.filter(o=>o.phase==='activate-pointer').length===1&&ops.filter(o=>o.phase==='activate-homepage').length===1,'Pointer and homepage required');
  const pointer=JSON.parse(ops.find(o=>o.phase==='activate-pointer').text);
  check(pointer.version===plan.version&&pointer.manifest===plan.native.manifestUrl&&pointer.manifestSha256===plan.native.manifestSha256&&pointer.runtime===plan.native.runtime&&pointer.style===plan.native.style,'Pointer does not identify exact staged release');
 }
 return {plan,ops};
}
function priorIndex(previous){
 const map=new Map();
 for(const op of previous?.operations||[]){if(typeof op.title==='string'&&hashPattern.test(op.sha256)&&typeof op.contentModel==='string')map.set(op.title,op);}
 return map;
}
function approvedIndex(approvals){
 const map=new Map();for(const item of approvals?.pages||[]){check([HOME,'MediaWiki:Sidebar',...NATIVE_UI_TITLES].includes(item.title)&&hashPattern.test(item.sha256)&&Number.isSafeInteger(item.revId)&&item.revId>0&&!map.has(item.title),'Invalid reviewed replacement');map.set(item.title,item);}return map;
}
export function classify(op,baseline,previous,approved){
 check(baseline?.title===op.title&&typeof baseline.exists==='boolean','Canonical BWIKI title mismatch: '+op.title);
 if(!baseline.exists)return 'create';
 check(typeof baseline.text==='string'&&Number.isSafeInteger(baseline.revId)&&baseline.revId>0,'Invalid live baseline: '+op.title);
 if(baseline.contentModel!==op.contentModel)throw new Error('Content model conflict: '+op.title);
 const hash=digest(baseline.text);
 if(hash===op.sha256&&baseline.text===op.text)return 'unchanged';
 if(immutable(op.title))throw new Error('Immutable resource conflict: '+op.title);
 if(previous?.sha256===hash&&previous.contentModel===baseline.contentModel)return 'update';
 if([HOME,'MediaWiki:Sidebar',...NATIVE_UI_TITLES].includes(op.title)&&approved?.sha256===hash&&approved.revId===baseline.revId)return 'update';
 throw new Error('Existing unmanaged or changed title: '+op.title);
}
export async function newCheckpoint(directory,mode,version){
 await fs.mkdir(directory,{recursive:true});
 const file=path.join(directory,'checkpoint.jsonl');
 const record=entry=>fs.appendFile(file,JSON.stringify({version,mode,...entry})+'\n','utf8');
 async function backup(op,baseline){
  const name=digest(op.title)+'-'+baseline.revId+'.json',relative='backups/'+name;
  const target=inside(directory,relative),payload=JSON.stringify({title:op.title,revId:baseline.revId,timestamp:baseline.timestamp,contentModel:baseline.contentModel,text:baseline.text,sha256:digest(baseline.text)});
  await fs.mkdir(path.dirname(target),{recursive:true});
  try{await fs.writeFile(target,payload,{encoding:'utf8',flag:'wx'});}catch(error){if(error.code!=='EEXIST'||await fs.readFile(target,'utf8')!==payload)throw new Error('Checkpoint backup collision');}
  return relative;
 }
 return {record,backup};
}
export async function publish({api,publication,mode,previous,approvals,checkpoint,batchSize=MAX_BATCH,maxBatches=Infinity,bulkImport=false,bulkResources=false,log=console.log}){
 check(Number.isSafeInteger(batchSize)&&batchSize>=1&&batchSize<=MAX_BATCH,'Invalid batch size');
 check(maxBatches===Infinity||Number.isSafeInteger(maxBatches)&&maxBatches>=1,'Invalid batch count');
 const {plan,ops}=publication,prior=priorIndex(previous),approved=approvedIndex(approvals);
 check(!bulkImport||(mode==='stage'&&!plan.sandbox),'Bulk XML import only for production stage routes');
 check(!bulkResources||(mode==='stage'||mode==='sandbox'),'Bulk resource import only for staged immutable resources');
 const identity=await api.authenticate();check(identity.name===EXPECTED_USER,'Wrong BWIKI account');
 for(const right of ['edit','createpage','editinterface','editwidgets'])check(identity.rights.includes(right),'Missing required permission: '+right);
 if(identity.rateMetadata)log('Verified rate metadata: '+JSON.stringify(identity.rateMetadata));
 const stage=ops.filter(o=>STAGE.includes(o.phase)),activation=ops.filter(o=>ACTIVATE.includes(o.phase));
 let edited=0,unchanged=0,batches=0,processed=0;
 async function baselines(items){
  if(!items.length)return [];
  const result=[];let group=[],bytes=0;
  const flush=async()=>{
   if(!group.length)return;
   const pages=await api.readPages(group.map(op=>op.title));
   check(pages.length===group.length,'Incomplete publication read batch');
   for(let i=0;i<group.length;i++){const op=group[i],live=pages[i],decision=classify(op,live,prior.get(op.title),approved.get(op.title));result.push({op,live,decision});}
   group=[];bytes=0;
  };
  // Native JS/CSS/data are large; cap expected payload size as well as page
  // count. Route stubs (the great majority) use full 20-title batches.
  for(const op of items){if(group.length&&(group.length>=MAX_BATCH||bytes+op.bytes>4*1024*1024))await flush();group.push(op);bytes+=op.bytes;}
  await flush();return result;
 }
 async function apply(items){
  // Resolve every baseline for the outer batch before making its first write.
  const prepared=await baselines(items);
  let pending=[],pendingBytes=0;
  async function verifyPending(){
   if(!pending.length)return;
   try{
    const pages=await api.readPages(pending.map(({op})=>op.title));
    check(pages.length===pending.length,'Incomplete deferred verification batch');
    for(let i=0;i<pending.length;i++){
     const {op,revId}=pending[i],page=pages[i];
     if(page.title!==op.title||!page.exists||page.revId!==revId||page.contentModel!==op.contentModel||page.text!==op.text||digest(page.text)!==op.sha256)throw new BwikiApiError('post-edit-verification-failed',{uncertain:true});
    }
   }catch(error){
    for(const {op,revId} of pending)await checkpoint.record({title:op.title,status:'verification-failed',revId,sha256:op.sha256,code:error instanceof BwikiApiError?error.code:'publication-error',uncertain:true});
    // The edit response was successful; do not replay it after a failed
    // readback. A subsequent run must re-read the exact public revision.
    throw new BwikiApiError(error instanceof BwikiApiError?error.code:'post-edit-verification-failed',{uncertain:true,retryAfterMs:error instanceof BwikiApiError?error.retryAfterMs:null});
   }
   for(const {op,revId,backupFile} of pending){
    edited++;await checkpoint.record({title:op.title,status:'verified',revId,sha256:op.sha256,backupFile});log('verified: '+op.title+' rev '+revId);
   }
   pending=[];pendingBytes=0;
  }
  for(let i=0;i<prepared.length;i++){
   const {op,live,decision}=prepared[i];
   const resourceImport=bulkResources&&decision==='create'&&op.phase==='stage-native-resources'&&immutable(op.title);
   const routeImport=bulkImport&&decision==='create'&&op.phase==='stage-routes';
   const importSummary='NZM Wiki initial managed '+(resourceImport?'resources ':'routes ')+plan.version;
   // Exact XML-escaped byte budget. A resource that cannot fit alone follows
   // the normal CAS edit path; do not alter the immutable release payload.
   const fitsResource=group=>{
    try{buildImportXml(group,{author:EXPECTED_USER,summary:importSummary,timestamp:'2026-01-01T00:00:00Z',resources:true});return true;}
    catch(error){if(error.message==='XML import exceeds 1 MiB')return false;throw error;}
   };
   if(routeImport||(resourceImport&&fitsResource([op]))){
    await verifyPending();
    const group=[op];
    while(i+1<prepared.length&&group.length<20&&prepared[i+1].decision==='create'&&prepared[i+1].op.phase===op.phase){
     const next=prepared[i+1].op;if(resourceImport&&(!immutable(next.title)||!fitsResource([...group,next])))break;
     group.push(next);i++;
    }
    for(const item of group)await checkpoint.record({title:item.title,status:'import-pending',sha256:item.sha256,baselineRevId:null});
    try{
     const results=await api.importPages({pages:group.map(({title,text,contentModel})=>({title,text,contentModel})),summary:importSummary,resources:resourceImport});
     check(results.length===group.length&&results.every((r,index)=>r.status==='verified'&&r.title===group[index].title&&Number.isSafeInteger(r.revId)&&r.revId>0),'Import verification result invalid');
     for(let j=0;j<group.length;j++){const item=group[j],r=results[j];edited++;await checkpoint.record({title:item.title,status:'verified-import',revId:r.revId,sha256:item.sha256});log('verified-import: '+item.title+' rev '+r.revId);}
    }catch(error){
     for(const item of group)await checkpoint.record({title:item.title,status:'import-failed',code:error instanceof BwikiApiError?error.code:'publication-error',uncertain:error instanceof BwikiApiError&&error.uncertain});
     // Do not switch to individual edits on an ambiguous response. A later
     // explicit standard run may use the normal exact live baselines.
     throw error;
    }
    continue;
   }
   if(decision==='unchanged'){unchanged++;await checkpoint.record({title:op.title,status:'unchanged',revId:live.revId,sha256:op.sha256});continue;}
   // Before the sixth committed edit (or large payload), read back all
   // acknowledged edits in one bounded GET; each POST still uses live CAS.
   if(pending.length&&(pending.length>=5||pendingBytes+op.bytes>4*1024*1024))await verifyPending();
   let backupFile;if(decision==='update')backupFile=await checkpoint.backup(op,live);
   await checkpoint.record({title:op.title,status:'pending',baselineRevId:live.revId,baselineSha256:live.exists?digest(live.text):null,sha256:op.sha256,backupFile});
   try{
    const result=await api.editPage({title:op.title,text:op.text,baseline:live,contentModel:op.contentModel,summary:'NZM Wiki managed component release '+plan.version,deferVerification:true});
    check(result.status==='edited-unverified'&&result.title===op.title&&Number.isSafeInteger(result.revId)&&result.revId>0,'Deferred edit acknowledgement invalid');
    await checkpoint.record({title:op.title,status:'edited-unverified',revId:result.revId,sha256:op.sha256,backupFile});
    pending.push({op,revId:result.revId,backupFile});pendingBytes+=op.bytes;
    log('acknowledged: '+op.title+' rev '+result.revId+' (verification pending)');
   }catch(error){await checkpoint.record({title:op.title,status:'failed',code:error instanceof BwikiApiError?error.code:'publication-error',uncertain:true});throw error;}
  }
  await verifyPending();
 }
 if(mode==='activate'){
  // Check pointer/homepage conflicts before the expensive verification and
  // re-read their baselines immediately before write; no pointer flip on failed staging.
  await baselines(activation);
  for(let i=0;i<stage.length;i+=MAX_BATCH)for(const {op,decision} of await baselines(stage.slice(i,i+MAX_BATCH)))check(decision==='unchanged','Activation prerequisite is not staged: '+op.title);
  for(const op of activation)await apply([op]); // verify pointer before homepage
  for(const {op,decision} of await baselines(activation))check(decision==='unchanged','Activation readback mismatch: '+op.title);
 }else{
  for(let i=0;i<stage.length;i+=batchSize){
   if(batches>=maxBatches)break;
   const before=edited;await apply(stage.slice(i,i+batchSize));processed=Math.min(i+batchSize,stage.length);
   if(edited>before)batches++;log('Verified '+processed+'/'+stage.length+' ('+batches+' changed batches)');
  }
 }
 const complete=mode==='activate'||processed>=stage.length;
 await checkpoint.record({status:complete?'complete':'partial',edited,unchanged});
 return {complete,edited,unchanged,batches};
}
function cliArgs(args){
 const fields={};for(let i=0;i<args.length;){const key=args[i++];check(!Object.hasOwn(fields,key),'Duplicate publication argument');if(key==='--bulk-import'||key==='--bulk-resources'){fields[key]=true;continue;}const value=args[i++];check(['--mode','--plan','--previous-plan','--approved-replacements','--checkpoint','--batch-size','--max-batches'].includes(key)&&value,'Invalid publication argument');fields[key]=value;}return fields;
}
async function main(){
 const env=process.env;check(env.GITHUB_ACTIONS==='true'&&env.CI==='true'&&env.GITHUB_REF==='refs/heads/main'&&env.BWIKI_PROTECTED_DEPLOY==='1','Protected main deployment only');
 const args=cliArgs(process.argv.slice(2)),mode=args['--mode'];check(args['--plan']&&['sandbox','stage','activate'].includes(mode),'Required --plan and --mode sandbox|stage|activate');
 check(env.BWIKI_SESSDATA,'BWIKI_SESSDATA missing');
 const cache=path.join(ROOT,'.cache'),resolveCache=value=>inside(cache,path.relative(cache,path.resolve(ROOT,value)));
 const planFile=resolveCache(args['--plan']);
 const publication=await loadPublication(planFile,mode);
 const expectedSource=env.BWIKI_RELEASE_SOURCE_SHA||env.GITHUB_SHA;
 check(/^[a-f0-9]{40}$/.test(expectedSource||'')&&publication.plan.commit===expectedSource,'Publication plan is not the explicitly pinned immutable source commit');
 if(mode==='activate'){
  const response=await fetch('https://api.github.com/repos/EndlessFantasia/nzm-wiki/git/ref/heads/main',{headers:{Accept:'application/vnd.github+json','User-Agent':'NZM-Wiki-Build'},redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error('Cannot verify current main before activation');
  const ref=await response.json(),current=ref.object?.sha;
  check(/^[a-f0-9]{40}$/.test(current||''),'Cannot identify current main');
  if(current!==expectedSource){
   // Resume of a previously immutable plan may change the trusted deployment
   // workflow only. Refuse activation if any project data or UI source changed.
   const compared=await fetch(`https://api.github.com/repos/EndlessFantasia/nzm-wiki/compare/${expectedSource}...${current}`,{headers:{Accept:'application/vnd.github+json','User-Agent':'NZM-Wiki-Build'},redirect:'error',signal:AbortSignal.timeout(20000)});
   if(!compared.ok)throw new Error('Cannot verify workflow-only changes before activation');
   const comparison=await compared.json(),files=comparison.files;
   check(comparison.status==='ahead'&&comparison.merge_base_commit?.sha===expectedSource&&comparison.total_commits<=20&&Array.isArray(files)&&files.length>0&&files.length<300&&files.every(file=>file.filename.startsWith('.github/workflows/')&&(!file.previous_filename||file.previous_filename.startsWith('.github/workflows/'))),'Main content advanced during staging; rebuild current source and reuse staged resources');
   console.log('Current main differs from the pinned release only in deployment workflows; no website source changed.');
  }
 }
 const previous=args['--previous-plan']?await readJson(resolveCache(args['--previous-plan'])):null;
 const approvals=args['--approved-replacements']?await readJson(resolveCache(args['--approved-replacements'])):null;
 check(mode!=='sandbox'||!approvals,'Sandbox cannot replace homepage or Sidebar');
 const checkpoint=await newCheckpoint(resolveCache(args['--checkpoint']||path.join(path.dirname(planFile),'publisher')),mode,publication.plan.version);
 const api=new BwikiApiClient({cookie:'SESSDATA='+env.BWIKI_SESSDATA,expectedUser:EXPECTED_USER,allowWrite:true,minIntervalMs:1800,maxPageBytes:MAX_PAGE});
 const result=await publish({api,publication,mode,previous,approvals,checkpoint,batchSize:args['--batch-size']?Number(args['--batch-size']):MAX_BATCH,maxBatches:args['--max-batches']?Number(args['--max-batches']):Infinity,bulkImport:args['--bulk-import']===true,bulkResources:args['--bulk-resources']===true});
 console.log(JSON.stringify(result));if(!result.complete)process.exitCode=2;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error instanceof Error?error.message:'BWIKI publication failed');process.exitCode=1;});
