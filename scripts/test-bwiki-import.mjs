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
let state=new Map(),postCount=0,fault=null,wrongParent=false;
const json=v=>new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}});
const fetchImpl=async(url,options)=>{
 const fields=options.body?Object.fromEntries(options.body):Object.fromEntries(new URL(url).searchParams);
 if(fields.meta==='userinfo|tokens')return json({query:{userinfo:{name:author,id:7,rights},tokens:{csrftoken:'synthetic-csrf'}}});
 if(fields.action==='query')return json({curtimestamp:timestamp,query:{pages:fields.titles.split('|').map(title=>state.has(title)?{title,revisions:[{revid:state.get(title),parentid:wrongParent?5:0,timestamp,slots:{main:{content:pages.find(p=>p.title===title).text,contentmodel:'wikitext'}}}]}:{title,missing:true})}});
 if(fields.action==='import'){
  postCount++;assert.equal(fields.assertuser,author);assert.equal(fields.assert,'user');assert.equal(fields.assignknownusers,'1');assert.equal(fields.maxlag,'5');assert.equal(fields.token,'synthetic-csrf');assert.equal(await fields.xml.text(),xml);
  if(fault)return json({error:{code:fault}});
  for(const [i,p] of pages.entries())state.set(p.title,100+i);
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
fault=null;wrongParent=true;
await assert.rejects(client.importPages({pages,summary,probe:true}),e=>e.code==='import-readback-unverified'&&e.uncertain);assert.equal(postCount,3);
console.log('BWIKI XML import synthetic guards, multipart, receipt, readback, no retries passed');
