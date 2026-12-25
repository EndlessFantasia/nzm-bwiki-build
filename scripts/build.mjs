import {adaptDerivedJsonConsumer} from './derived-json-adapter.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {prepareSource,sourceDir,root,defaultRepo,defaultRevision} from './prepare-source.mjs';
import {makeSerializer} from './serialize.mjs';
import {stagePublic} from './stage-public.mjs';
import {loadWeaponImageDimensions} from './weapon-image-dimensions.mjs';

const args=process.argv.slice(2);
const flag=(name)=>{const i=args.indexOf(name);return i<0?undefined:args[i+1]};
const onlyRoute=flag('--route');
const fromRelease=flag('--from-release');
const requestedOut=path.resolve(root,flag('--out')||'dist');
if(!requestedOut.startsWith(root+path.sep)) throw new Error('Output must stay in managed project');
if(onlyRoute&&!flag('--out'))throw new Error('Partial route builds must use --out .cache/<test-directory>');
const replacing=fs.existsSync(path.join(requestedOut,'release.json'));
const outDir=replacing?path.join(root,'.cache','staging',crypto.randomUUID()):requestedOut;
process.env.NODE_ENV='production';
process.env.NEXT_PUBLIC_BASE_PATH='';
const {sha}=prepareSource({repo:flag('--repository')||defaultRepo,revision:flag('--revision')||defaultRevision,install:true});
const sourceRequire=createRequire(path.join(sourceDir,'package.json'));
const ts=sourceRequire('typescript');
const esbuild=createRequire(sourceRequire.resolve('tsx'))('esbuild');
const React=sourceRequire('react');
const refMarker=Symbol.for('nzm.bwiki.client-reference');
const runtimeDir=path.join(root,'runtime');
const temp=path.join(sourceDir,'.nzm-build');
fs.mkdirSync(temp,{recursive:true});fs.mkdirSync(outDir,{recursive:true});fs.mkdirSync(path.join(outDir,'data'),{recursive:true});fs.mkdirSync(path.join(outDir,'assets'),{recursive:true});
const slash=x=>x.replaceAll('\\','/');
const json=x=>JSON.stringify(x);
const absoluteModule=id=>path.join(sourceDir,...id.split('/'));
const relId=file=>slash(path.relative(sourceDir,file));
const buildTime=new Date().toISOString();
const runtimeAliases={'next/link':'next-link.tsx','next/image':'next-image.tsx','next/navigation':'next-navigation.ts','next/dynamic':'next-dynamic.tsx'};
const clientRefCode=`const REF=Symbol.for('nzm.bwiki.client-reference'); const client=(id,name)=>Object.assign(function ClientReference(){throw Error('Client component executed on server '+id+':'+name)}, {[REF]:{id,name}});`;
const clientModules=new Map();
const references=new Map();
const recordReference=(id,name)=>{if(!references.has(id)) references.set(id,new Set());references.get(id).add(name)};
// Use the main site's own derivation, not hand-maintained duplicate search/stats data.
if(!fs.existsSync(path.join(sourceDir,'public','search-index.json'))||!fs.existsSync(path.join(sourceDir,'public','weapon-stats.json'))){
  execFileSync(process.execPath,[sourceRequire.resolve('tsx/cli'),'scripts/generate-search-index.ts'],{cwd:sourceDir,stdio:'inherit'});
}

const clientEl=(id,name,p={})=>({$:'e',t:{$:'c',id,name},p});
const fragmentEl=(...children)=>({$:'e',t:{$:'fragment'},p:{children}});
function composeHost(page,route,id){
  if(route==='/desktop/calculator')return page;
  // The original route only contained a heading; expose the actual existing
  // MDX calculators in the BWIKI tools entry, with their real shared algorithms.
  if(route==='/damage')page=fragmentEl(page,clientEl('components/DamageCalculator.tsx','DamageCalculator'),clientEl('components/CritCalculator.tsx','CritCalculator'));
  const framed=id?.startsWith('app/(pages)/')?clientEl('app/(pages)/layout.tsx','default',{children:page}):page;
  return clientEl('components/BossDifficultyProvider.tsx','BossDifficultyProvider',{
    children:fragmentEl(framed,clientEl('components/GlobalTools.tsx','GlobalTools'))
  });
}
function scanReferences(value){if(value===null||typeof value!=='object')return;if(value.$==='c')recordReference(value.id,value.name);if(Array.isArray(value))for(const child of value)scanReferences(child);else for(const child of Object.values(value))scanReferences(child);}

function moduleExports(file,code) {
  const parsed=ts.createSourceFile(file,code,ts.ScriptTarget.Latest,true,file.endsWith('tsx')?ts.ScriptKind.TSX:file.endsWith('jsx')?ts.ScriptKind.JSX:ts.ScriptKind.TS);
  const has=(node,kind)=>node.modifiers?.some(m=>m.kind===kind);
  const client=parsed.statements.some(s=>ts.isExpressionStatement(s)&&ts.isStringLiteral(s.expression)&&s.expression.text==='use client');
  if(!client)return null;
  const names=new Set();
  for(const statement of parsed.statements){
    if(ts.isExportAssignment(statement)&&!statement.isExportEquals) names.add('default');
    if(ts.isExportDeclaration(statement)&&!statement.isTypeOnly){
      if(statement.exportClause&&ts.isNamedExports(statement.exportClause))for(const item of statement.exportClause.elements)if(!item.isTypeOnly)names.add(item.name.text);
      else if(!statement.exportClause) throw new Error(`Client star exports require explicit adapter: ${file}`);
    }
    if(!has(statement,ts.SyntaxKind.ExportKeyword)||has(statement,ts.SyntaxKind.DeclareKeyword))continue;
    if(has(statement,ts.SyntaxKind.DefaultKeyword)){names.add('default');continue;}
    if(ts.isVariableStatement(statement))for(const d of statement.declarationList.declarations)if(ts.isIdentifier(d.name))names.add(d.name.text);
    if((ts.isFunctionDeclaration(statement)||ts.isClassDeclaration(statement)||ts.isEnumDeclaration(statement))&&statement.name)names.add(statement.name.text);
  }
  return [...names];
}
function stub(id,names){clientModules.set(id,names);let i=0;return clientRefCode+'\n'+names.map(name=>{const variable=`r${i++}`;return `const ${variable}=client(${json(id)},${json(name)});export {${variable} as ${name}};`}).join('\n');}

const serverPlugin={name:'nzm-server-client-boundaries',setup(build){
  build.onResolve({filter:/^next\/(link|image|navigation|dynamic)$/},({path:p})=>({path:p,namespace:'nzm-next-server'}));
  build.onLoad({filter:/.*/,namespace:'nzm-next-server'},({path:p})=>{
    if(p==='next/link'||p==='next/image')return {contents:stub(p,['default']),loader:'js'};
    if(p==='next/navigation') return {contents:`export function notFound(){throw Error('NEXT_NOT_FOUND')} export function redirect(to){throw Error('NEXT_REDIRECT:'+to)} export const permanentRedirect=redirect;export const usePathname=()=>''; export const useSearchParams=()=>new URLSearchParams();export const useRouter=()=>({});`,loader:'js'};
    if(p==='next/dynamic')return {contents:`export default function dynamic(load){return async function DynamicComponent(props){const mod=await load();return (mod.default??mod)(props)}}`,loader:'js'};
  });
  build.onLoad({filter:/\.[jt]sx?$/},({path:file})=>{
    if(!file.startsWith(sourceDir+path.sep)||file.includes(`${path.sep}node_modules${path.sep}`))return;
    const code=fs.readFileSync(file,'utf8');
    if(relId(file)==='app/page.tsx'){
      const replaced=code.replace(/\{\s*href:\s*"\/records"\s*,\s*icon:\s*"\/icons\/home\/records\.png"\s*,\s*title:\s*"战绩面板"\s*,?\s*\}/,'{\n    href: "/builds",\n    icon: "/icons/home/builds.png",\n    title: "攻略搭配",\n  }');
      if(replaced!==code)return {contents:replaced,loader:'tsx',resolveDir:path.dirname(file)};
    }
    if(!/^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use client["']\s*;?/.test(code))return;
    const names=moduleExports(file,code);if(!names)return;
    return {contents:stub(relId(file),names),loader:'js',resolveDir:path.dirname(file)};
  });
}};

const config=await import(pathToFileURL(path.join(sourceDir,'scripts/static-build-config.ts')).href);
const extensions=config.getPageExtensions(false,sourceDir);
function walk(dir){const result=[];for(const ent of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,ent.name);if(ent.isDirectory()){if(!ent.name.startsWith('_'))result.push(...walk(p));}else if(ent.name.startsWith('page.')&&extensions.includes(ent.name.slice(5)))result.push(p);}return result;}
const pages=walk(path.join(sourceDir,'app')).map(file=>{
  const id=relId(file);
  const dir=slash(path.relative(path.join(sourceDir,'app'),path.dirname(file))).split('/').filter(s=>s&&!(s.startsWith('(')&&s.endsWith(')')));
  return {id,file,pattern:'/'+dir.join('/')};
}).sort((a,b)=>a.pattern.localeCompare(b.pattern));
const exclusions=[];
const eligible=pages.filter(p=>{
  if(p.pattern==='/desktop/settings'){exclusions.push({...p,reason:'Tauri desktop-only settings, not BWIKI web content'});return false;}
  if(p.pattern==='/records'||p.pattern.startsWith('/records/')){exclusions.push({...p,reason:'Records panel disabled on BWIKI'});return false;}
  if(onlyRoute&&p.pattern!==onlyRoute&&!p.pattern.startsWith(onlyRoute+'/'))return false;
  return true;
});
if(!eligible.length)throw Error(`No routes match ${onlyRoute??''}`);
const tasks=[];const errors=[];const routes=[];const titles=new Set();let expected=0;
if(fromRelease){
  const previous=path.resolve(root,fromRelease);
  if(!previous.startsWith(root+path.sep)||previous===outDir)throw Error('Repack input must be a separate generated release within the project');
  const old=JSON.parse(fs.readFileSync(path.join(previous,'release.json'),'utf8'));
  const oldReport=JSON.parse(fs.readFileSync(path.join(previous,'build-report.json'),'utf8'));
  if(old.commit!==sha||!old.complete||oldReport.errors.length)throw Error('Repack requires a complete release from the exact committed source');
  for(const route of old.routes){
    const dataFile=path.join(previous,route.data.slice(1));
    const data=JSON.parse(fs.readFileSync(dataFile,'utf8'));
    if(data.hostComposition!==2){
      // v1 ended each regular route with Calculator; reuse the exact page tree,
      // replacing only the generated host wrappers rather than source UI.
      const oldChildren=data.tree?.t?.$==='fragment'?data.tree?.p?.children:null;
      const oldPage=Array.isArray(oldChildren)&&oldChildren.length===2&&oldChildren[1]?.t?.id==='components/Calculator.tsx'?oldChildren[0]:data.tree;
      data.tree=composeHost(oldPage,route.path,route.source);data.hostComposition=2;
    }
    scanReferences(data.tree);
    fs.writeFileSync(path.join(outDir,route.data.slice(1)),json(data));routes.push(route);
  }
  expected=oldReport.expected;
  console.log(`[server] reusing ${routes.length} verified rendered trees from the same Git commit (adapter-only rebuild)`);
}else{
let entry=eligible.map((p,i)=>`import * as m${i} from ${json(p.file)};`).join('\n');
entry+='\nexport const pages=['+eligible.map((p,i)=>`{id:${json(p.id)},pattern:${json(p.pattern)},module:m${i}}`).join(',')+'];';
entry+=`\n${clientRefCode}\nexport const Calculator=client('components/Calculator.tsx','Calculator');`;
const serverOutput=path.join(temp,'server.mjs');
console.log(`[server] compiling ${eligible.length} actual Next page modules`);
await esbuild.build({stdin:{contents:entry,resolveDir:sourceDir,sourcefile:'nzm-route-entry.ts',loader:'ts'},outfile:serverOutput,absWorkingDir:sourceDir,bundle:true,format:'esm',platform:'node',target:'node24',packages:'external',jsx:'automatic',tsconfig:path.join(sourceDir,'tsconfig.json'),plugins:[serverPlugin],define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_BASE_PATH':'""'},banner:{js:'import {createRequire as __nzmCreateRequire} from "node:module"; const require=__nzmCreateRequire(import.meta.url);'},logLevel:'warning'});
const previousDir=process.cwd();process.chdir(sourceDir);
const server=await import(pathToFileURL(serverOutput).href+'?t='+Date.now());
const topTitles={'/':'首页','/weapons':'武器图鉴','/weapons/td':'塔防武器','/perks':'插件图鉴','/bosses':'首领图鉴','/enemies':'敌人图鉴','/enemies/lc':'猎场敌人','/enemies/td':'塔防敌人','/tower-defense':'塔防图鉴','/traps':'陷阱图鉴','/cards':'卡片图鉴','/overlimit':'超限图鉴','/guides':'玩法指南','/posts':'资料与攻略','/builds':'配装指南','/multiplier':'乘区资料','/damage':'伤害计算器','/origin':'源初','/lighthouse':'灯塔','/season-talents':'赛季天赋','/survival':'生存模式','/preview':'版本前瞻','/s4-5':'S4.5 更新内容','/credits':'关于本站','/studio':'攻略工作室','/desktop/calculator':'独立计算器'};
function nativeTitle(route,metadata){
 if(topTitles[route])return topTitles[route];
 let prefix='';for(const k of Object.keys(topTitles).sort((a,b)=>b.length-a.length))if(k!=='/'&&route.startsWith(k+'/')){prefix=k;break;}
 const remaining=route.slice(prefix.length).split('/').filter(Boolean).map(s=>{try{return decodeURIComponent(s)}catch{return s}}).join('/');
 const normalized=remaining.replace(/[\[\]{}<>|#%\x00-\x1f]/g,'_');
 return (prefix?topTitles[prefix]+'/':'条目/')+normalized;
}
function pathnameFor(pattern,params){return pattern.replace(/\[\[?\.\.\.([^\]]+)\]\]?/g,(_,k)=>{const v=params[k];return Array.isArray(v)?v.map(s=>encodeURIComponent(String(s))).join('/'):v==null?'':encodeURIComponent(String(v))}).replace(/\[([^\]]+)\]/g,(_,k)=>{if(params[k]==null)throw Error(`Missing param ${k}`);return encodeURIComponent(String(params[k]))});}
for(const {id,pattern,module:M} of server.pages){
  try{
    const params=pattern.includes('[')?(await M.generateStaticParams?.()):[{}];
    if(!Array.isArray(params))throw Error('Dynamic route has no static parameter generator');
    for(const param of params){const p=pathnameFor(pattern,param??{});tasks.push({id,pattern,M,param:param??{},path:p});}
  }catch(error){errors.push({pattern,id,stage:'params',message:String(error?.message||error)});console.error('[params error]',pattern,error.message);}
}
console.log(`[server] discovered ${tasks.length} concrete route instances`);
expected=tasks.length;
let completed=0;
for(const task of tasks){
 try{
  const {M,path:route,param}=task;const routeProps={params:Promise.resolve(param),searchParams:Promise.resolve({})};
  if(typeof M.default!=='function')throw Error('Missing page component');
  // Both server pages and client-only pages use the same React element model. Next
  // page promises are resolved only for client pages; server pages get real Promises.
  const props=M.default[refMarker]?{params:param,searchParams:{}}:routeProps;
  const page=React.createElement(M.default,props);
  const serializer=makeSerializer(React);
  const tree=composeHost(await serializer.encode(page,route),route,task.id);
  scanReferences(tree);
  let title=nativeTitle(route);if(titles.has(title))title+='~'+crypto.createHash('sha256').update(route).digest('hex').slice(0,6);titles.add(title);
  const file=crypto.createHash('sha256').update(route).digest('hex').slice(0,20)+'.json';
  fs.writeFileSync(path.join(outDir,'data',file),json({path:route,title,tree,hostComposition:2}));
  routes.push({path:route,title,data:'/data/'+file,source:task.id});
 }catch(error){errors.push({path:task.path,pattern:task.pattern,id:task.id,stage:'render',message:String(error?.message||error).slice(0,3500)});if(errors.length<12)console.error('[route error]',task.path,String(error?.message||error).slice(0,380));}
 if(++completed%100===0)console.log(`[server] ${completed}/${tasks.length}, ${routes.length} rendered, ${errors.length} errors`);
}
process.chdir(previousDir);
}
if(!routes.length){fs.writeFileSync(path.join(outDir,'build-report.json'),json({source:sha,errors,exclusions}));throw Error('No routes rendered; see build-report.json');}

console.log(`[browser] compiling ${references.size} referenced actual source modules`);
function registryGroup(id){
  if(id==='app/studio/Studio.tsx'||id.startsWith('app/studio/'))return 'studio';
  if(id.startsWith('components/season-talents/')||id==='app/(pages)/guides/client.tsx')return 'talents';
  if(id.startsWith('components/build-guides/'))return 'builds';
  if(id==='components/HuntingGrowthChart.tsx'||id==='components/WeaponAttenuationChart.tsx')return 'charts';
  return 'core';
}
const resolveRegistryTarget=id=>runtimeAliases[id]?path.join(runtimeDir,runtimeAliases[id]):absoluteModule(id);
const groupedRefs=new Map();
for(const id of [...references.keys()].sort()){
  const g=registryGroup(id);
  if(!groupedRefs.has(g))groupedRefs.set(g,[]);
  groupedRefs.get(g).push(id);
}
const browserPlugin={name:'nzm-browser-platform-adapters',setup(build){
  build.onResolve({filter:/^nzm:registry$/},()=>({path:'registry',namespace:'nzm-registry'}));
  build.onResolve({filter:/^nzm-group:[a-z0-9-]+$/},({path:p})=>({path:p.slice('nzm-group:'.length),namespace:'nzm-group'}));
  build.onLoad({filter:/.*/,namespace:'nzm-group'},({path:group})=>{
    const ids=groupedRefs.get(group)||[];
    const imports=ids.map((id,i)=>`import * as g${i} from ${json(resolveRegistryTarget(id))};`).join('\n');
    const exports=ids.map((id,i)=>`${json(id)}:g${i}`).join(',');
    return {contents:`${imports}\nexport default {${exports}};`,loader:'js',resolveDir:sourceDir};
  });
  build.onLoad({filter:/.*/,namespace:'nzm-registry'},()=>{
    const coreIds=groupedRefs.get('core')||[];
    const lazyGroups=[...groupedRefs.keys()].filter(g=>g!=='core').sort();
    const coreImports=coreIds.map((id,i)=>`import * as c${i} from ${json(resolveRegistryTarget(id))};`).join('\n');
    const groupLoaders=lazyGroups.map(g=>`let p_${g};const l_${g}=()=>(p_${g}??=import(${json('nzm-group:'+g)}));`).join('\n');
    const coreEntries=coreIds.map((id,i)=>`${json(id)}:()=>Promise.resolve(c${i})`);
    const lazyEntries=lazyGroups.flatMap(g=>(groupedRefs.get(g)||[]).map(id=>`${json(id)}:()=>l_${g}().then(m=>m.default[${json(id)}])`));
    return {contents:`${coreImports}\n${groupLoaders}\nexport default {${[...coreEntries,...lazyEntries].join(',')}};`,loader:'js',resolveDir:sourceDir};
  });
  build.onResolve({filter:/^next\/(link|image|navigation|dynamic)$/},({path:p})=>({path:path.join(runtimeDir,runtimeAliases[p])}));
  build.onResolve({filter:/^@\/lib\/path$/},()=>({path:path.join(runtimeDir,'asset-path.ts')}));
  build.onResolve({filter:/^@\/lib\/icp-filing$/},()=>({path:path.join(runtimeDir,'filing-mode.ts')}));
  build.onResolve({filter:/^(?:node:|fs$|path$|next\/(?:server|headers|font\/))/},({path:p,importer})=>({errors:[{text:`Unsupported Node/Next server dependency ${p} exposed by ${relId(importer)}`}]}));
  build.onLoad({filter:/\.[jt]sx?$/},({path:file})=>{
    if(!file.startsWith(sourceDir+path.sep)||file.includes(`${path.sep}node_modules${path.sep}`))return;
    let code=fs.readFileSync(file,'utf8');let changed=false;const id=relId(file);
    const adaptedJson=adaptDerivedJsonConsumer(id,code);if(adaptedJson!==null){code=adaptedJson;changed=true;}
    if(code.includes('maskImage')&&code.includes('getAssetPath(')){
      const rewritten=code.replace(/import\s*\{([^}]*)\bgetAssetPath\b([^}]*)\}\s*from\s*["']@\/lib\/path["']/,'import {$1getAssetPath, getCorsAssetPath$2} from "@/lib/path"').replace(/(maskImage\s*(?:=|:)\s*`url\("\$\{)getAssetPath\(/g,'$1getCorsAssetPath(');
      if(rewritten!==code){code=rewritten;changed=true;}
    }
    if(id==='components/SearchPalette.tsx'){
      const stripped=code.replace(/^\s*\{[^\n]*path:\s*["']\/records["'][^\n]*\}\s*,?\r?\n/m,'');
      if(stripped!==code){code=stripped;changed=true;}
    }
    if(id==='components/IcpFilingNotice.tsx') {code=fs.readFileSync(path.join(root,'patches/source/IcpFilingNotice.tsx'),'utf8');changed=true;}
    if(id==='components/HoverPreviewPanel.tsx') {code=code.replace('document.body,','document.querySelector("[data-nzm-portal]") ?? document.body,');changed=true;}
    if(id==='components/season-talents/TalentPassiveSelector.tsx') {code=code.replace('</dialog>, document.body);','</dialog>, document.querySelector("[data-nzm-portal]") ?? document.body);');changed=true;}
    if(id==='components/PerkGuideDialog.tsx') {code=code.replace('if (recordPerkGuideVisit(window.localStorage, version)) element.showModal();','recordPerkGuideVisit(window.localStorage, version);');changed=true;}
    if(id==='components/BossDifficultyProvider.tsx'){code=code.replaceAll('window.location.pathname','canonicalPath()');code=`import {canonicalPath} from ${json(path.join(runtimeDir,'bridge.ts'))};\n`+code;changed=true;}
    if(id==='components/Calculator.tsx') {
      const start=code.indexOf('function evaluate(expr: string): number | null {');const end=code.indexOf('\n// bonus ',start);
      if(start<0||end<0)throw Error('Calculator evaluator boundary changed; review adapter before compiling');
      code=code.slice(0,start)+`function evaluate(expr: string): number | null { return evaluateNormalized(expr); }\n`+code.slice(end);
      code=`import {evaluateNormalized} from ${json(path.join(runtimeDir,'arithmetic.ts'))};\n`+code;changed=true;
    }
    if(!changed)return;return {contents:code,loader:file.endsWith('.tsx')?'tsx':'ts',resolveDir:path.dirname(file)};
  });
}};
const weaponImageDimensions=loadWeaponImageDimensions(path.join(sourceDir,'public'));
console.log("[weapon-images] "+Object.keys(weaponImageDimensions).length+" real image dimensions");
// Live BWIKI serves pages in Quirks Mode (no <!DOCTYPE html>), where CSS class
// selectors are ASCII case-insensitive. Keep whitespace/syntax minification but
// disable identifier minification so esbuild emits readable, file-scoped CSS
// Module names (`talent_editor_header`, etc.) instead of colliding `.R`/`.r`.
const browserBuild=await esbuild.build({entryPoints:{runtime:path.join(runtimeDir,'main.tsx')},outdir:path.join(outDir,'assets'),absWorkingDir:sourceDir,bundle:true,splitting:true,format:'esm',platform:'browser',target:['es2020'],jsx:'automatic',minifyWhitespace:true,minifySyntax:true,minifyIdentifiers:false,metafile:true,entryNames:'[name]',chunkNames:'chunks/[name]-[hash]',assetNames:'files/[name]-[hash]',tsconfig:path.join(sourceDir,'tsconfig.json'),nodePaths:[path.join(sourceDir,'node_modules')],plugins:[browserPlugin],define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_BASE_PATH':'""','process.env.NEXT_PUBLIC_SITE_VERSION':json(sha.slice(0,12)),'process.env.NEXT_PUBLIC_SITE_MODE':'"bwiki"','__NZM_WEAPON_IMAGE_DIMENSIONS__':json(weaponImageDimensions)},logLevel:'warning'});
// Export native navigation from the exact business navigation data used by
// the clean Next SiteShell, without loading or duplicating that giant shell.
const navOut=path.join(temp,'navigation.mjs');
await esbuild.build({entryPoints:[path.join(sourceDir,'lib/site-navigation.ts')],outfile:navOut,bundle:true,format:'esm',platform:'node',target:'node24',absWorkingDir:sourceDir,tsconfig:path.join(sourceDir,'tsconfig.json'),logLevel:'warning'});
const nav=await import(pathToFileURL(navOut).href+'?t='+Date.now());
const filterNavItems=items=>(items||[]).filter(item=>item?.id!=='records'&&item?.href!=='/records');
const navigation={
  featured:filterNavItems(nav.SITE_NAV_FEATURED_ITEMS),
  sections:(nav.SITE_NAV_SECTIONS||[]).map(s=>({...s,items:filterNavItems(s.items)})).filter(s=>s.items.length>0),
  footer:nav.SITE_NAV_FOOTER_ITEM
};
for(const route of routes){
  let pathname=route.path;try{pathname=decodeURI(pathname)}catch{}
  route.navigation=nav.resolveSiteNavigation({pathname,hash:''})??(route.path==='/damage'?{activeItemId:'damage',sectionLabel:'工具',itemLabel:'伤害计算器'}:null);
}
const runtime='/assets/runtime.js';
const digest=filename=>crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
const assets=Object.entries(browserBuild.metafile.outputs).map(([file,meta])=>({path:'/'+slash(path.relative(outDir,path.resolve(sourceDir,file))),size:meta.bytes,sha256:digest(path.resolve(sourceDir,file))}));
if(!onlyRoute)execFileSync(process.execPath,[path.join(root,'scripts/style.mjs')],{cwd:root,stdio:'inherit',env:{...process.env,NZM_DIST_DIR:outDir}});
const css=path.join(outDir,'assets/site.css');const styleHash=fs.existsSync(css)?digest(css):null;
const publicAssets=stagePublic(sourceDir,outDir);
const routeHashes=routes.map(r=>[r.path,digest(path.join(outDir,r.data.slice(1)))]).sort((a,b)=>a[0].localeCompare(b[0]));
const version=sha.slice(0,12)+'-'+crypto.createHash('sha256').update(json({assets,styleHash,routeHashes,navigation,derived:publicAssets.derived})).digest('hex').slice(0,8);
const report={source:sha,version,buildTime,eligiblePageModules:eligible.length,expected,rendered:routes.length,errors,exclusions:exclusions.map(({pattern,id,reason})=>({pattern,id,reason})),clientReferenceCount:references.size,assets,styleHash,publicAssets,adapterOnly:!!fromRelease};
const release={protocol:1,version,commit:sha,buildTime,runtime,style:'/assets/site.css',navigation,routes:routes.sort((a,b)=>a.path.localeCompare(b.path)),assets,publicAssets,sourceOnly:true,complete:!errors.length&&!onlyRoute};
fs.writeFileSync(path.join(outDir,'release.json'),json(release));fs.writeFileSync(path.join(outDir,'build-report.json'),JSON.stringify(report,null,2));
console.log(`[release] ${version}: ${routes.length}/${expected} rendered; ${errors.length} failures, ${assets.length} JS chunks.`);
if(!onlyRoute)execFileSync(process.execPath,[path.join(root,'scripts/publish-plan.mjs')],{cwd:root,stdio:'inherit',env:{...process.env,NZM_DIST_DIR:outDir,...(replacing?{NZM_PREVIOUS_PLAN:path.join(requestedOut,'publish-plan.json')}:{})}});
if(errors.length){console.error('Incomplete release kept at '+outDir+'; an existing active release has not been replaced.');process.exitCode=2;}
else if(replacing){
  const saved=path.join(root,'.cache','release-history',Date.now()+'-'+path.basename(requestedOut));
  fs.mkdirSync(path.dirname(saved),{recursive:true});fs.renameSync(requestedOut,saved);
  try{fs.renameSync(outDir,requestedOut);}catch(error){fs.renameSync(saved,requestedOut);throw error;}
  console.log('Previous local release preserved at '+saved+'; current release promoted to '+requestedOut);
}

