import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {BwikiApiClient,toSha1Hex} from './bwiki-api.mjs';
const gate={GITHUB_ACTIONS:'true',CI:'true',BWIKI_PROTECTED_DEPLOY:'1',GITHUB_REF:'refs/heads/main'};
const account='synthetic-test-account';
const now='2026-12-24T12:34:56Z';
const rights=['edit','editinterface','upload'];
const json=data=>new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
const sha1=b=>crypto.createHash('sha1').update(b).digest('hex');
const as36=h=>BigInt('0x'+h).toString(36).padStart(31,'0');
const makeMock=()=>{
 const state={pages:new Map(),files:new Map(),stashes:new Map(),requests:[],next:100,editFault:null,readFault:null};
 state.pages.set('test',{text:'old',revId:1,timestamp:now,contentModel:'wikitext'});
 const fetchImpl=async (url,options)=>{
  assert.equal(new URL(url).origin,'https://wiki.biligame.com');
  assert.equal(new URL(url).pathname,'/nzwl/api.php');
  assert.equal(options.redirect,'error');
  const fields=options.body?Object.fromEntries(options.body):Object.fromEntries(new URL(url).searchParams);
  const action=fields.action;
  // Test-only fields: never store actual requests or output test cookie/token.
  state.requests.push({action,method:options.method,assert:fields.assert,assertuser:fields.assertuser,
    baserevid:fields.baserevid,basetimestamp:fields.basetimestamp,starttimestamp:fields.starttimestamp,
    createonly:fields.createonly,offset:fields.offset,filekey:fields.filekey,ignorewarnings:fields.ignorewarnings});
  if(options.method==='POST'&&action!=='login'){
   assert.equal(fields.assert,'user');assert.equal(fields.assertuser,account);assert.equal(fields.maxlag,'5');
   assert.ok(fields.token);
  }
  if(action==='query'){
   if(state.readFault){const fault=state.readFault;state.readFault=null;return fault();}
   if(fields.meta==='userinfo|tokens')return json({query:{userinfo:{name:account,id:7,rights,groups:['sysop']},tokens:{csrftoken:'synthetic-csrf'}}});
   if(fields.meta==='tokens')return json({query:{tokens:{logintoken:'synthetic-login'}}});
   if(fields.meta==='siteinfo')return json({query:{general:{sitename:'synthetic'},namespaces:{}}});
   if(fields.prop==='revisions'){
    assert(url.href.length<=6000);const names=fields.titles.split('|'),normalized=[],pages=new Map();
    for(const name of names){
     const title=name.replaceAll('_',' ');
     if(title!==name)normalized.push({from:name,to:title});
     const p=state.pages.get(title);
     pages.set(title,p?{title,revisions:[{revid:p.revId,timestamp:p.timestamp,slots:{main:{content:p.text,contentmodel:p.contentModel}}}]}:{title,missing:true});
    }
    return json({curtimestamp:now,query:{normalized,pages:[...pages.values()].reverse()}});
   }
   if(fields.prop==='imageinfo'){
    const f=state.files.get(fields.titles.slice(5));
    return json({query:{pages:[f?{title:fields.titles,imageinfo:[{sha1:as36(sha1(f)),size:f.length}]}:{title:fields.titles,missing:true}]}});
   }
  }
  if(action==='login')return json({login:{result:'Success'}});
  if(action==='edit'){
   if(state.editFault){const fault=state.editFault;state.editFault=null;return fault();}
   const p=state.pages.get(fields.title);
   if((p&&(fields.createonly||Number(fields.baserevid)!==p.revId))||(!p&&!fields.createonly))return json({error:{code:'editconflict',info:'synthetic raw info not included in client error'}});
   const revId=state.next++;state.pages.set(fields.title,{text:fields.text,revId,timestamp:now,contentModel:fields.contentmodel||p?.contentModel||'wikitext'});
   return json({edit:{result:'Success',newrevid:revId}});
  }
  if(action==='upload'){
   if(fields.chunk){
    const body=Buffer.from(await fields.chunk.arrayBuffer());
    const key=fields.filekey||'synthetic-stash-key';
    const old=state.stashes.get(key)||Buffer.alloc(0);assert.equal(Number(fields.offset),old.length);
    const all=Buffer.concat([old,body]);state.stashes.set(key,all);
    return json({upload:{result:all.length===Number(fields.filesize)?'Success':'Continue',filekey:key,offset:all.length}});
   }
   if(state.files.has(fields.filename))return json({upload:{result:'Warning',warnings:{exists:true}}});
   const b=fields.file?Buffer.from(await fields.file.arrayBuffer()):state.stashes.get(fields.filekey);
   state.files.set(fields.filename,b);
   return json({upload:{result:'Success',filename:fields.filename}});
  }
  throw new Error('unexpected mocked action');
 };
 return {state,fetchImpl};
};
const {state,fetchImpl}=makeMock();
const synthetic={cookie:'SESSDATA=synthetic-placeholder',expectedUser:account,allowWrite:true,env:gate,fetchImpl,minIntervalMs:0,sleep:async()=>{},maxPageBytes:32,maxUploadBytes:32,chunkSize:4};
const blocked=new BwikiApiClient({...synthetic,env:{}});
await assert.rejects(blocked.editPage({title:'test',text:'blocked',summary:'test'}),/write refused/);
assert.equal(state.requests.length,0);
assert.throws(()=>new BwikiApiClient({...synthetic,apiUrl:'https://example.test/api.php'}),/not approved/);
const client=new BwikiApiClient(synthetic);
assert.equal((await client.authenticate()).name,account);
assert.equal((await client.siteInfo()).general.sitename,'synthetic');
const batchBefore=state.requests.length;
const batch=await client.readPages(['test','Other_page','third']);
assert.deepEqual(batch.map(p=>[p.title,p.exists,p.startTimestamp]),[['test',true,now],['Other page',false,now],['third',false,now]]);
assert.equal(state.requests.length,batchBefore+1);
await assert.rejects(client.readPages(['Other_page','Other page']),e=>e.code==='ambiguous-page-read');
await assert.rejects(client.readPages(Array.from({length:21},(_,i)=>'Title'+i)),/1–20/);
const splitBefore=state.requests.length;
const wide=Array.from({length:20},(_,i)=>'\u754c'.repeat(220)+i);
assert.deepEqual((await client.readPages(wide)).map(p=>p.title),wide);
assert(state.requests.length>splitBefore+1);
let base=await client.readPage('test');
const first=await client.editPage({title:'test',text:'new',summary:'publish test',baseline:base});
assert.equal(first.status,'edited');
const edit=state.requests.find(r=>r.action==='edit');
assert.equal(edit.baserevid,'1');assert.equal(edit.basetimestamp,now);assert.equal(edit.starttimestamp,now);
await assert.rejects(client.editPage({title:'test',text:'overwrite',summary:'conflict',baseline:base}),e=>e.code==='editconflict');
const unchanged=await client.editPage({title:'test',text:'new',summary:'same',baseline:await client.readPage('test')});
assert.equal(unchanged.status,'unchanged');
const restored=await client.restorePage({baseline:base,expectedCurrentRevId:first.revId,summary:'guarded rollback'});
assert.equal(restored.status,'edited');assert.equal(state.pages.get('test').text,'old');
await assert.rejects(client.restorePage({baseline:base,expectedCurrentRevId:first.revId,summary:'guarded rollback'}),e=>e.code==='rollback-conflict');
const missing=await client.readPage('new-page');
const created=await client.editPage({title:'new-page',text:'create',summary:'new page',baseline:missing,contentModel:'wikitext'});
assert.equal(created.status,'edited');
assert.ok(state.requests.some(r=>r.action==='edit'&&r.createonly==='1'));
await assert.rejects(client.editPage({title:'new-page',text:'racing',summary:'race',baseline:missing}),e=>e.code==='editconflict');
await assert.rejects(client.editPage({title:'test',text:'x'.repeat(33),summary:'oversize',baseline:await client.readPage('test')}),/byte limit/);
state.editFault=()=>json({error:{code:'maxlag',info:'synthetic internal error'}});
await client.editPage({title:'test',text:'retry',summary:'maxlag',baseline:await client.readPage('test')});
state.editFault=()=>json({error:{code:'badtoken',info:'synthetic token info'}});
await client.editPage({title:'test',text:'refreshed',summary:'csrf retry',baseline:await client.readPage('test')});
const before=state.requests.filter(r=>r.action==='edit').length;
state.editFault=()=>{throw new Error('synthetic network secret must not be reflected');};
await assert.rejects(client.editPage({title:'test',text:'ambiguous',summary:'network failure',baseline:await client.readPage('test')}),e=>e.code==='transport-or-invalid-json'&&e.uncertain===true&&!e.message.includes('secret'));
assert.equal(state.requests.filter(r=>r.action==='edit').length,before+1);
const deferredBaseline=await client.readPage('deferred');
const deferredBefore=state.requests.length;
const deferred=await client.editPage({title:'deferred',text:'deferred',summary:'deferred verification',baseline:deferredBaseline,contentModel:'wikitext',deferVerification:true});
assert.equal(deferred.status,'edited-unverified');
assert.equal(state.requests.length,deferredBefore+1); // POST only until explicit readback.
assert.equal((await client.readPage('deferred')).revId,deferred.revId);
const small=Buffer.from('abc');
assert.equal((await client.uploadFile({filename:'small.webp',bytes:small,comment:'test upload'})).sha1,sha1(small));
assert.equal((await client.uploadFile({filename:'small.webp',bytes:small,comment:'test upload'})).status,'unchanged');
await assert.rejects(client.uploadFile({filename:'small.webp',bytes:Buffer.from('abd'),comment:'collision'}),e=>e.code==='existing-file-conflict');
const big=Buffer.from('abcdefghijk');
assert.equal((await client.uploadFile({filename:'chunk.webp',bytes:big,comment:'chunk upload'})).sha1,sha1(big));
assert.deepEqual(state.requests.filter(r=>r.action==='upload'&&r.offset!==undefined).map(r=>r.offset),['0','4','8']);
assert.equal(state.requests.some(r=>r.ignorewarnings),false);
assert.equal(toSha1Hex(as36(sha1(big))),sha1(big));
const botMock=makeMock();const bot=new BwikiApiClient({...synthetic,cookie:undefined,botUsername:'synthetic-bot',botPassword:'synthetic-password',fetchImpl:botMock.fetchImpl});
await bot.authenticate();assert.ok(botMock.state.requests.some(r=>r.action==='login'));
console.log('BWIKI synthetic auth, guards, conflict/write verification, retry, rollback, SHA1, and upload tests passed');
