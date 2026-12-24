import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {canonicalWikiText,canonicalWikiJson} from './bwiki-wikitext.mjs';
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const bytes=b=>Buffer.byteLength(b);
const maxText=2*1024*1024,maxShard=Math.floor(1.6*1024*1024);
export const nativeRaw=(title,model='javascript')=>'/nzwl/index.php?title='+encodeURIComponent(title)+'&action=raw&ctype='+encodeURIComponent({javascript:'text/javascript',css:'text/css',json:'application/json'}[model]||'text/plain');
async function walk(base,dir=base){const files=[];for(const e of await fs.readdir(dir,{withFileTypes:true})){const f=path.join(dir,e.name);if(e.isDirectory())files.push(...await walk(base,f));else if(e.isFile())files.push(path.relative(base,f).split(path.sep).join('/'));else throw Error('Unsupported asset '+f)}return files.sort()}
async function scriptRefs(ts,code,filename){
 const source=ts.createSourceFile(filename,code,ts.ScriptTarget.ESNext,true,ts.ScriptKind.JS);
 if(source.parseDiagnostics?.length)throw Error('Cannot parse emitted JS '+filename);
 const refs=[];function visit(node){
  let spec=null;
  if(ts.isImportDeclaration(node)||ts.isExportDeclaration(node))spec=node.moduleSpecifier;
  else if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword){
   // esbuild emits static import specifiers. Refuse computed dynamic import.
   if(!ts.isStringLiteralLike(node.arguments[0]))throw Error('Computed dynamic import unsupported in '+filename);
   spec=node.arguments[0];
  }
  if(spec){if(!ts.isStringLiteralLike(spec))throw Error('Nonliteral module specifier');refs.push({text:spec.text,start:spec.getStart(source),end:spec.end})}
  ts.forEachChild(node,visit);
 }visit(source);return refs;
}
export function splitJsonEnvelopes(text,limit=maxShard){
 const result=[];let from=0;
 if(!text.length)return [canonicalWikiJson({chunk:''})];
 const boundary=(i)=>i>from&&i<text.length&&/^[\uDC00-\uDFFF]$/.test(text[i])&&/^[\uD800-\uDBFF]$/.test(text[i-1])?i-1:i;
 while(from<text.length){
  let lo=from+1,hi=text.length,best=from,bestText='';
  while(lo<=hi){const mid=Math.floor((lo+hi)/2),end=boundary(mid);const candidate=canonicalWikiJson({chunk:text.slice(from,end)});
   if(bytes(candidate)<=limit){if(end>best){best=end;bestText=candidate;}lo=mid+1;}else hi=mid-1;
  }
  if(best===from)throw Error('JSON envelope limit too small for one code point');
  result.push(bestText);from=best;
 }
 return result;
}
export async function prepareNative({root,dist,release,routes,production,shards=false,textModel=false,stage}){
 const req=createRequire(path.join(root,'.cache/source/package.json'));
 const ts=req('typescript'),assetsDir=path.join(dist,'assets');
 const moduleFiles=(await walk(assetsDir)).filter(f=>/\.m?js$/.test(f));
 const modules=new Map(),nativeItems=[],added=new Map();
 for(const f of moduleFiles){
  const original=canonicalWikiText(await fs.readFile(path.join(assetsDir,f),'utf8'));
  const digest=hash(Buffer.from(original)),title='MediaWiki:NZM/resource/js/'+digest+'.js';
  modules.set(f,{original,title,url:nativeRaw(title),digest});
 }
 const hasRuntimeFeature=name=>[...modules.values()].some(x=>x.original.includes(name));
 if(shards&&!hasRuntimeFeature('dataKey'))throw Error('Native shard mode requires rebuilt runtime with Route.dataKey support');
 if(!textModel&&(!hasRuntimeFeature('dataParts')||!hasRuntimeFeature('assetParts')))throw Error('Native JSON envelope mode requires rebuilt runtime with route dataParts + derived assetParts support');
 async function add(title,text,model){
  text=canonicalWikiText(text);
  if(bytes(text)>=maxText)throw Error('Native text page exceeds observed 2MiB: '+title+' '+bytes(text));
  const digest=hash(Buffer.from(text));if(added.has(title)){if(added.get(title)!==digest)throw Error('Native resource title collision '+title);return;}added.set(title,digest);
  await stage(title,text,model,'stage-native-resources');
  nativeItems.push({title,url:nativeRaw(title,model),sha256:hash(Buffer.from(text)),bytes:bytes(text),contentModel:model});
 }
 for(const [file,entry] of modules) {
  const refs=await scriptRefs(ts,entry.original,file);
  let output=entry.original;
  for(const ref of refs.sort((a,b)=>b.start-a.start)){
   if(!ref.text.startsWith('.'))throw Error('External/bare module specifier in '+file+': '+ref.text);
   const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),ref.text));
   const imported=modules.get(target);if(!imported)throw Error('Missing JS chunk '+file+' -> '+target);
   output=output.slice(0,ref.start)+JSON.stringify(imported.url)+output.slice(ref.end);
  }
  await add(entry.title,output,'javascript');
 }
 const runtime=modules.get(release.runtime.replace(/^\/assets\//,''));assert(runtime,'Runtime JS missing from native module map');
 // Inline redistributed open-font WOFF2 (Geist OFL; KaTeX). Do not use data
 // URI for arbitrary images or scripts. If target CSP disallows font data,
 // sandbox must fail and deployment must stop or use approved font source.
 const originalCSS=await fs.readFile(path.join(dist,release.style.replace(/^\//,'')),'utf8');
 let css=originalCSS;
 const fontFaces=[...css.matchAll(/@font-face\s*\{[^}]+\}/g)];
 for(const face of fontFaces){
  const fontUrl=/url\((?:"|')?([^)'"]*\.woff2)(?:"|')?\)/i.exec(face[0]);
  if(!fontUrl)continue;const f=path.resolve(assetsDir,fontUrl[1]);assert(f.startsWith(assetsDir+path.sep),'Font path escaped assets');
  const data=await fs.readFile(f),src='src:url("data:font/woff2;base64,'+data.toString('base64')+'") format("woff2")';
  const replacement=face[0].replace(/src\s*:[^;}]*/i,src);
  css=css.replace(face[0],replacement);
 }
 // CSS font declarations without WOFF2 data must be local() or already
 // approved. Relative font URLs would resolve to MediaWiki index.php.
 if(/url\((?:"|')?(?:\.\/|\.\.\/)[^)]*(?:woff2?|ttf)/i.test(css))throw Error('Unrewritten relative font URL');
 css=canonicalWikiText(css);const styleTitle='MediaWiki:NZM/resource/css/'+hash(Buffer.from(css))+'.css';await add(styleTitle,css,'css');
 const derivedMap={},derivedParts={};
 // Store only standard JSON content; the compact serialized payload is an
 // outer JSON string so MediaWiki's pretty printer cannot expand its tree.
 // Split only between Unicode code points, bounding actual canonical bytes.
 async function envelopes(text){
  const urls=[];
  for(const content of splitJsonEnvelopes(text,maxShard)){
   const title='MediaWiki:NZM/resource/fragments/'+hash(Buffer.from(content))+'.json';
   await add(title,content,'json');urls.push(nativeRaw(title,'json'));
  }
  return urls;
 }
 async function directText(text){
  const payload=canonicalWikiText(text);assert(bytes(payload)<maxText);
  const title='MediaWiki:NZM/resource/data/'+hash(Buffer.from(payload))+'.txt';
  await add(title,payload,'text');return nativeRaw(title,'text');
 }
 for(const {path:publicPath,relative} of production.versionedPublic){
  const text=canonicalWikiText(await fs.readFile(path.join(dist,relative),'utf8'));JSON.parse(text);
  if(textModel&&bytes(text)<maxText)derivedMap[publicPath]=await directText(text);
  else {derivedParts[publicPath]=await envelopes(text);derivedMap[publicPath]=derivedParts[publicPath][0];}
 }
 const groups=Array.from({length:32},()=>[]),nativeRoutes=[];
 async function standalone(r,text){
  text=canonicalWikiText(text);
  if(textModel&&bytes(text)<maxText){nativeRoutes.push({...r,data:await directText(text)});return;}
  const urls=await envelopes(text);nativeRoutes.push({...r,data:urls[0],dataParts:urls});
 }
 function shardContent(items){
  const data=Object.fromEntries(items.map(({route,text})=>[route.path,text]));
  return textModel?JSON.stringify(data):canonicalWikiJson(data);
 }
 for(const r of routes){
  const text=canonicalWikiText(await fs.readFile(path.join(dist,r.data.replace(/^\//,'')),'utf8'));
  if(!shards||bytes(shardContent([{route:r,text}]))>maxShard){await standalone(r,text);continue}
  const bucket=parseInt(hash(Buffer.from(r.path)).slice(0,2),16)>>>3;
  groups[bucket].push({route:r,text});
 }
 async function emit(items){
  if(!items.length)return;
  const content=shardContent(items);
  assert(bytes(content)<=maxShard,'Shard exceeds configured limit after exact formatting');
  const model=textModel?'text':'json',ext=textModel?'txt':'json';
  const title='MediaWiki:NZM/resource/shards/'+hash(Buffer.from(content))+'.'+ext;
  await add(title,content,model);
  for(const {route} of items)nativeRoutes.push({...route,data:nativeRaw(title,model),dataKey:route.path});
 }
 for(const group of groups){
  group.sort((a,b)=>a.route.path.localeCompare(b.route.path));let items=[];
  for(const item of group){
   if(items.length&&bytes(shardContent([...items,item]))>maxShard){await emit(items);items=[]}
   if(bytes(shardContent([item]))>maxShard){await standalone(item.route,item.text);continue}
   items.push(item);
  }
  await emit(items);
 }
 nativeRoutes.sort((a,b)=>a.path.localeCompare(b.path));
 assert.equal(nativeRoutes.length,routes.length);
 const manifest={protocol:1,version:release.version,commit:release.commit,sourceOnly:true,complete:true,runtime:runtime.url,style:nativeRaw(styleTitle,'css'),routes:nativeRoutes,navigation:release.navigation,assetMap:derivedMap,production:{...production,assetBase:production.publicAssetBase,assetMirrorBase:'https://endlessfantasia.github.io/nzm-wiki',assetMap:derivedMap,assetParts:derivedParts,transport:'mediawiki-raw-same-origin',shards,dataModel:textModel?'text':'json-envelope'}};
 const text=canonicalWikiJson(manifest);
 const manifestTitle='MediaWiki:NZM/release/'+release.version+'/'+hash(Buffer.from(text))+'.json';
 await add(manifestTitle,text,'json');
 return {manifest,manifestTitle,manifestUrl:nativeRaw(manifestTitle,'json'),manifestSha256:hash(Buffer.from(text)),runtime:runtime.url,style:nativeRaw(styleTitle,'css'),files:nativeItems.length,bytes:nativeItems.reduce((s,f)=>s+f.bytes,0),nativeItems};
}






