import fs from "node:fs";
import path from "node:path";
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const chrome=process.env.NZM_CHROME??"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const profile=fs.mkdtempSync(path.join(root,".cache","compare-chrome-"));
const proc=spawn(chrome,["--headless=new","--no-first-run","--disable-background-networking","--remote-debugging-port=0",`--user-data-dir=${profile}`,"about:blank"],{windowsHide:true,stdio:"ignore"});
let socket;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn,desc,tries=100){for(let i=0;i<tries;i++){try{const v=await fn();if(v)return v}catch{}await sleep(250)}throw Error("Timed out: "+desc)}
try {
 const active=await wait(()=>fs.readFileSync(path.join(profile,"DevToolsActivePort"),"utf8"),"Chrome");
 const tabs=await(await fetch("http://127.0.0.1:"+Number(active.split(/\r?\n/)[0])+"/json/list")).json();
 socket=new WebSocket(tabs.find(t=>t.type==="page").webSocketDebuggerUrl);
 await new Promise((res,rej)=>{socket.addEventListener("open",res,{once:true});socket.addEventListener("error",rej,{once:true})});
 let id=0;const pending=new Map();socket.addEventListener("message",ev=>{const m=JSON.parse(ev.data);if(m.id&&pending.has(m.id)){const [r,j]=pending.get(m.id);pending.delete(m.id);m.error?j(m.error):r(m.result)}});
 const call=(method,params={})=>new Promise((res,rej)=>{const n=++id;pending.set(n,[res,rej]);socket.send(JSON.stringify({id:n,method,params}))});
 const evaluate=async expression=>{const r=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value};
 await call("Page.enable");await call("Runtime.enable");
 const targets=process.argv.slice(2);
 const urls=targets.length?targets:["https://nzm-wiki.com/","http://127.0.0.1:4327/site"];
 const measurements=[];
 for(const [index,url] of urls.entries()){
  for(const [name,width,height,mobile] of [["desktop",1440,900,false],["mobile",390,844,true]]){
   await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile});
   await call("Page.navigate",{url});
   const local=new URL(url).hostname==="127.0.0.1";
   await wait(()=>evaluate(`Boolean(document.querySelector(${JSON.stringify(local?"[data-nzm-content]":"[data-site-shell]")})&&document.querySelector(".home-page"))`),"page "+url,120);
   await evaluate("document.fonts.ready");
   await sleep(800);
   const metrics=await evaluate(`(()=>{function get(s){const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect(),c=getComputedStyle(e);return {text:e.innerText?.slice(0,100),rect:[r.x,r.y,r.width,r.height].map(Math.round),bg:c.backgroundColor,color:c.color,font:c.fontFamily,size:c.fontSize,weight:c.fontWeight,padding:c.padding,border:c.borderBottomColor,position:c.position,z:c.zIndex,overflow:c.overflow,scrollbar:c.scrollbarColor}}const local=${local};return {title:document.title,viewport:[innerWidth,innerHeight],root:get("html"),body:get("body"),header:get(local?".nzm-native-header":"[data-site-header]"),brand:get(local?".nzm-native-brand":"[data-site-sidebar] > div"),sidebar:get(local?".nzm-native-sidebar":"[data-site-sidebar]"),nav:get(local?".nzm-native-nav-item":"[data-site-sidebar] nav a"),section:get(local?".nzm-native-nav-label":"[data-site-sidebar] nav h2"),active:get('[aria-current="page"]'),home:get(".home-page"),card:get(".home-page a"),heading:get(".home-page h1"),main:get(local?".nzm-native-main":".home-page")}})()`);
   const shot=await call("Page.captureScreenshot",{format:"png"});
   const output=path.join(root,".cache",`visual-${index}-${name}.png`);fs.writeFileSync(output,Buffer.from(shot.data,"base64"));
   measurements.push({url,name,metrics,output});console.log(JSON.stringify(measurements.at(-1)));
  }
 }
 fs.writeFileSync(path.join(root,".cache","visual-measurements.json"),JSON.stringify(measurements,null,2));
}finally{socket?.close();proc.kill();}
