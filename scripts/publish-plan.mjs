import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
const root=fileURLToPath(new URL('..', import.meta.url));
const dist=path.resolve(process.env.NZM_DIST_DIR||path.join(root,'dist'));
const source=path.resolve(process.env.NZM_SOURCE_DIR||path.join(root,'.cache/source'));
const workspace=path.join(dist,'bwiki-workspace');
const raw=await fs.readFile(path.join(dist,'release.json'),'utf8');
const release=JSON.parse(raw);
if(!Array.isArray(release.routes)||!release.version) throw new Error('Invalid release manifest');
const version=String(release.version).replace(/[^\w.-]+/g,'-');
const prefix='MediaWiki:NZM/releases/'+version+'/';
const seen=new Set(), operations=[], artifacts=[];
const previousPlan=await fs.readFile(process.env.NZM_PREVIOUS_PLAN||path.join(dist,'publish-plan.json'),'utf8').then(JSON.parse).catch(()=>null);
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const relWiki=title=>title.trim().split('/').map(s=>{
  if(!s||s==='.'||s==='..'||/[\\\x00-\x1f]/.test(s)) throw new Error('Unsafe Wiki title: '+title);
  return s.replace(/[%:*?"<>|]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase().padStart(2,'0'));
}).join('/')+'.wikitext';
async function stage(title,text,type='wikitext',phase='stage') {
  const canonical=title.replace(/_/g,' ').toLowerCase();
  if(seen.has(canonical)) throw new Error('Duplicate Wiki title '+title);
  seen.add(canonical);
  const rel=relWiki(title);
  const file=path.join(workspace,'pages',...rel.split('/'));
  await fs.mkdir(path.dirname(file),{recursive:true});
  await fs.writeFile(file,text,'utf8');
  operations.push({title,contentModel:type,phase,workspaceFile:'pages/'+rel,sha256:sha(Buffer.from(text)),bytes:Buffer.byteLength(text)});
}
async function list(dir,base=dir) {
  let result=[];
  for(const entry of await fs.readdir(dir,{withFileTypes:true})) {
    const p=path.join(dir,entry.name);
    if(entry.isDirectory()) result.push(...await list(p,base));
    else if(entry.isFile()) result.push(path.relative(base,p).split(path.sep).join('/'));
  }
  return result.sort();
}
function sanitizeRoute(route) {
  if(typeof route.path!=='string'||!route.path.startsWith('/')||/[{}|\r\n]/.test(route.path)) throw new Error('Unsafe route path '+JSON.stringify(route.path));
  if(typeof route.title!=='string'||!route.title.trim()) throw new Error('Missing route title');
  return route;
}
// Local Preview entry stubs are valid Workspace page filenames. Native live
// widget syntax and script loading must be tested separately before publish.
for(const r of release.routes.map(sanitizeRoute)) {
  const attribution=r.path==='/'?'\n<div class="nzm-source-attribution">来源：[https://nzm-wiki.com/ 逆战未来维基（nzm-wiki）] · 代码 AGPL-3.0-only · 内容 CC BY-SA 4.0</div>\n':'';
  await stage(r.title,'{{#widget:NZM|route='+r.path+'}}\n'+attribution,'wikitext','pages');
}
if(release.navigation){
  const pathToTitle=new Map(release.routes.map(r=>[r.path,r.title]));
  const nativeLink=item=>{const title=pathToTitle.get(item.href);return title?`** ${title}|${item.label}`:null;};
  const sidebar=['* navigation','** 首页|首页',...(release.navigation.featured??[]).map(nativeLink).filter(Boolean)];
  for(const group of release.navigation.sections??[]){const links=group.items.map(nativeLink).filter(Boolean);if(links.length)sidebar.push('* '+group.label,...links);}
  if(release.navigation.footer){const footer=nativeLink(release.navigation.footer);if(footer)sidebar.push('* 关于',footer);}
  sidebar.push('* SEARCH');
  await stage('MediaWiki:Sidebar',sidebar.join('\n')+'\n','wikitext','native-navigation-review');
}
const widgetSource='<div class="nzm-widget" data-nzm-root data-nzm-route="<!--{$route|escape:\'html\'}-->"></div>\n';
await stage('Widget:NZM',widgetSource,'wikitext','loader');
for(const sub of ['assets','data']) {
  const dir=path.join(dist,sub);
  if(!(await fs.stat(dir).catch(()=>null))?.isDirectory()) continue;
  for(const local of await list(dir)) {
    const file=path.join(dir,...local.split('/'));
    const kind=local.endsWith('.css')?'css':/\.(?:m?js)$/.test(local)?'javascript':local.endsWith('.json')?'json':null;
    const bytes=await fs.readFile(file);
    const dest=sub+'/'+local;
    const item={file:dest,bytes:bytes.length,sha256:sha(bytes),contentModel:kind||'binary',candidateTitle:kind?prefix+dest:null};
    artifacts.push(item);
    // Stage content as a publication candidate; explicit approval and a loader
    // compatible with MW raw URL/content-model behavior remain prerequisite.
    if(kind) await stage(item.candidateTitle,bytes.toString('utf8'),kind,'versioned');
  }
}
// The existing raw URLs are local preview URLs and are NOT compatible with
// relative JS imports on MediaWiki. Keep plan blocked until actual URL mapping
// and chunk loading are checked, rather than suggesting push as deploy.
const pointer={release:version,manifest:prefix+'release.json',state:'local-preview-only'};
await stage(prefix+'release.json',raw,'json','versioned');
await stage('MediaWiki:NZM/ActiveRelease.json',JSON.stringify(pointer,null,2)+'\n','json','activate-last');
let publicAssets=[];
try {
  const base=path.join(source,'public');
  const files=await list(base);
  publicAssets=files.map(p=>({source:'public/'+p,policy:'review-public-asset-before-upload'}));
} catch(err){ if(err.code!=='ENOENT') throw err;}
const previousByTitle=new Map((previousPlan?.operations??[]).map(op=>[op.title,op.sha256]));
const delta={newOrChanged:operations.filter(op=>previousByTitle.get(op.title)!==op.sha256).length,unchanged:operations.filter(op=>previousByTitle.get(op.title)===op.sha256).length,previousVersion:previousPlan?.version??null};
const limits={largestTextAssets:artifacts.filter(a=>a.contentModel!=='binary').sort((a,b)=>b.bytes-a.bytes).slice(0,10),targetLimitsVerified:false};
const plan={schema:1,mode:'dry-run',version,status:'blocked-until-production-adapter-validation',workspace:'bwiki-workspace',routes:release.routes.length,
  operations,artifacts,publicAssets,delta,limits,prerequisites:[
    'Confirm BWIKI permitted content model, page size, rate limit and interface permissions.',
    'Validate MediaWiki raw URLs, ESM chunk imports, stylesheet fonts, and loader mount on authorized sandbox.',
    'Review image rights and upload mapping; no bulk upload by default.',
    'Keep the native platform footer and homepage source attribution visible; preserve license and copyright notices.',
    'Check remote revid, conflicts and semantic hashes; activate pointer last after stage readback.',
    'No credentials accessed, no remote requests, no online writes.'
  ]};
// Remove obsolete files only when a prior generated plan identifies them and
// their content still matches the recorded hash. Never delete user edits.
const retained=new Set(operations.map(op=>op.workspaceFile));
for(const op of previousPlan?.operations||[]) {
  if(typeof op.workspaceFile!=='string'||retained.has(op.workspaceFile)||!op.workspaceFile.startsWith('pages/')) continue;
  const file=path.resolve(workspace,op.workspaceFile);
  const relative=path.relative(path.join(workspace,'pages'),file);
  if(relative.startsWith('..')||path.isAbsolute(relative)) continue;
  const bytes=await fs.readFile(file).catch(()=>null);
  if(bytes&&sha(bytes)===op.sha256) await fs.unlink(file);
}
await fs.mkdir(workspace,{recursive:true});
await fs.writeFile(path.join(workspace,'release-manifest.json'),raw);
await fs.writeFile(path.join(dist,'publish-plan.json'),JSON.stringify(plan,null,2)+'\n');
console.log('Dry-run: '+release.routes.length+' route stubs, '+operations.length+' planned page operations, '+artifacts.length+' artifacts, '+publicAssets.length+' public asset candidates. Production blocked pending validation.');

