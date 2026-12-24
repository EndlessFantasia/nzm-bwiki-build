import assert from 'node:assert/strict';
import {BwikiApiClient} from './bwiki-api.mjs';
import {buildImportXml} from './bwiki-import-xml.mjs';
const author='3494356482787443',timestamp='2026-12-24T12:00:00Z',summary='XML compatibility probe',nonce='a'.repeat(32);
const pages=['A','B'].map(letter=>({title:'NZM-Sandbox/ImportProbe-'+nonce+'/'+letter,contentModel:'wikitext',text:'probe '+letter+' & <literal>'}));
const xml=buildImportXml(pages,{author,timestamp,summary,probe:true});
assert(xml.includes('<username>'+author+'</username>')&&xml.includes('probe A &amp; &lt;literal&gt;'));
assert.throws(()=>buildImportXml([{...pages[0],title:'MediaWiki:Common.js'}],{author,timestamp,summary,probe:true}),/limited/);
assert.throws(()=>buildImportXml([pages[0],pages[0]],{author,timestamp,summary,probe:true}),/Duplicate/);
const gate={GITHUB_ACTIONS:'true',CI:'true',BWIKI_PROTECTED_DEPLOY:'1',GITHUB_REF:'refs/heads/main'};
const rights=['edit','createpage','import','importupload'];
let state=new Map(),postCount=0,fault=null,mode="single";
const json=v=>new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}});
const fetchImpl=async(url,options)=>{
 const fields=options.body?Object.fromEntries(options.body):Object.fromEntries(new URL(url).searchParams);
 if(fields.meta==='userinfo|tokens')return json({query:{userinfo:{name:author,id:7,rights},tokens:{csrftoken:'synthetic-csrf'}}});
 if(fields.action==='query'){
  const original=(title,id)=>({revid:id,parentid:mode==='bad-parent'?91:0,timestamp,user:author,comment:summary,slots:{main:{content:pages.find(p=>p.title===title).text,contentmodel:'wikitext'}}});
  if(fields.revids){
   const ids=fields.revids.split('|').map(Number);assert.equal(ids.length,pages.length);
   return json({query:{pages:pages.map(p=>({title:p.title,revisions:[original(p.title,state.get(p.title)-1)]})).reverse()}});
  }
  return json({curtimestamp:state.size?'2026-12-24T12:00:05Z':timestamp,query:{pages:fields.titles.split('|').map(title=>{
   if(!state.has(title))return {title,missing:true};
   const id=state.get(title),r=original(title,id);
   if(mode!=='single'){r.parentid=id-1;r.timestamp='2026-12-24T12:00:02Z';r.comment=mode==='bad-comment'?'ordinary edit':"\u5bfc\u51651\u4e2a\u7248\u672c: "+summary;if(mode==='bad-author')r.user='wrong';}
   return {title,revisions:[r]};
  })}});
 }
 if(fields.action==='import'){
  postCount++;assert.equal(fields.assertuser,author);assert.equal(fields.assert,'user');assert.equal(fields.assignknownusers,'1');assert.equal(fields.maxlag,'5');assert.equal(fields.token,'synthetic-csrf');assert.equal(await fields.xml.text(),xml);
  if(fault==='http-567')return new Response('restricted',{status:567,headers:{'Retry-After':'120'}});if(fault)return json({error:{code:fault}});
  for(const [i,p] of pages.entries())state.set(p.title,mode==="single"?100+i:102+2*i);
  return json({import:pages.map(p=>({ns:0,title:p.title,revisions:1}))});
 }
 throw Error('Unexpected mock request');
};
const client=new BwikiApiClient({cookie:'SESSDATA=synthetic',expectedUser:author,allowWrite:true,env:gate,fetchImpl,minIntervalMs:0,sleep:async()=>{}});
assert.deepEqual(await client.importPages({pages,summary,probe:true}),pages.map((p,i)=>({status:'verified',title:p.title,revId:100+i})));
assert.equal(postCount,1);
await assert.rejects(client.importPages({pages,summary,probe:true}),e=>e.code==='import-title-conflict');assert.equal(postCount,1);
state.clear();fault='maxlag';
await assert.rejects(client.importPages({pages,summary,probe:true}),e=>e.code==='maxlag'&&e.uncertain);assert.equal(postCount,2); // no retry even explicit API error
fault=null;mode='double';
assert.deepEqual(await client.importPages({pages,summary,probe:true}),pages.map((p,i)=>({status:'verified',title:p.title,revId:102+2*i})));
assert.equal(postCount,3);
for(const invalid of ['bad-parent','bad-author','bad-comment']){
 state.clear();mode=invalid;
 await assert.rejects(client.importPages({pages,summary,probe:true}),e=>e.code==='import-readback-unverified'&&e.uncertain);
}
assert.equal(postCount,6);
state.clear();fault='http-567';
await assert.rejects(client.importPages({pages,summary,probe:true}),e=>e.code==='http-567'&&e.uncertain&&e.retryAfterMs===120000);assert.equal(postCount,7);
const resourcePages=[
 {title:'MediaWiki:NZM/resource/js/'+'a'.repeat(64)+'.js',contentModel:'javascript',text:'/* JS */'},
 {title:'MediaWiki:NZM/resource/css/'+'b'.repeat(64)+'.css',contentModel:'css',text:'/* CSS */'},
 {title:'MediaWiki:NZM/resource/data/'+'c'.repeat(64)+'.json',contentModel:'json',text:'{}'},
 {title:'MediaWiki:NZM/resource/shards/'+'d'.repeat(64)+'.txt',contentModel:'text',text:'text'}
];
const resourceXml=buildImportXml(resourcePages,{author,timestamp,summary,resources:true});
for(const [model,mime] of [['javascript','text/javascript'],['css','text/css'],['json','application/json'],['text','text/plain']])assert(resourceXml.includes('<model>'+model+'</model><format>'+mime+'</format>'));
assert.equal(resourceXml.match(/<ns>8<\/ns>/g).length,4);
assert.throws(()=>buildImportXml([{...resourcePages[0],text:'&'.repeat(250000)}],{author,timestamp,summary,resources:true}),/exceeds 1 MiB/);
assert.throws(()=>buildImportXml([{...resourcePages[0],title:'MediaWiki:NZM/Loader.js'}],{author,timestamp,summary,resources:true}),/limited/);
let resourcePosts=0,resourceRemote=false;
const resourceFetch=async(url,options)=>{
 const f=options.body?Object.fromEntries(options.body):Object.fromEntries(new URL(url).searchParams);
 if(f.meta==='userinfo|tokens')return json({query:{userinfo:{name:author,id:7,rights:[...rights,'editinterface']},tokens:{csrftoken:'synthetic-csrf'}}});
 if(f.action==='query')return json({curtimestamp:timestamp,query:{pages:f.titles.split('|').map(title=>{const p=resourcePages.find(p=>p.title===title);return resourceRemote?{title,revisions:[{revid:200+resourcePages.indexOf(p),parentid:0,timestamp,user:author,comment:summary,slots:{main:{content:p.text,contentmodel:p.contentModel}}}]}:{title,missing:true};})}});
 if(f.action==='import'){resourcePosts++;assert.equal(await f.xml.text(),resourceXml);resourceRemote=true;return json({import:resourcePages.map(p=>({ns:8,title:p.title,revisions:1}))});}
 throw Error('Unexpected resource mock request');
};
const localOptions={cookie:'SESSDATA=synthetic',expectedUser:author,allowWrite:true,env:{BWIKI_LOCAL_DEPLOY:'1'},fetchImpl:resourceFetch,minIntervalMs:0,sleep:async()=>{}};
await assert.rejects(new BwikiApiClient(localOptions).authenticate(),/write refused/);
await assert.rejects(new BwikiApiClient({...localOptions,allowLocalWrite:true,env:{BWIKI_LOCAL_DEPLOY:'1',CI:'true'}}).authenticate(),/write refused/);
const local=new BwikiApiClient({...localOptions,allowLocalWrite:true});
assert.equal((await local.importPages({pages:resourcePages,summary,resources:true})).length,4);
assert.equal(resourcePosts,1);
console.log('BWIKI XML import synthetic guards, multipart, receipt, readback, no retries passed');
