import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {nativeUiPages,renderNativeUiCss,NATIVE_UI_TITLES} from './bwiki-native-ui.mjs';
import {canonicalWikiText} from './bwiki-wikitext.mjs';
import {POINTER,sha256} from './bwiki-managed-index.mjs';
import {bootstrapManagedIndex,publishIncremental} from './bwiki-incremental-publish.mjs';
import {appendBootstrapUi,normalizeUiEvidence} from './bwiki-bootstrap-ui-plan.mjs';
import {loadPublication} from './bwiki-publish.mjs';
const root=path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/,'$1')),'..');
const template=canonicalWikiText(await fs.readFile(path.join(root,'runtime/bwiki-native-compat.css'),'utf8'));
const host='html:has(#mw-content-text .nzm-widget[data-nzm-root]) {',start=template.indexOf(host)+host.length,end=template.indexOf('  font-size: 16px !important;',start);
const tokenBlock=template.slice(start,end).slice(1,-1),globals=':root {'+tokenBlock+'}';
const icons={};for(const m of template.matchAll(/\/icons\/home\/([a-z-]+)\."\] \{ --glyph: url\("data:image\/png;base64,([A-Za-z0-9+/=]+)"\)/g))icons[m[1]]=Buffer.from(m[2],'base64');
assert.equal(renderNativeUiCss(template,globals,icons),template);
const changedCss=renderNativeUiCss(template,globals.replace('--canvas: #141415','--canvas: #171718'),icons);
assert.equal(changedCss.replace('--canvas: #171718','--canvas: #141415'),template);
assert.throws(()=>renderNativeUiCss(template,globals.replace('--canvas: #141415','color: red'),icons),/Invalid source/);
const ui=await nativeUiPages({root,bootstrapExact:true});
assert.equal(ui.length,4);assert.deepEqual(ui.map(p=>p.title),NATIVE_UI_TITLES);
const op=(title,phase,contentModel,text)=>({title,phase,contentModel,text,sha256:sha256(text),bytes:Buffer.byteLength(text)});
const uiOps=ui.map(p=>op(p.title,p.phase,p.contentModel,p.text));
const marker='<!-- NZM-BWIKI managed component route; source https://nzm-wiki.com/ -->\n';
const fixed=op('Weapons','stage-routes','wikitext',marker+'{{#widget:NZM|route=/weapons}}');
const manifestTitle='MediaWiki:NZM/release/v1/'+'a'.repeat(64)+'.json';
const manifest=op(manifestTitle,'stage-native-resources','json','{}');
const native={manifestTitle,manifestSha256:manifest.sha256,manifestUrl:'/manifest',runtime:'/runtime',style:'/style',nativeItems:[manifest]};
const loader=op('MediaWiki:NZM/Loader.js','stage-loader','javascript','/* loader */'),widget=op('Widget:NZM','stage-loader','wikitext','widget');
const home=op('\u9996\u9875','activate-homepage','wikitext',marker+'{{#widget:NZM|route=/}}');
const make=(version,commit,opsUi)=>{
 const pointer=op(POINTER,'activate-pointer','json',JSON.stringify({version,commit,manifest:native.manifestUrl,manifestSha256:native.manifestSha256,runtime:native.runtime,style:native.style}));
 const ops=[manifest,loader,widget,fixed,home,...opsUi,pointer];
 return {plan:{schema:1,mode:'production-plan-only',version,commit,sandbox:false,native,operations:ops,...(opsUi.length?{nativeUi:{schema:1,titles:NATIVE_UI_TITLES}}:{})},ops};
};
const old=make('v1','a'.repeat(40),[]),A=make('v1','a'.repeat(40),uiOps);
const B=make('v2','b'.repeat(40),uiOps);
const css1=op(uiOps[0].title,uiOps[0].phase,uiOps[0].contentModel,changedCss);
const C=make('v3','c'.repeat(40),[css1,...uiOps.slice(1)]);
const D=make('v4','d'.repeat(40),[op(uiOps[0].title,uiOps[0].phase,uiOps[0].contentModel,changedCss.replace('#171718','#181819')),...uiOps.slice(1)]);
const remote=new Map(),reads=[],writes=[];let rev=100;
const put=(title,text,contentModel)=>{const p={title,text,contentModel,exists:true,revId:++rev};remote.set(title,p);return p;};
for(const o of A.ops)put(o.title,o.text,o.contentModel);
const records=A.ops.map(o=>({version:A.plan.version,mode:o.title===POINTER?'activate':'stage',title:o.title,status:'verified',revId:remote.get(o.title).revId,sha256:o.sha256})).concat([{version:A.plan.version,mode:'stage',status:'complete'},{version:A.plan.version,mode:'activate',status:'complete'}]);
const api={
 readPage:async title=>{reads.push(title);return remote.get(title)||{title,exists:false,revId:null};},
 readPages:async titles=>Promise.all(titles.map(title=>api.readPage(title))),
 editPage:async ({title,text,contentModel,baseline})=>{assert.equal(remote.get(title)?.revId??null,baseline.revId);writes.push(title);const p=put(title,text,contentModel);return {status:'edited-unverified',title,revId:p.revId};}
};
const checkpoint={record:async()=>{},backup:async()=> 'public-backup'};
await bootstrapManagedIndex({api,publication:A,records,checkpoint});
writes.length=0;reads.length=0;
await publishIncremental({api,publication:B,checkpoint,log:()=>{}});
assert(!reads.some(t=>NATIVE_UI_TITLES.includes(t)));assert(!writes.some(t=>NATIVE_UI_TITLES.includes(t)));
writes.length=0;reads.length=0;
await publishIncremental({api,publication:C,checkpoint,log:()=>{}});
assert.deepEqual(writes.filter(t=>NATIVE_UI_TITLES.includes(t)),['MediaWiki:Common.css']);
assert.deepEqual([...new Set(reads.filter(t=>NATIVE_UI_TITLES.includes(t)))],['MediaWiki:Common.css']);
put('MediaWiki:Common.css','human CSS edit','css');writes.length=0;
await assert.rejects(publishIncremental({api,publication:D,checkpoint,log:()=>{}}),/concurrently changed title/);
assert.equal(writes.length,0);
await assert.rejects(publishIncremental({api,publication:old,checkpoint,log:()=>{}}),/cannot be silently dropped/);
// Bootstrap extension tests use an isolated mock artifact; no real site edits.
const cache=path.join(root,'.cache');await fs.mkdir(cache,{recursive:true});
const directory=await fs.mkdtemp(path.join(cache,'test-native-ui-'));
const src=path.join(directory,'source'),workspace=path.join(src,'workspace');await fs.mkdir(workspace,{recursive:true});
const serialized=[];
for(const [i,o] of old.ops.entries()){
 const workspaceFile=i+'.wikitext';await fs.writeFile(path.join(workspace,workspaceFile),o.text,'utf8');
 const {text,...rest}=o;serialized.push({...rest,workspaceFile,decision:'read-required'});
}
const planFile=path.join(src,'release-plan.json');await fs.writeFile(planFile,JSON.stringify({...old.plan,operations:serialized}),'utf8');
const evidence=uiOps.map((o,i)=>({title:o.title,status:'verified',revId:500+i,sha256:o.sha256,contentModel:o.contentModel}));
assert.throws(()=>normalizeUiEvidence(evidence.slice(0,-1),ui,'v1'),/exactly one/);
const extended=await appendBootstrapUi({from:planFile,out:path.join(directory,'out'),evidence,root});
assert.equal(extended.operations,old.ops.length+4);
const loaded=await loadPublication(extended.planFile,'stage');
assert.equal(loaded.plan.version,old.plan.version);
assert.equal(loaded.ops.find(o=>o.title===POINTER).sha256,old.ops.find(o=>o.title===POINTER).sha256);
assert.deepEqual(loaded.ops.filter(o=>o.phase==='stage-native-ui').map(o=>o.title).sort(),[...NATIVE_UI_TITLES].sort());
console.log('Native UI theme/icon parity, exact bootstrap extension, incremental unchanged/one-change/conflict tests passed');
