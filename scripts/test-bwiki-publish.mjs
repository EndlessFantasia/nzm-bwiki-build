import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {classify,publish,loadPublication} from './bwiki-publish.mjs';
import {BwikiApiError} from './bwiki-api.mjs';
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const marker='<!-- NZM-BWIKI managed component route; source https://nzm-wiki.com/ -->\n';
const resource='MediaWiki:NZM/resource/js/'+'a'.repeat(64)+'.js',manifestTitle='MediaWiki:NZM/release/v1/'+'b'.repeat(64)+'.json';
const op=(title,phase,contentModel,text)=>({title,phase,contentModel,text,sha256:hash(text),bytes:Buffer.byteLength(text)});
const manifest=op(manifestTitle,'stage-native-resources','json','{}');
const meta={manifestTitle,manifestSha256:manifest.sha256,manifestUrl:'/manifest',runtime:'/runtime',style:'/style'};
const ops=[op(resource,'stage-native-resources','javascript','export {};'),manifest,
 op('MediaWiki:NZM/Loader.js','stage-loader','javascript','/* loader */'),op('Widget:NZM','stage-loader','wikitext','widget'),op('Weapons','stage-routes','wikitext',marker+'{{#widget:NZM|route=/weapons}}'),
 op('MediaWiki:NZM/ActiveRelease.json','activate-pointer','json',JSON.stringify({version:'v1',manifest:meta.manifestUrl,manifestSha256:meta.manifestSha256,runtime:meta.runtime,style:meta.style})),op('\u9996\u9875','activate-homepage','wikitext',marker+'{{#widget:NZM|route=/}}')];
const plan={schema:1,mode:'production-plan-only',sandbox:false,version:'v1',native:{...meta,nativeItems:ops.filter(o=>o.phase==='stage-native-resources')}};
const pub={plan,ops},records=[],events=[],backups=[],remote=new Map();let rev=100;
const checkpoint={record:async e=>records.push(e),backup:async(o,b)=>{backups.push({o,b});return 'backup.json';}};
const api={authenticate:async()=>({name:'3494356482787443',rights:['edit','createpage','editinterface','editwidgets']}),readPage:async title=>({title,exists:false,...remote.get(title)}),editPage:async ({title,text,contentModel,baseline,deferVerification})=>{assert.equal(deferVerification,true);events.push(title);assert.equal(remote.get(title)?.revId,baseline.revId);const revId=++rev;remote.set(title,{exists:true,text,contentModel,revId});return {status:'edited-unverified',revId,title};}};
api.readPages=async titles=>{assert(titles.length<=20);return Promise.all(titles.map(title=>api.readPage(title)));};
await assert.rejects(publish({api,publication:pub,mode:'activate',checkpoint,log:()=>{}}),/not staged/);assert.equal(events.length,0);
const stage=await publish({api,publication:pub,mode:'stage',checkpoint,batchSize:2,log:()=>{}});assert.equal(stage.edited,5);assert.equal(events.length,5);assert(!remote.has(ops[5].title));
const repeat=await publish({api,publication:pub,mode:'stage',checkpoint,log:()=>{}});assert.equal(repeat.edited,0);assert.equal(repeat.unchanged,5);
remote.set(ops[6].title,{exists:true,text:'existing homepage',revId:88,contentModel:'wikitext'});
api.readPages=async titles=>{assert(titles.length<=20);return Promise.all(titles.map(title=>api.readPage(title)));};
await assert.rejects(publish({api,publication:pub,mode:'activate',checkpoint,log:()=>{}}),/unmanaged/);assert(!remote.has(ops[5].title));
const approvals={pages:[{title:ops[6].title,revId:88,sha256:hash('existing homepage')}]};
const activation=await publish({api,publication:pub,mode:'activate',checkpoint,approvals,log:()=>{}});assert.equal(activation.edited,2);assert.deepEqual(events.slice(-2),[ops[5].title,ops[6].title]);assert.equal(backups.length,1);
assert.throws(()=>classify(ops[0],{title:resource,exists:true,revId:1,contentModel:'javascript',text:'altered'},{sha256:hash('altered'),contentModel:'javascript'}),/Immutable/);
assert(records.some(r=>r.status==='edited-unverified'));assert(records.some(r=>r.status==='verified'));
remote.clear();events.length=0;records.length=0;
let reads=0;
api.readPages=async titles=>{assert(titles.length<=20);if(++reads===2)throw new BwikiApiError('http-567');return Promise.all(titles.map(title=>api.readPage(title)));};
await assert.rejects(publish({api,publication:pub,mode:'stage',checkpoint,log:()=>{}}),e=>e.code==='http-567'&&e.uncertain);
assert.equal(events.length,5);assert.equal(reads,2);
assert.equal(records.filter(r=>r.status==='edited-unverified').length,5);
assert.equal(records.filter(r=>r.status==='verification-failed').length,5);
assert.equal(records.filter(r=>r.status==='verified').length,0);
api.readPages=async titles=>Promise.all(titles.map(title=>api.readPage(title)));
const resumed=await publish({api,publication:pub,mode:'stage',checkpoint,log:()=>{}});
assert.equal(resumed.edited,0);assert.equal(resumed.unchanged,5);assert.equal(events.length,5);
remote.clear();events.length=0;records.length=0;
const imported=[];
api.importPages=async ({pages})=>{for(const p of pages){assert.equal(p.title,'Weapons');assert(!remote.has(p.title));const revId=++rev;remote.set(p.title,{exists:true,text:p.text,contentModel:p.contentModel,revId});imported.push(p.title);}return pages.map(p=>({title:p.title,status:'verified',revId:remote.get(p.title).revId}));};
const bulk=await publish({api,publication:pub,mode:'stage',checkpoint,bulkImport:true,log:()=>{}});
assert.equal(bulk.edited,5);assert.deepEqual(imported,['Weapons']);assert.equal(events.length,4);
await assert.rejects(publish({api,publication:pub,mode:'activate',checkpoint,bulkImport:true,log:()=>{}}),/only for production stage/);
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'nzm-bwiki-publisher-test-'));
try{
 await fs.mkdir(path.join(tmp,'workspace'));
 const serialized=[];
 for(const [i,o] of ops.entries()){
  const workspaceFile=i+'.wikitext';await fs.writeFile(path.join(tmp,'workspace',workspaceFile),o.text);const {text,...rest}=o;serialized.push({...rest,workspaceFile});
 }
 const filename=path.join(tmp,'release-plan.json');
 await fs.writeFile(filename,JSON.stringify({...plan,operations:serialized}));
 assert.equal((await loadPublication(filename,'stage')).ops.length,ops.length);
 await assert.rejects(loadPublication(filename,'sandbox'),/mode mismatch/);
 await fs.writeFile(path.join(tmp,'workspace','0.wikitext'),ops[0].text+'\n');
 await assert.rejects(loadPublication(filename,'stage'),/Canonical page/);
}finally{for(const f of await fs.readdir(path.join(tmp,'workspace')))await fs.unlink(path.join(tmp,'workspace',f));await fs.rmdir(path.join(tmp,'workspace'));await fs.unlink(path.join(tmp,'release-plan.json'));await fs.rmdir(tmp);}
console.log('BWIKI publisher synthetic tests passed');
