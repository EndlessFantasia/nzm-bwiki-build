import {nativeUiPages,NATIVE_UI_TITLES} from './bwiki-native-ui.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {prepareNative} from './bwiki-native-release.mjs';
import {canonicalWikiText,canonicalWikiJson} from './bwiki-wikitext.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const json=v=>JSON.stringify(v,null,2)+'\n';
const normalized=s=>s.trim().replaceAll('_',' ').replace(/\s+/g,' ').toLowerCase();
function inside(base,p){const res=path.resolve(base,p);const rel=path.relative(base,res);if(!rel||rel.startsWith('..')||path.isAbsolute(rel))throw Error('Unsafe relative path '+p);return res}
function safeTitle(title){
 if(!title||/[\x00-\x1f\x7f%#<>\[\]{}|\\]/u.test(title)||Buffer.byteLength(title)>255||title.split('/').some(s=>!s||s==='.'||s==='..'))throw Error('Unsupported BWIKI title '+JSON.stringify(title));
 return title;
}
export function productionTitle(route,homepage='首页'){
 if(route==='/')return safeTitle(homepage);
 if(typeof route!=='string'||!route.startsWith('/')||route.startsWith('//')||/[?\r\n#]/.test(route))throw Error('Invalid main route '+route);
 const segments=route.slice(1).split('/').map(s=>{const d=decodeURIComponent(s);if(d.includes('/'))throw Error('Encoded route slash '+route);return d});
 if(!/^[a-z][a-z0-9-]*$/.test(segments[0]))throw Error('Expected main route group '+route);
 const title=segments.join('/');
 // MediaWiki first-letter case normalization, only top namespace route.
 return safeTitle(title[0].toUpperCase()+title.slice(1));
}
function wikiRel(title){return title.split('/').map(s=>s.replace(/[%:*?"<>|]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase().padStart(2,'0'))).join('/')+'.wikitext'}
function hosting(value,version){if(!value)return null;const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('Static host must be plain HTTPS base URL');return u.href.replace(/\/+$/,'')+'/'+version+'/'}
function encodedPublic(base,file){return base.replace(/\/+$/,'')+'/'+file.split('/').map(encodeURIComponent).join('/')}
async function list(base,cur=base){const output=[];for(const ent of await fs.readdir(cur,{withFileTypes:true})){const file=path.join(cur,ent.name);if(ent.isSymbolicLink())throw Error('Unexpected symlink: '+file);if(ent.isDirectory())output.push(...await list(base,file));else if(ent.isFile())output.push(path.relative(base,file).split(path.sep).join('/'));else throw Error('Unexpected artifact type')}return output.sort()}
async function readJson(p){return JSON.parse(await fs.readFile(p,'utf8'))}
const args=process.argv.slice(2);const flag=k=>{let i=args.indexOf(k);return i<0?undefined:args[i+1]};const multi=k=>args.flatMap((v,i)=>v===k?[args[i+1]]:[]);
export function classifyOperation(op,baseline,previous,allowReplace=new Set()){
 // Require a live baseline for *every* write, even a new page.
 if(!baseline||!Object.hasOwn(baseline,'exists'))return {...op,decision:'read-required'};
 if(baseline.exists===false)return {...op,decision:'create',precondition:{createonly:true},rollback:{kind:'retain-created-stub',reason:'Never delete pages automatically'}};
 const revId=baseline.revId??baseline.revid;
 if(baseline.exists!==true||!Number.isInteger(revId)||revId<=0||typeof baseline.text!=='string'||typeof baseline.contentModel!=='string')throw Error('Incomplete baseline for '+op.title);
 const oldHash=sha(Buffer.from(baseline.text));if(baseline.sha256&&baseline.sha256!==oldHash)throw Error('Baseline hash mismatch '+op.title);
 if(oldHash===op.sha256&&baseline.contentModel===op.contentModel)return {...op,decision:'unchanged',precondition:{baserevid:revId,expectedSha256:oldHash}};
 if(!((previous?.sha256===oldHash&&previous?.contentModel===baseline.contentModel)||allowReplace.has(op.title)))return {...op,decision:'conflict',reason:'Existing page is not known managed revision; explicit per-title review required',precondition:{baserevid:revId,expectedSha256:oldHash}};
 return {...op,decision:'update',precondition:{baserevid:revId,expectedSha256:oldHash},rollback:{kind:'restore-backup',revision:revId,sha256:oldHash,contentModel:baseline.contentModel}};
}

export async function buildPlan(options={}){
 const dist=path.resolve(root,options.dist||'dist');
 const release=await readJson(path.join(dist,'release.json'));
 assert.equal(release.complete,true,'Full successful build required');
 assert.equal(release.sourceOnly,true);
 assert(/^[a-z0-9.-]+$/i.test(release.version),'Invalid release version');
 const out=path.resolve(root,options.out||'.cache/bwiki-production/'+release.version);
 if(!out.startsWith(root+path.sep)||out===dist||out.startsWith(dist+path.sep))throw Error('Production staging output must stay outside the existing dist snapshot');
 if(await fs.stat(out).catch(()=>null))throw Error('Output already exists; choose another --out to preserve staging/backup');
 const base=hosting(options.base,release.version),mirrors=(options.mirrors||[]).map(v=>hosting(v,release.version));
 const homepage=options.homepage||'首页', publicAssetBase=options.publicAssetBase||'https://nzm-wiki.com';
 if(new URL(publicAssetBase).protocol!=='https:')throw Error('Public asset base must be HTTPS');
 const staticDir=path.join(out,'static',release.version),workspace=path.join(out,'workspace');
 await fs.mkdir(staticDir,{recursive:true});
 const staticFiles=[],publicInventory=[];
 async function stageStatic(file,from){
  const dest=inside(staticDir,file),bytes=await fs.readFile(from);
  await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,bytes);
  staticFiles.push({path:file,bytes:bytes.length,sha256:sha(bytes)});
 }
 for(const directory of ['assets','data']){
  const source=path.join(dist,directory);
  for(const f of await list(source))await stageStatic(directory+'/'+f,inside(source,f));
 }
 const versionedPublic=['search-index.json','weapon-stats.json'];
 for(const f of versionedPublic)await stageStatic('public/'+f,inside(path.join(dist,'public'),f));
 // Public wiki-derived media already hosted by canonical main site is listed
 // and hashed for verification. Never copy/upload these third-party assets.
 for(const f of await list(path.join(dist,'public'))){
  const bytes=await fs.readFile(inside(path.join(dist,'public'),f));
  publicInventory.push({path:'/'+f,bytes:bytes.length,sha256:sha(bytes),policy:versionedPublic.includes(f)?'release-derived-data':'existing-public-reference-only',url:encodedPublic(publicAssetBase,f)});
 }
 const sandbox=!!options.sandboxRoutes?.length;
 const sourceRoutes=sandbox?release.routes.filter(r=>options.sandboxRoutes.includes(r.path)):release.routes;
 if(sandbox&&sourceRoutes.length!==new Set(options.sandboxRoutes).size)throw Error('Unknown/duplicate sandbox route');
 const seen=new Set(),routes=sourceRoutes.map(r=>{
  const title=productionTitle(r.path,homepage),key=normalized(title);if(seen.has(key))throw Error('MediaWiki title collision '+title);seen.add(key);
  const relative=r.data.replace(/^\//,''); assert(relative.startsWith('data/'));assert(staticFiles.some(f=>f.path===relative),'Missing route data '+r.path);
  return {...r,title};
 });
 if(!sandbox)assert(routes.find(r=>r.path==='/'),'Missing main homepage');
 const production={publicAssetBase,versionedPublic:versionedPublic.map(f=>({path:'/'+f,relative:'public/'+f})),wikiBase:'/nzwl/',rootTitle:homepage,frontend:'external-static-component; native Wiki pages',license:'AGPL-3.0-only / CC BY-SA 4.0; third-party game assets excluded',sourceUrl:'https://nzm-wiki.com/'};
 const manifest={...release,routes,production};
 const manifestText=json(manifest);
 await fs.writeFile(path.join(staticDir,'release.json'),manifestText);
 staticFiles.push({path:'release.json',bytes:Buffer.byteLength(manifestText),sha256:sha(Buffer.from(manifestText))});
 // Copy original source and builder licensing into static payload when
 // present. No raw refs, secret files or cache are permitted.
 for(const folder of ['licenses']) {
  const from=path.join(dist,folder);
  if(await fs.stat(from).catch(()=>null))for(const f of await list(from))await stageStatic(folder+'/'+f,inside(from,f));
 }
 for(const f of ['LICENSE','LICENSE-CONTENT','NOTICE.md']){
  const from=path.join(root,f);if(await fs.stat(from).catch(()=>null))await stageStatic('licenses/builder/'+f,from).catch(e=>{throw e});
 }
 const dedup=new Map(staticFiles.map(f=>[f.path,f]));staticFiles.splice(0,staticFiles.length,...[...dedup.values()].sort((a,b)=>a.path.localeCompare(b.path)));
 const index={version:release.version,commit:release.commit,manifestSha256:sha(Buffer.from(manifestText)),files:staticFiles};
 await fs.writeFile(path.join(staticDir,'integrity.json'),json(index));
 const previous=options.previous?await readJson(path.resolve(options.previous)):null;
 const baseline=options.baseline?await readJson(path.resolve(options.baseline)):null;
 const prevByTitle=new Map((previous?.operations||[]).map(op=>[op.title,op]));
 const baselinePages=Object.fromEntries(Array.isArray(baseline?.pages)?baseline.pages.map(p=>[p.title,p]):Object.entries(baseline?.pages||{}));
 const operations=[],sandboxNotes=[];
 const allow=new Set(options.allowReplace||[]);
 for(const title of allow)if(![homepage,'MediaWiki:Sidebar',...NATIVE_UI_TITLES].includes(title))throw Error('Only explicitly reviewed homepage, Sidebar or four managed host UI pages can replace unmanaged content');
 async function stage(title,text,contentModel,phase) {
  text=contentModel==='json'?canonicalWikiJson(JSON.parse(text)):canonicalWikiText(text);
  safeTitle(title);
  const relative='pages/'+wikiRel(title);
  const file=inside(workspace,relative);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,text,'utf8');
  const op={title,contentModel,phase,workspaceFile:relative,bytes:Buffer.byteLength(text),sha256:sha(Buffer.from(text))};
  const action=classifyOperation(op,baselinePages[title],prevByTitle.get(title),allow);
  if(action.decision==='update'){
   const backup='backups/'+wikiRel(title),b=inside(out,backup);await fs.mkdir(path.dirname(b),{recursive:true});await fs.writeFile(b,baselinePages[title].text,'utf8');
   action.rollback.backupFile=backup;
   action.rollback.guard='Restore only if current remote revid/hash equals confirmed write result';
  } operations.push(action);
 }
 const native=options.native?await prepareNative({root,dist,release,routes,production,shards:!!options.shards,textModel:!!options.textModel,stage}):null;
 const marker='<!-- NZM-BWIKI managed component route; source https://nzm-wiki.com/ -->\n';
 for(const r of routes.filter(r=>r.path!=='/'||sandbox))await stage((sandbox?'NZM-Sandbox/':'')+r.title,marker+'{{#widget:'+(sandbox?'NZM-Sandbox':'NZM')+'|route='+r.path+(sandbox&&native?'|manifest='+native.manifestUrl+'|version='+release.version+'|sandbox=1':'')+'}}\n[https://nzm-wiki.com'+r.path+' 原站]','wikitext','stage-routes');
 if(options.loader&&options.widget){
  const loader=await fs.readFile(inside(root,options.loader),'utf8');let widget=await fs.readFile(inside(root,options.widget),'utf8');
  // Raw BWIKI loader URLs are edge-cached. Bind the stable Widget script
  // reference to the exact canonical loader content, not to a release ID.
  const loaderVersion=sha(Buffer.from(canonicalWikiText(loader))).slice(0,12);
  widget=widget.replace(/(&amp;ctype=text%2Fjavascript)(?=")/i,'$1&amp;v='+loaderVersion);
  if(sandbox){
   const replaced=widget.replace(/MediaWiki(?::|%3A)NZM(?:\/|%2F)Loader\.js/gi,m=>m.includes('%2F')||m.includes('%2f')?'MediaWiki%3ANZM%2FSandbox%2FLoader.js':'MediaWiki:NZM/Sandbox/Loader.js');
   if(replaced===widget&&!/NZM(?:\/|%2F)Sandbox(?:\/|%2F)Loader\.js/i.test(widget))throw Error('Sandbox Widget template does not identify loader raw URL');
   widget=replaced;
  }
  await stage(sandbox?'MediaWiki:NZM/Sandbox/Loader.js':'MediaWiki:NZM/Loader.js',loader,'javascript','stage-loader');
  await stage(sandbox?'Widget:NZM-Sandbox':'Widget:NZM',widget,'wikitext','stage-loader');
 }else sandboxNotes.push('Production loader/Widget not supplied; no unverified implementation staged.');
 if(native&&!sandbox){for(const ui of await nativeUiPages({root,commit:release.commit}))await stage(ui.title,ui.text,ui.contentModel,ui.phase);}
 const titleByPath=new Map(routes.map(r=>[r.path,r.title]));
 const links=item=>titleByPath.has(item.href)?'** '+titleByPath.get(item.href)+'|'+item.label:null;
 if(!sandbox){
 const sidebar=['* navigation','** '+homepage+'|首页',...(release.navigation?.featured||[]).map(links).filter(Boolean)];
 for(const sec of release.navigation?.sections||[]){const lines=sec.items.map(links).filter(Boolean);if(lines.length)sidebar.push('* '+sec.label,...lines)}
 if(release.navigation?.footer){const f=links(release.navigation.footer);if(f)sidebar.push('* 其他',f)}
 sidebar.push('* SEARCH');
 const navigationCandidate=sidebar.join('\n')+'\n';
 await fs.writeFile(path.join(out,'navigation-candidate.wikitext'),navigationCandidate,'utf8');
 if(options.includeNavigation)await stage('MediaWiki:Sidebar',navigationCandidate,'wikitext','stage-navigation');
 const pointer=native?{release:release.version,version:release.version,commit:release.commit,protocol:1,manifest:native.manifestUrl,manifestSha256:native.manifestSha256,runtime:native.runtime,style:native.style}:{version:release.version,commit:release.commit,bases:[base,...mirrors].filter(Boolean),manifest:'release.json',manifestSha256:index.manifestSha256,protocol:1};
 await stage('MediaWiki:NZM/ActiveRelease.json',json(pointer),'json','activate-pointer');
 await stage(homepage,marker+'{{#widget:NZM|route=/}}\n<div class="nzm-source-attribution">来源：[https://nzm-wiki.com/ 逆战未来维基（nzm-wiki）] · 代码 AGPL-3.0-only · 内容 CC BY-SA 4.0</div>\n','wikitext','activate-homepage');
 }
 const phaseOrder=['stage-native-resources','stage-loader','stage-native-ui','stage-routes','stage-navigation','activate-pointer','activate-homepage'];
 operations.sort((a,b)=>phaseOrder.indexOf(a.phase)-phaseOrder.indexOf(b.phase)||a.title.localeCompare(b.title));
 const counts={};for(const op of operations)counts[op.decision]=(counts[op.decision]||0)+1;
 const plan={schema:1,mode:'production-plan-only',sandbox,native,includeNavigation:!!options.includeNavigation,navigationCandidate:sandbox?null:'navigation-candidate.wikitext',version:release.version,commit:release.commit,static:{directory:'static/'+release.version,base,mirrors,manifestSha256:index.manifestSha256,files:staticFiles.length,bytes:staticFiles.reduce((a,f)=>a+f.bytes,0)},publicInventory:'public-inventory.json',operations,
  nativeUi:native&&!sandbox?{schema:1,titles:NATIVE_UI_TITLES}:null,counts,readyForApply:false,requiredBeforeApply:[native?'Authorized native raw same-origin ESM/CSS/JSON and font CSP sandbox passed; verify every native resource hash.':'Static hosts deployed and byte-hash verified; CORS and ESM/CSS MIME verified.', 'Authorized real BWIKI sandbox passed browser PC/mobile and offline fallback; verify namespace content models and effective API limits.', 'All remote baselines read and approved, no unresolved conflict, no unverified read-required action.', 'Explicit approval of staged Sidebar/homepage and native platform attribution.', ...sandboxNotes],
  ordering:[native?'Publish content-addressed native resources; verify raw MIME, content hashes and manifest':'Publish immutable static payload to approved hosts; verify index + manifest','Test independent sandbox without changing homepage or navigation','Stage managed loader and native route stubs using 20-page or smaller batches with revid/createonly guards and rate limit','Review and update Sidebar only if explicitly approved','Switch ActiveRelease pointer only after all previous steps verified','Switch root homepage last; keep all previous pages and version assets','Rollback existing changed pages in reverse phase order only against verified write revid/hash; never delete old or created pages'],
  batch:{maximumPlannedPages:20,delayMilliseconds:1500,stopOnAnyConflictOrError:true,assert:'user',maxlag:5,checkpoint:'record actual returned revid and post-write hash for each operation'},
  oldPagesPolicy:'never delete; no redirects or compatibility aliases for old Chinese route titles'};
 await fs.writeFile(path.join(out,'public-inventory.json'),json(publicInventory));
 await fs.writeFile(path.join(out,'release-plan.json'),json(plan));
 console.log('Prepared '+routes.length+' native route stubs; '+staticFiles.length+' immutable files; '+Math.round(plan.static.bytes/1048576)+' MiB. No remote writes. '+JSON.stringify(counts));
 return plan;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await buildPlan({dist:flag('--dist'),out:flag('--out'),base:flag('--base'),mirrors:multi('--mirror-base'),publicAssetBase:flag('--public-assets'),homepage:flag('--homepage-title'),loader:flag('--loader-file'),widget:flag('--widget-file'),baseline:flag('--baseline'),previous:flag('--previous-plan'),allowReplace:multi('--allow-replace-title'),native:args.includes('--native'),shards:args.includes('--native-shards'),textModel:args.includes('--native-text'),sandboxRoutes:multi('--sandbox-route'),includeNavigation:args.includes('--include-navigation')});






