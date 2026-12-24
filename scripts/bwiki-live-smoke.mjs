// Anonymous real-browser gate for the protected BWIKI release workflow.
// Never use a persistent browser profile, login, cookies, or service secrets.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn, spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

import {smokeArgs,smokeRoutes,smokePageUrl,targetDocument,BWIKI_ORIGIN as BASE} from './bwiki-live-smoke-paths.mjs';
const {production,planFile}=smokeArgs(process.argv.slice(2));
const plan=JSON.parse(fs.readFileSync(planFile,'utf8'));
const {manifest,weapons,detail,home,perks}=smokeRoutes(plan,production);
const pageUrl=route=>smokePageUrl(route,production);
const candidates=[process.env.NZM_CHROME,...(process.platform==='win32'?[String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`,String.raw`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`]:['google-chrome','google-chrome-stable','chromium','chromium-browser'])].filter(Boolean);
const chrome=candidates.find(bin=>spawnSync(bin,['--version'],{stdio:'ignore',windowsHide:true,timeout:5000}).status===0)||candidates.find(bin=>path.isAbsolute(bin)&&fs.existsSync(bin));
assert(chrome,'Chrome/Chromium is required for live BWIKI verification');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'nzm-bwiki-live-'));
const proc=spawn(chrome,['--headless=new','--no-first-run','--disable-background-networking','--disable-dev-shm-usage',...(process.platform==='linux'?['--no-sandbox']:[]),'--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
let socket;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn,description,seconds=90){
 const end=Date.now()+seconds*1000;let failure;
 while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){failure=e;}await sleep(250);}
 throw Error('Timed out: '+description+(failure?' ('+failure.message+')':''));
}
function publicTitle(url){try{const u=new URL(url);if(u.origin===BASE&&u.pathname==='/nzwl/index.php'){const title=u.searchParams.get('title');if(title?.startsWith('MediaWiki:NZM/'))return title;}}catch{}return null;}
function scopedError(url,text){return !!publicTitle(url)||/\[NZM BWIKI(?: loader)?\]/i.test(text||'');}

try {
 const active=await wait(()=>fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8'),'Chrome debugging port',15);
 const port=Number(active.split(/\r?\n/)[0]);
 const tabs=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
 let seq=0;const pending=new Map(),requests=new Map(),resources=[],errors=[];
 socket.addEventListener('message',event=>{
  const m=JSON.parse(event.data),p=m.params;
  if(m.id&&pending.has(m.id)){const [resolve,reject]=pending.get(m.id);pending.delete(m.id);m.error?reject(new Error(m.error.message)):resolve(m.result);return;}
  if(m.method==='Network.requestWillBeSent'){const title=publicTitle(p.request.url);if(title)requests.set(p.requestId,title);}
  if(m.method==='Network.responseReceived'){const title=publicTitle(p.response.url);if(title)resources.push({title,status:p.response.status,mime:p.response.mimeType});}
  if(m.method==='Network.loadingFailed'&&requests.has(p.requestId))errors.push({title:requests.get(p.requestId),text:p.errorText});
  if(m.method==='Runtime.exceptionThrown'){const d=p.exceptionDetails,text=d.exception?.description||d.text||'';if(scopedError(d.url,text)||d.stackTrace?.callFrames?.some(f=>publicTitle(f.url)))errors.push({text:text.slice(0,500),title:publicTitle(d.url)});}
  if(m.method==='Runtime.consoleAPICalled'&&p.type==='error'){const text=p.args.map(a=>a.value??a.description??'').join(' ');if(scopedError(p.stackTrace?.callFrames?.[0]?.url,text)||p.stackTrace?.callFrames?.some(f=>publicTitle(f.url)))errors.push({text:text.slice(0,500)});}
  if(m.method==='Log.entryAdded'&&p.entry.level==='error'&&scopedError(p.entry.url,p.entry.text))errors.push({text:p.entry.text.slice(0,500),title:publicTitle(p.entry.url)});
 });
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,[resolve,reject]);socket.send(JSON.stringify({id,method,params}));});
 const ev=async expression=>{const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.text);return result.result.value;};
 // Guard document navigation in production mode. Native BWIKI chrome and
 // manifest-authorized public media may request their normal assets, but no
 // external site or other BWIKI is opened as a document.
 if(production){
  socket.addEventListener('message',event=>{
   const m=JSON.parse(event.data);if(m.method!=='Fetch.requestPaused')return;
   const p=m.params;void call(targetDocument(p.request.url)?'Fetch.continueRequest':'Fetch.failRequest',targetDocument(p.request.url)?{requestId:p.requestId}:{requestId:p.requestId,errorReason:'BlockedByClient'}).catch(e=>errors.push({text:'Document navigation guard: '+e.message}));
  });
  await call('Fetch.enable',{patterns:[{resourceType:'Document',requestStage:'Request'}]});
 }
 await call('Page.enable');await call('Runtime.enable');await call('Log.enable');await call('Network.enable');await call('Network.setCacheDisabled',{cacheDisabled:true});
 await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 const report=[];
 const check=async (route,{navigate=true,mobile=false}={})=>{
  const url=pageUrl(route);
  if(navigate)await call('Page.navigate',{url});
  const state=await wait(()=>ev(`(()=>{const el=document.querySelector('[data-nzm-root]');const c=el?.querySelector('[data-nzm-content]');if(el?.dataset.nzmFailed==='1')return {loadFailed:true};if(!el||!c||el.dataset.nzmRelease!==${JSON.stringify(manifest.version)}||el.dataset.nzmMounted!=='1'||c.innerText.trim().length<30)return null;const vis=e=>{if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};return {url:location.origin+location.pathname,release:el.dataset.nzmRelease,route:el.dataset.nzmRoute,failed:!!el.dataset.nzmFailed,heading:[...c.querySelectorAll('h1,h2,h3')].map(e=>e.innerText.trim()).filter(Boolean).slice(0,6),text:c.innerText.slice(0,600),length:c.innerText.length,rootWidth:el.getBoundingClientRect().width,scrollWidth:document.documentElement.scrollWidth,nativeTitle:[...document.querySelectorAll('#headBox,#firstHeading')].some(vis),nativeTools:[...document.querySelectorAll('#firstHeadingTools,#p-cactions')].some(vis),nativeFooter:!![...document.querySelectorAll('.bz-bar,#footer,.footer-public')].find(vis),widgetIframes:c.querySelectorAll('iframe').length,wholePageIframe:[...document.querySelectorAll('iframe')].some(e=>{const r=e.getBoundingClientRect();return r.width>=innerWidth*.9&&r.height>=innerHeight*.9}),images:[...c.querySelectorAll('img')].filter(i=>i.complete&&i.naturalWidth>0).length,home:!!c.querySelector('.home-page'),htmlFont:getComputedStyle(document.documentElement).fontSize,nativeBodyFont:getComputedStyle(document.body).fontSize,detailMax:c.querySelector('.weapon-detail.max-w-4xl')?getComputedStyle(c.querySelector('.weapon-detail.max-w-4xl')).maxWidth:null,detailWidth:c.querySelector('.weapon-detail.max-w-4xl')?.getBoundingClientRect().width??null,legacyBack:!!document.querySelector('#nzGlobalBack'),viewport:innerWidth,nativeStructure:[...document.querySelectorAll('header,nav,#headBox,#firstHeading,#firstHeadingTools,#p-cactions,.bz-bar,#footer,.footer-public,[class*=h5-],[id*=h5],[class*=mobile]')].filter(x=>!el.contains(x)).map(x=>({id:x.id,cls:typeof x.className==='string'?x.className.slice(0,100):'',visible:vis(x)})).slice(0,40)}})()`),`mount ${route.title}`);
  assert(!state.loadFailed,'NZM mount reported failure: '+JSON.stringify(errors.slice(0,5)));
  assert.equal(decodeURIComponent(state.url),decodeURIComponent(url),'Unexpected browser destination');
  assert.equal(state.route,route.path);assert(!state.failed,'Fallback marker present');
  assert(state.nativeTitle&&state.nativeTools&&state.nativeFooter,'Native Wiki title/tools/footer not visible: '+JSON.stringify({title:state.nativeTitle,tools:state.nativeTools,footer:state.nativeFooter,mobile,htmlFont:state.htmlFont,structure:state.nativeStructure}));
  assert(!state.wholePageIframe&&!state.widgetIframes,'Unexpected whole-page iframe');
  assert.equal(state.htmlFont,'16px','Managed native host root must preserve source 16px scale');assert(!state.legacyBack,'Legacy fixed return control still active');
  if(route===detail&&!mobile)assert.equal(state.detailMax,'896px','Weapon detail max width does not match source');
  if(route===detail)assert(state.text.includes('精绝兽神')||state.heading.some(x=>x.includes('精绝兽神')),'Detail heading missing');
  if(route===home)assert(state.home,'Home component missing');
  if(route===weapons||route===detail){state.images=await wait(()=>ev(`[...document.querySelectorAll('[data-nzm-content] img')].filter(i=>i.complete&&i.naturalWidth>0).length`),'load a real weapon image',50);}
  const {text,...safe}=state;report.push({...safe,mobile});
  console.log(JSON.stringify({page:route.title,version:state.release,images:state.images,headings:state.heading,nativeChrome:true,mobile,htmlFont:state.htmlFont,nativeBodyFont:state.nativeBodyFont,detailMax:state.detailMax,detailWidth:state.detailWidth,legacyBack:state.legacyBack,scrollWidth:state.scrollWidth,viewport:state.viewport}));
 };
 await check(weapons);
 const destination=pageUrl(detail);
 const point=await wait(()=>ev(`(()=>{const a=[...document.querySelectorAll('[data-nzm-content] a[href]')].find(e=>{try{return new URL(e.href).origin===location.origin&&decodeURIComponent(new URL(e.href).pathname)===decodeURIComponent(new URL(${JSON.stringify(destination)}).pathname)&&e.getClientRects().length}catch{return false}});if(!a)return null;a.scrollIntoView({block:'center',inline:'center'});const r=a.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`),'real weapon detail link',50);
 await call('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
 await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
 await call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
 await wait(()=>ev(`decodeURIComponent(location.origin+location.pathname)===decodeURIComponent(${JSON.stringify(destination)})`),'click weapon detail');
 await check(detail,{navigate:false});
 await check(home);
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await check(perks,{mobile:true});
 assert(resources.some(r=>r.title.endsWith('.js')&&r.title.includes('/resource/')),'Native runtime JS not observed');
 assert(resources.some(r=>r.title.endsWith('.css')),'Native CSS not observed');
 assert(resources.some(r=>/\.(?:json|txt)$/.test(r.title)),'Native data not observed');
 assert(resources.filter(r=>r.title.endsWith('.js')).length>=3,'Dependency chunks not observed');
 assert(resources.every(r=>[200,304].includes(r.status)),'Failed native resource HTTP request');
 assert.equal(errors.length,0,'NZM console/network errors: '+JSON.stringify(errors.slice(0,5)));
 console.log(JSON.stringify({status:'pass',version:manifest.version,pages:report,resourceCount:resources.length,errors:0}));
} finally {
 socket?.close();proc.kill();
 // Fresh, unique temp profile only. Do not touch the user's browser.
 await sleep(250);
 if(process.platform!=='win32')fs.rmSync(profile,{recursive:true,force:true});
}
