import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {nativeUiPages,NATIVE_UI_TITLES} from './bwiki-native-ui.mjs';
import {loadPublication} from './bwiki-publish.mjs';
import {sha256,POINTER} from './bwiki-managed-index.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const check=(x,m)=>{if(!x)throw Error(m);};
function inside(base,file){
 const target=path.resolve(base,file),r=path.relative(base,target);
 check(r&&!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep),'Path outside intended workspace');
 return target;
}
export function normalizeUiEvidence(data,pages,version){
 const rows=Array.isArray(data)?data:Array.isArray(data.pages)?data.pages:null;
 check(rows,'Expected verified UI evidence array or JSONL');
 const result=[];
 for(const p of pages){
  const matches=rows.filter(r=>r.title===p.title);
  check(matches.length===1,'Expected exactly one verified host UI row: '+p.title);
  const r=matches[0],sha=sha256(p.text),revId=r.revId??r.revid;
  check(['verified','unchanged','verified-import'].includes(r.status)&&r.sha256===sha&&Number.isSafeInteger(revId)&&revId>0&&(!r.contentModel||r.contentModel===p.contentModel),'Verified host UI evidence mismatch: '+p.title);
  result.push({version,mode:'stage',title:p.title,status:'verified',revId,sha256:sha});
 }
 check(result.length===4,'Incomplete host UI evidence');return result;
}
export async function appendBootstrapUi({from,out,evidence,root=ROOT}){
 const input=path.resolve(from),base=path.dirname(input),dest=path.resolve(out);
 check(!await fs.stat(dest).catch(()=>null),'Output already exists; preserve original plan');
 const first=await loadPublication(input,'stage'),old=first.plan;
 check(!old.nativeUi&&!old.operations.some(o=>o.phase==='stage-native-ui'),'Bootstrap source already contains host UI');
 const pages=await nativeUiPages({root,bootstrapExact:true});
 const rows=normalizeUiEvidence(evidence,pages,old.version);
 // Copy only files proven by the original plan validation (no refs, private
 // source tree, environment files or extraneous cache data). The resulting
 // artifact is a bootstrap-only plan/workspace snapshot, not a new release.
 const workspace=path.join(dest,'workspace');await fs.mkdir(workspace,{recursive:true});
 for(const op of old.operations){
  const file=inside(workspace,op.workspaceFile);
  await fs.mkdir(path.dirname(file),{recursive:true});
  await fs.copyFile(inside(path.join(base,'workspace'),op.workspaceFile),file);
 }
 const operations=[...old.operations];
 for(const p of pages){
  const workspaceFile='pages/'+p.title.replaceAll(':','%3A')+'.wikitext',file=inside(workspace,workspaceFile);
  await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,p.text,'utf8');
  operations.push({title:p.title,phase:p.phase,contentModel:p.contentModel,workspaceFile,bytes:Buffer.byteLength(p.text),sha256:sha256(p.text),decision:'read-required'});
 }
 const counts={};for(const op of operations)counts[op.decision]=(counts[op.decision]||0)+1;
 const plan={...old,operations,counts,nativeUi:{schema:1,titles:NATIVE_UI_TITLES}};
 const planFile=path.join(dest,'release-plan.json'),checkpointFile=path.join(dest,'ui-checkpoint.jsonl');
 await fs.writeFile(planFile,JSON.stringify(plan,null,2)+'\n','utf8');
 await fs.writeFile(checkpointFile,rows.map(r=>JSON.stringify(r)).join('\n')+'\n','utf8');
 const result=await loadPublication(planFile,'stage');
 check(result.plan.version===old.version&&result.plan.commit===old.commit&&result.plan.native.manifestSha256===old.native.manifestSha256&&result.ops.find(o=>o.title===POINTER).sha256===first.ops.find(o=>o.title===POINTER).sha256&&result.ops.length===first.ops.length+4,'Bootstrap altered business release identity');
 return {planFile,checkpointFile,operations:result.ops.length};
}
async function main(){
 const args=process.argv.slice(2),get=key=>{const i=args.indexOf(key);return i>=0?args[i+1]:undefined;};
 const from=get('--from'),out=get('--out'),verified=get('--verified-ui');
 check(args.length===6&&from&&out&&verified,'Usage: node scripts/bwiki-bootstrap-ui-plan.mjs --from <release-plan.json> --out <.cache/...> --verified-ui <JSON/JSONL>');
 const dest=inside(path.join(ROOT,'.cache'),path.relative(path.join(ROOT,'.cache'),path.resolve(ROOT,out)));
 const text=await fs.readFile(path.resolve(verified),'utf8');let evidence;
 try{evidence=JSON.parse(text);}catch{evidence=text.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));}
 console.log(JSON.stringify(await appendBootstrapUi({from,out:dest,evidence})));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e instanceof Error?e.message:'Bootstrap UI plan failed');process.exitCode=1;});
