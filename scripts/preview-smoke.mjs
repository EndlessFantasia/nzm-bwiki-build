import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root,"dist/release.json"),"utf8"));
const base = process.env.NZM_PREVIEW_URL ?? "http://127.0.0.1:4327";
const chrome = process.env.NZM_CHROME ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const profile = fs.mkdtempSync(path.join(root,".cache","preview-chrome-"));
const proc = spawn(chrome, ["--headless=new","--no-first-run","--disable-background-networking","--remote-debugging-port=0",`--user-data-dir=${profile}`,"--window-size=1440,900","about:blank"],{windowsHide:true,stdio:"ignore"});
let socket;
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const wait = async (fn,desc,tries=80) => {
  for(let i=0;i<tries;i++){try{const result=await fn();if(result)return result;}catch{}await sleep(250);}
  throw new Error("Timed out: "+desc);
};
try {
  const active=await wait(()=>fs.readFileSync(path.join(profile,"DevToolsActivePort"),"utf8"),"Chrome CDP");
  const port=Number(active.split(/\r?\n/)[0]);
  const tabs=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket=new WebSocket(tabs.find(t=>t.type==="page").webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener("open",resolve,{once:true});socket.addEventListener("error",reject,{once:true});});
  let id=0;
  const pending=new Map();
  const errors=[];
  socket.addEventListener("message",event=>{const msg=JSON.parse(event.data);if(msg.id&&pending.has(msg.id)){const [res,rej]=pending.get(msg.id);pending.delete(msg.id);msg.error?rej(msg.error):res(msg.result);}else if(msg.method==="Runtime.exceptionThrown"){errors.push(msg.params.exceptionDetails.exception?.description??msg.params.exceptionDetails.text)}else if(msg.method==="Log.entryAdded"&&msg.params.entry.level==="error"){errors.push({text:msg.params.entry.text,url:msg.params.entry.url})}});
  const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,[resolve,reject]);socket.send(JSON.stringify({id:n,method,params}));});
  const ev=async expression=>{const r=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
  await call("Runtime.enable");await call("Log.enable");await call("Page.enable");
  const route=manifest.routes.find(r=>r.path==="/weapons");
  await call("Page.navigate",{url:`${base}/?title=${encodeURIComponent(route.title)}`});
  await wait(()=>ev("Boolean(document.querySelector('#preview-iframe')?.contentDocument?.querySelector('[data-nzm-content]'))"),"weapon mount in real CLI iframe");
  const snapshot=()=>ev(`(()=>{const f=document.querySelector('#preview-iframe');const d=f.contentDocument;const c=d.querySelector('[data-nzm-content]');return {width:f.clientWidth,docWidth:d.documentElement.scrollWidth,headings:[...c.querySelectorAll('h1,h2')].slice(0,5).map(h=>h.textContent),mark:c.innerHTML.length,checkBoxes:c.querySelectorAll('input[type=checkbox]').length,buttons:c.querySelectorAll('button').length}})()`);
  const pc=await snapshot();
  const click=await ev(`(()=>{const d=document.querySelector('#preview-iframe').contentDocument;const target=[...d.querySelectorAll('[data-nzm-content] input[type=checkbox]')].find(e=>!e.checked);if(!target)return false;target.click();return target.checked})()`);
  await sleep(1200);
  const filtered=await snapshot();
  await ev("document.querySelector('[data-vp=mobile]').click()");
  await sleep(800);
  const mobile=await snapshot();
  const hostPresent=await ev("Boolean(document.querySelector('#preview-iframe').contentDocument.querySelector('[data-nzm-preview-host]'))");
  let hostChecks=null;
  if(hostPresent){
    const compact=await ev(`(()=>{const d=document.querySelector('#preview-iframe').contentDocument;const t=d.querySelector('.nzm-native-nav-toggle'),s=d.querySelector('.nzm-native-sidebar');const hidden=getComputedStyle(s).display==='none';t.click();return {hidden,expanded:t.getAttribute('aria-expanded'),visible:getComputedStyle(s).display!=='none',navLinks:s.querySelectorAll('a').length}})()`);
    const searchButton=await ev(`(()=>{const d=document.querySelector('#preview-iframe').contentDocument;const button=d.querySelector('[data-nzm-search-open]');if(!button)return false;button.click();return true})()`);
    await sleep(400);
    const sourceSearch=await ev(`(()=>{const d=document.querySelector('#preview-iframe').contentDocument;return Boolean(d.querySelector('.palette, dialog[open], [role="dialog"][aria-modal="true"]'))})()`);
    if(sourceSearch)await ev(`(()=>{const frame=document.querySelector('#preview-iframe');const d=frame.contentDocument;d.dispatchEvent(new frame.contentWindow.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));const dlg=d.querySelector('dialog[open]');if(dlg)dlg.close()})()`);
    await ev(`(()=>{const d=document.querySelector('#preview-iframe').contentDocument;const button=d.querySelector('[data-host-search]');if(button){const details=button.closest('details');if(details)details.open=true;button.click()}})()`);
    await ev(`(()=>{const d=document.querySelector('#preview-iframe').contentDocument;const i=d.querySelector('.nzm-native-search input');i.value='精绝兽神';i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    const matches=await wait(()=>ev(`[...document.querySelector('#preview-iframe').contentDocument.querySelectorAll('.nzm-native-results a')].map(a=>a.textContent)`).then(x=>x.length?x:null),"preview host search");
    const searchTitle=await ev(`(()=>{const d=document.querySelector('#preview-iframe').contentDocument;const a=d.querySelector('.nzm-native-results a');const title=new URL(a.href).searchParams.get('title');a.click();return title})()`);
    await wait(()=>ev(`(()=>{const f=document.querySelector('#preview-iframe');return Boolean(f?.contentDocument?.querySelector('[data-nzm-content]')&&new URL(f.contentWindow.location.href).searchParams.get('title')===${JSON.stringify(searchTitle)})})()`),"host search result navigation");
    const homeTitle=await ev(`(()=>{const d=document.querySelector('#preview-iframe').contentDocument;const a=d.querySelector('.nzm-native-brand');const title=new URL(a.href).searchParams.get('title');a.click();return title})()`);
    await wait(()=>ev(`(()=>{const f=document.querySelector('#preview-iframe');return Boolean(f?.contentDocument?.querySelector('[data-nzm-content]')&&new URL(f.contentWindow.location.href).searchParams.get('title')===${JSON.stringify(homeTitle)})})()`),"native brand home");
    const homeMount=await snapshot();
    await ev(`(()=>{const d=document.querySelector('#preview-iframe').contentDocument;d.querySelector('.nzm-native-nav-toggle').click();const a=[...d.querySelectorAll('.nzm-native-sidebar a')].find(a=>new URL(a.href).searchParams.get('title')===${JSON.stringify(route.title)});a.click()})()`);
    await wait(()=>ev(`(()=>{const f=document.querySelector('#preview-iframe');return Boolean(f?.contentDocument?.querySelector('[data-nzm-content]')&&new URL(f.contentWindow.location.href).searchParams.get('title')===${JSON.stringify(route.title)})})()`),"native sidebar navigation");
    hostChecks={compact,searchButton,sourceSearch,matches,searchTitle,homeTitle,homeMount,sidebarReturned:true};
  }
  const destination=await ev(`(()=>{const d=document.querySelector('#preview-iframe').contentDocument;const a=d.querySelector('[data-nzm-content] a[href^="/view?title="]');if(!a)return null;const u=new URL(a.href);const title=u.searchParams.get('title');a.click();return title})()`);
  const navigated=destination&&await wait(()=>ev(`(()=>{const f=document.querySelector('#preview-iframe');const d=f?.contentDocument;return Boolean(d?.querySelector('[data-nzm-content]')&&new URL(f.contentWindow.location.href).searchParams.get('title')===${JSON.stringify(destination)})})()`),"native weapon detail navigation");
  const detail=navigated?await snapshot():null;
  let directHome=null;
  if(hostPresent){
    await call("Page.navigate",{url:base+"/site"});
    await wait(()=>ev("Boolean(document.querySelector('[data-nzm-content]'))"),"direct /site homepage");
    const homeState=()=>ev(`(()=>{const root=document.querySelector('[data-nzm-content]');const visible=e=>{const rect=e.getBoundingClientRect();return rect.top>=0&&rect.bottom<=innerHeight&&rect.width>0};return {links:[...root.querySelectorAll('a')].map(a=>a.textContent.trim()).filter(Boolean),shortcutLabels:[...root.querySelectorAll('kbd')].map(k=>({text:k.textContent,visible:visible(k)})),scrollTop:scrollY,scrollHeight:document.documentElement.scrollHeight,viewport:innerHeight}})()`);
    const first=await homeState();
    await ev("window.scrollTo(0,document.documentElement.scrollHeight)");
    await sleep(350);
    const bottom=await homeState();
    const shot=await call("Page.captureScreenshot",{format:"png"});
    const finalScreenshot=path.join(root,".cache","native-home-scroll.png");
    fs.writeFileSync(finalScreenshot,Buffer.from(shot.data,"base64"));
    directHome={first,bottom,screenshot:finalScreenshot};
  }
  console.log(JSON.stringify({route:route.path,pc,click,filtered,mobile,hostChecks,destination,navigated,detail,directHome,consoleErrors:errors},null,2));
  if(!click||pc.mark<1000||filtered.mark===pc.mark||mobile.width>400||!navigated||errors.some(err=>!err?.url?.endsWith("/favicon.ico")))process.exitCode=1;
}finally{socket?.close();proc.kill();}
