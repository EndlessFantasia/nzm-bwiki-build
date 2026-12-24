import {buildImportXml} from './bwiki-import-xml.mjs';
import crypto from 'node:crypto';

const DEFAULT_API='https://wiki.biligame.com/nzwl/api.php';
const SAFE_RETRY_CODES=new Set(['maxlag','readonly','ratelimited']);
const READ_METHODS=new Set(['query','paraminfo']);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const exactApi=url=>{const u=new URL(url);if(u.href!==DEFAULT_API)throw new Error('BWIKI API target is not approved');return u.href;};
const safeCode=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(value)?value:'unrecognized-error';
function retryAfterMs(response){
  const header=response?.headers?.get?.('retry-after');
  if(header==null)return null;
  const parsed=/^\d+(?:\.\d+)?$/.test(header)?Number(header)*1000:Date.parse(header)-Date.now();
  const ms=Math.ceil(Math.max(0,parsed));return Number.isSafeInteger(ms)?ms:null;
}
export class BwikiApiError extends Error {
  constructor(code,{uncertain=false,retryAfterMs=null}={}){super('BWIKI API: '+safeCode(code));this.name='BwikiApiError';this.code=safeCode(code);this.uncertain=uncertain;if(Number.isSafeInteger(retryAfterMs)&&retryAfterMs>=0)this.retryAfterMs=retryAfterMs;}
}
export function toSha1Hex(value){
  if(typeof value!=='string')return null;
  if(/^[0-9a-f]{40}$/i.test(value))return value.toLowerCase();
  if(!/^[0-9a-z]{1,31}$/i.test(value))return null;
  let n=0n;for(const c of value.toLowerCase())n=n*36n+BigInt(parseInt(c,36));
  if(n>=(1n<<160n))return null;return n.toString(16).padStart(40,'0');
}
function sha1(data){return crypto.createHash('sha1').update(data).digest('hex');}
function positiveInt(value,label,max=Number.MAX_SAFE_INTEGER){if(!Number.isSafeInteger(value)||value<=0||value>max)throw new Error('Invalid '+label);return value;}
function safeTitle(title){if(typeof title!=='string'||!title.trim()||title.length>255||/[\r\n\x00-\x1f|{}\[\]<>]/.test(title))throw new Error('Invalid wiki title');return title;}
function safeFilename(filename){safeTitle(filename);if(/[\\/:?#]/.test(filename)||filename==='.'||filename==='..')throw new Error('Invalid upload filename');return filename;}
function validTime(s){return typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(s);}
function summaryText(value){if(typeof value!=='string'||value.length===0||Buffer.byteLength(value,'utf8')>500||/[\x00-\x1f]/.test(value))throw new Error('Invalid edit summary');return value;}
function cookieParts(header){
  const map=new Map();
  if(!header)return map;
  if(typeof header!=='string'||/[\r\n\x00]/.test(header))throw new Error('Invalid BWIKI authentication cookie');
  for(const part of header.split(';')){
    const i=part.indexOf('=');if(i<1)throw new Error('Invalid BWIKI authentication cookie');
    const key=part.slice(0,i).trim(), value=part.slice(i+1).trim();
    if(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key)||/[\r\n;]/.test(value))throw new Error('Invalid BWIKI authentication cookie');
    map.set(key,value);
  }
  return map;
}
function isWriteAuthorized(env){
  // These checks are a defense in depth, not evidence of configured environment
  // protection. Workflow must use protected environment and expose flag+secrets
  // only to its deployment command on the protected main ref.
  return env.GITHUB_ACTIONS==='true'&&env.CI==='true'&&env.BWIKI_PROTECTED_DEPLOY==='1'&&env.GITHUB_REF==='refs/heads/main';
}
export class BwikiApiClient {
  #apiUrl;#fetch;#cookies;#username;#password;#expectedUser;#allowWrite;#allowLocalWrite;#env;#identity=null;#csrf=null;
  #lastRequest=0;#scheduler=Promise.resolve();#minInterval;#allowFaster;#retryCount;#timeout;#sleep;#maxPageBytes;#maxUploadBytes;#chunkSize;
  constructor({apiUrl=DEFAULT_API,cookie,botUsername,botPassword,expectedUser,allowWrite=false,allowLocalWrite=false,env=process.env,
      fetchImpl=globalThis.fetch,minIntervalMs=850,allowFaster=false,retryCount=3,timeoutMs=30000,sleep=delay,
      maxPageBytes=1_048_576,maxUploadBytes=8_388_608,chunkSize=1_048_576}={}){
    this.#apiUrl=exactApi(apiUrl);
    if(typeof fetchImpl!=='function')throw new Error('Invalid fetch function');
    if(fetchImpl===globalThis.fetch&&env!==process.env)throw new Error('Custom deployment environment is only permitted for an isolated mock transport');
    this.#fetch=fetchImpl;this.#cookies=cookieParts(cookie);this.#username=botUsername;this.#password=botPassword;
    this.#expectedUser=expectedUser;this.#allowWrite=allowWrite===true;this.#allowLocalWrite=allowLocalWrite===true;this.#env=env;
    if((botUsername&&!botPassword)||(!botUsername&&botPassword))throw new Error('Incomplete bot credentials');
    if(!Number.isSafeInteger(minIntervalMs)||minIntervalMs<0||(fetchImpl===globalThis.fetch&&minIntervalMs<500))throw new Error('Invalid API throttle');
    if(!Number.isSafeInteger(retryCount)||retryCount<0||retryCount>5)throw new Error('Invalid retry count');
    this.#retryCount=retryCount;this.#minInterval=minIntervalMs;this.#allowFaster=allowFaster===true;this.#timeout=positiveInt(timeoutMs,'API timeout',120000);
    this.#sleep=sleep;this.#maxPageBytes=positiveInt(maxPageBytes,'page byte limit',16*1024*1024);
    this.#maxUploadBytes=positiveInt(maxUploadBytes,'upload byte limit',128*1024*1024);
    this.#chunkSize=positiveInt(chunkSize,'upload chunk size',4*1024*1024);
  }
  #gate(){
    const protectedActions=isWriteAuthorized(this.#env);
    // Explicit local runner only: no synthetic GitHub/CI flags, no bot login,
    // no local fallback in an Actions job. Real transport already requires the
    // actual process.env, and all writes still verify the exact account+CSRF.
    const local=this.#allowLocalWrite&&this.#env.BWIKI_LOCAL_DEPLOY==='1'&&
      !this.#env.CI&&!this.#env.GITHUB_ACTIONS&&!this.#env.GITHUB_REF&&
      this.#cookies.has('SESSDATA')&&!this.#username;
    if(!this.#allowWrite||(!protectedActions&&!local)||typeof this.#expectedUser!=='string'||!this.#expectedUser.trim()||(!this.#cookies.size&&!this.#username))throw new Error('BWIKI write refused: protected Actions or explicit local deployment and verified expected account required');
  }
  async #throttle(){
    const next=this.#scheduler.then(async()=>{const wait=this.#lastRequest+this.#minInterval-Date.now();if(wait>0)await this.#sleep(wait);this.#lastRequest=Date.now();});
    this.#scheduler=next.catch(()=>{});await next;
  }
  #headers(){
    const headers={'User-Agent':'NZM-Wiki-Build/1.0 (https://github.com/EndlessFantasia/nzm-bwiki-build)','Accept':'application/json'};
    if(this.#cookies.size)headers.Cookie=Array.from(this.#cookies,([k,v])=>k+'='+v).join('; ');
    return headers;
  }
  #absorb(res){
    for(const str of res.headers?.getSetCookie?.()||[]){
      const raw=str.split(';',1)[0],i=raw.indexOf('=');
      if(i<1)continue;
      const key=raw.slice(0,i).trim(),value=raw.slice(i+1).trim();
      if(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key)||/[\r\n;]/.test(value))continue;
      if(!value||/;\s*max-age\s*=\s*0(?:;|$)/i.test(str)||value==='deleted')this.#cookies.delete(key);
      else this.#cookies.set(key,value);
    }
  }
  async #request(params,{write=false,form=null,login=false,noRetry=false}={}){
    const action=String(params.action);
    if(write)this.#gate();
    else if(!READ_METHODS.has(action))throw new Error('Read-only BWIKI API operation refused');
    if(!write&&form)throw new Error('Read-only multipart operation refused');
    if(write&&!login&&(!this.#identity||this.#identity.name!==this.#expectedUser))throw new Error('BWIKI account identity not verified');
    const fields={format:'json',formatversion:'2',maxlag:'5',...params};
    if(write&&!login){fields.assert='user';fields.assertuser=this.#expectedUser;}
    let attempts=0;
    for(;;){
      await this.#throttle();
      let response,data;
      try{
        const url=new URL(this.#apiUrl);
        let body;const headers=this.#headers();
        // Never put secrets in a URL or follow redirects to other hosts.
        if(write){
          if(form){body=new FormData();for(const [k,v] of form.entries())body.append(k,v);for(const [k,v] of Object.entries(fields))body.set(k,String(v));}
          else{body=new URLSearchParams(Object.entries(fields).map(([k,v])=>[k,String(v)]));headers['Content-Type']='application/x-www-form-urlencoded';}
        }else for(const [k,v] of Object.entries(fields))url.searchParams.set(k,String(v));
        response=await this.#fetch(url,{method:write?'POST':'GET',headers,body,redirect:'error',signal:AbortSignal.timeout(this.#timeout)});
        this.#absorb(response);
        if(!response.ok){
          // An HTTP or transport failure may happen *after* a change commits.
          // Never retry an ambiguous write.
          if(!write&&[429,500,502,503,504].includes(response.status)&&attempts<this.#retryCount){await this.#sleep(this.#retryDelay(attempts++,response));continue;}
          throw new BwikiApiError('http-'+response.status,{uncertain:write,retryAfterMs:retryAfterMs(response)});
        }
        data=await response.json();
      }catch(err){
        if(err instanceof BwikiApiError)throw err;
        if(!write&&attempts<this.#retryCount){await this.#sleep(this.#retryDelay(attempts++));continue;}
        // Do not expose transport error text, response body, request or headers.
        throw new BwikiApiError('transport-or-invalid-json',{uncertain:write,retryAfterMs:retryAfterMs(response)});
      }
      if(!data||typeof data!=='object')throw new BwikiApiError('invalid-response',{uncertain:write});
      if(data.error){
        const code=safeCode(data.error.code);
        if(!noRetry&&SAFE_RETRY_CODES.has(code)&&attempts<this.#retryCount){await this.#sleep(this.#retryDelay(attempts++,response));continue;}
        throw new BwikiApiError(code,{retryAfterMs:retryAfterMs(response)});
      }
      return data;
    }
  }
  #retryDelay(attempt,response){
    const requested=retryAfterMs(response)??0;
    if(requested>300_000)throw new BwikiApiError('retry-after-exceeds-ci-budget',{retryAfterMs:requested});
    return Math.max(Math.min(30_000,1000*2**attempt),requested);
  }
  async authenticate(){
    this.#gate();
    if(this.#username){
      const initial=await this.#request({action:'query',meta:'tokens',type:'login'});
      const token=initial?.query?.tokens?.logintoken;
      if(typeof token!=='string'||!token)throw new BwikiApiError('missing-login-token');
      const result=await this.#request({action:'login',lgname:this.#username,lgpassword:this.#password,lgtoken:token},{write:true,login:true});
      if(result.login?.result!=='Success')throw new BwikiApiError('bot-password-login-failed');
    }
    const result=await this.#request({action:'query',meta:'userinfo|tokens',uiprop:'rights|groups|ratelimits',type:'csrf'});
    const user=result.query?.userinfo,token=result.query?.tokens?.csrftoken;
    if(!user||user.anon!==undefined&&user.anon!==false||!user.id||user.name!==this.#expectedUser||typeof token!=='string'||!token||token==='+\\')throw new BwikiApiError('identity-or-csrf-not-verified');
    this.#identity={name:user.name,rights:new Set(user.rights||[])};
    const flags=Object.fromEntries(['apihighlimits','noratelimit','bot','markbotedits'].map(right=>[right,this.#identity.rights.has(right)]));
    const editLimits=Object.values(user.ratelimits?.edit||{}).map(item=>({hits:Number(item?.hits),seconds:Number(item?.seconds)})).filter(item=>Number.isFinite(item.hits)&&Number.isFinite(item.seconds)&&item.hits>0&&item.seconds>0);
    // Even an unrestricted MediaWiki account remains below the platform's
    // published HTTP request rate. Do not infer exemption from outer controls.
    if(this.#allowFaster&&flags.noratelimit)this.#minInterval=Math.min(this.#minInterval,600);
    this.#csrf=token;
    return {name:user.name,rights:[...this.#identity.rights],rateMetadata:{...flags,editLimits,minIntervalMs:this.#minInterval}};
  }
  async #ready(right){
    this.#gate();if(!this.#identity)await this.authenticate();
    if(right&&!this.#identity.rights.has(right))throw new BwikiApiError('missing-required-right');
  }
  async #mutate(fields,form=null){
    await this.#ready();
    try{return await this.#request({...fields,token:this.#csrf},{write:true,form});}
    catch(error){
      if(error.code!=='badtoken')throw error;
      // Badtoken is an explicit rejection; refresh exactly once, and assert same account again.
      this.#identity=null;this.#csrf=null;await this.authenticate();
      return this.#request({...fields,token:this.#csrf},{write:true,form});
    }
  }
  async siteInfo(){
    const data=await this.#request({action:'query',meta:'siteinfo',siprop:'general|namespaces|namespacealiases|fileextensions'});
    return data.query;
  }
  async readPage(title){return (await this.readPages([title]))[0];}
  async readPages(titles,{includeAttribution=false}={}){
    if(!Array.isArray(titles)||!titles.length||titles.length>20||new Set(titles).size!==titles.length)throw new Error('Read batch requires 1–20 unique titles');
    for(const title of titles)safeTitle(title);
    const output=[];let group=[];
    // Bound encoded URL length including query overhead. No POST or mutation
    // is needed for batch reads. Very large title lists split transparently.
    const params=values=>({action:'query',prop:'revisions',titles:values.join('|'),rvprop:'ids|timestamp|content|contentmodel'+(includeAttribution?'|user|comment':''),rvslots:'main',curtimestamp:'1'});
    const size=values=>new URLSearchParams({...params(values),format:'json',formatversion:'2',maxlag:'5'}).toString().length+this.#apiUrl.length+1;
    const run=async values=>{
      const data=await this.#request(params(values)),pages=data.query?.pages,current=data.curtimestamp;
      if(!Array.isArray(pages)||!validTime(current))throw new BwikiApiError('invalid-page-read');
      const normalized=new Map();
      for(const entry of data.query?.normalized||[]){if(typeof entry?.from!=='string'||typeof entry?.to!=='string'||normalized.has(entry.from))throw new BwikiApiError('invalid-title-normalization');normalized.set(entry.from,entry.to);}
      const byTitle=new Map();
      for(const page of pages){if(!page||typeof page.title!=='string'||page.invalid||byTitle.has(page.title))throw new BwikiApiError('invalid-page-read');byTitle.set(page.title,page);}
      const canonicalSeen=new Set();
      for(const title of values){
        const canonical=normalized.get(title)||title,page=byTitle.get(canonical);
        if(!page||canonicalSeen.has(canonical))throw new BwikiApiError('ambiguous-page-read');
        canonicalSeen.add(canonical);
        if(page.missing){output.push({title:page.title,exists:false,startTimestamp:current,revId:null,timestamp:null,text:null,contentModel:null});continue;}
        const rev=page.revisions?.[0],slot=rev?.slots?.main,text=slot?.content??rev?.content;
        if(!rev||!Number.isSafeInteger(rev.revid)||rev.revid<=0||!validTime(rev.timestamp)||typeof text!=='string')throw new BwikiApiError('missing-page-revision');
        output.push({title:page.title,exists:true,startTimestamp:current,revId:rev.revid,parentId:Number.isSafeInteger(rev.parentid)?rev.parentid:null,timestamp:rev.timestamp,text,contentModel:slot?.contentmodel??rev?.contentmodel??page.contentmodel??null,...(includeAttribution?{user:rev.user,comment:rev.comment}:{})});
      }
      if(canonicalSeen.size!==byTitle.size)throw new BwikiApiError('unexpected-page-read');
    };
    for(const title of titles){
      if(group.length&&size([...group,title])>6000){await run(group);group=[];}
      if(size([title])>6000)throw new Error('Encoded page title too long');
      group.push(title);
    }
    if(group.length)await run(group);
    if(new Set(output.map(page=>page.title)).size!==output.length)throw new BwikiApiError('ambiguous-page-read');
    return output;
  }
  async #readImportParents(ids){
    if(!Array.isArray(ids)||!ids.length||ids.length>20||new Set(ids).size!==ids.length||ids.some(id=>!Number.isSafeInteger(id)||id<=0))throw new BwikiApiError('invalid-import-parent-ids',{uncertain:true});
    const response=await this.#request({action:'query',prop:'revisions',revids:ids.join('|'),rvprop:'ids|timestamp|content|contentmodel|user|comment',rvslots:'main'});
    const pages=response.query?.pages,found=new Map();
    if(!Array.isArray(pages)||response.continue||response.query?.badrevids)throw new BwikiApiError('import-parent-read-incomplete',{uncertain:true});
    for(const page of pages){
      if(page.missing||page.invalid||typeof page.title!=='string'||!Array.isArray(page.revisions))throw new BwikiApiError('import-parent-read-incomplete',{uncertain:true});
      for(const rev of page.revisions){
        const slot=rev?.slots?.main,text=slot?.content??rev?.content;
        if(!ids.includes(rev?.revid)||found.has(rev.revid)||!Number.isSafeInteger(rev.parentid)||!validTime(rev.timestamp)||typeof text!=='string')throw new BwikiApiError('import-parent-read-incomplete',{uncertain:true});
        found.set(rev.revid,{title:page.title,revId:rev.revid,parentId:rev.parentid,timestamp:rev.timestamp,text,contentModel:slot?.contentmodel??rev?.contentmodel??page.contentmodel??null,user:rev.user,comment:rev.comment});
      }
    }
    if(found.size!==ids.length)throw new BwikiApiError('import-parent-read-incomplete',{uncertain:true});
    return found;
  }
  async editPage({title,text,baseline,summary,contentModel,deferVerification=false}){
    await this.#ready('edit');safeTitle(title);summaryText(summary);
    if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>this.#maxPageBytes)throw new Error('Page exceeds configured conservative byte limit');
    if(!baseline||baseline.title!==title||typeof baseline.exists!=='boolean'||!validTime(baseline.startTimestamp))throw new Error('Exact page baseline required');
    if(baseline.exists&&(!Number.isSafeInteger(baseline.revId)||baseline.revId<=0||!validTime(baseline.timestamp)||typeof baseline.text!=='string'))throw new Error('Existing page revision baseline required');
    if(!baseline.exists&&(baseline.revId!==null||baseline.timestamp!==null))throw new Error('Invalid missing page baseline');
    if(title.startsWith('MediaWiki:')&&!this.#identity.rights.has('editinterface'))throw new BwikiApiError('missing-interface-right');
    if(contentModel&&!['wikitext','javascript','css','json','Scribunto','text'].includes(contentModel))throw new Error('Unsupported content model');
    if(baseline.exists&&contentModel&&baseline.contentModel&&baseline.contentModel!==contentModel)throw new Error('Content model mismatch; no implicit conversion');
    if(baseline.exists&&baseline.text===text){
      const fresh=await this.readPage(title);
      if(fresh.revId!==baseline.revId||fresh.text!==text)throw new BwikiApiError('editconflict');
      return {status:'unchanged',revId:fresh.revId,title};
    }
    const fields={action:'edit',title,text,summary,notminor:'1',starttimestamp:baseline.startTimestamp,
      ...(baseline.exists?{nocreate:'1',baserevid:baseline.revId,basetimestamp:baseline.timestamp}:{createonly:'1'}),
      ...(contentModel?{contentmodel:contentModel}:{})};
    const result=await this.#mutate(fields);
    if(result.edit?.result!=='Success'||!Number.isSafeInteger(result.edit.newrevid??result.edit.oldrevid))throw new BwikiApiError('edit-result-unverified',{uncertain:true});
    const revId=result.edit.newrevid??result.edit.oldrevid;
    if(deferVerification===true)return {status:"edited-unverified",revId,title};
    const after=await this.readPage(title);
    if(after.title!==title||after.revId!==revId||after.text!==text||(contentModel&&after.contentModel!==contentModel))throw new BwikiApiError('post-edit-verification-failed',{uncertain:true});
    return {status:'edited',revId,title};
  }
  async importPages({pages,summary,probe=false,resources=false}){
    await this.#ready('import');await this.#ready('importupload');await this.#ready('createpage');if(resources)await this.#ready('editinterface');summaryText(summary);
    const author=this.#identity.name;
    // Validate local input before querying, then generate a current timestamp
    // immediately after the final live all-missing preflight.
    const now=()=>new Date().toISOString().replace(/\.\d{3}Z$/,'Z');
    buildImportXml(pages,{author,summary,timestamp:now(),probe,resources});
    const live=await this.readPages(pages.map(p=>p.title));
    if(live.some((p,i)=>p.title!==pages[i].title||p.exists))throw new BwikiApiError('import-title-conflict');
    const timestamp=live[0].startTimestamp;
    const xml=buildImportXml(pages,{author,summary,timestamp,probe,resources});
    const form=new FormData();form.append('xml',new Blob([xml],{type:'application/xml'}),'nzm-wiki-release.xml');
    // Import has no createonly or per-page CAS. Explicitly authorised only for
    // missing thin routes in a controlled first publication. No retries of
    // this multi-page operation, including badtoken or maxlag.
    let receipt;
    try{receipt=await this.#request({action:'import',summary,interwikiprefix:'nzm-wiki',assignknownusers:'1',token:this.#csrf},{write:true,form,noRetry:true});}
    catch(error){throw new BwikiApiError(error instanceof BwikiApiError?error.code:'import-response-unknown',{uncertain:true,retryAfterMs:error instanceof BwikiApiError?error.retryAfterMs:null});}
    const results=receipt.import;
    if(!Array.isArray(results)||results.length!==pages.length||new Set(results.map(r=>r.title)).size!==pages.length||results.some(r=>r.ns!==(resources?8:0)||r.revisions!==1||!pages.some(p=>p.title===r.title)))throw new BwikiApiError('import-receipt-unverified',{uncertain:true});
    try{
      const after=await this.readPages(pages.map(p=>p.title),{includeAttribution:true});
      const fail=()=>{throw new BwikiApiError('import-readback-unverified',{uncertain:true});};
      const matches=(r,p)=>r&&r.title===p.title&&r.text===p.text&&r.contentModel===p.contentModel&&r.user===author&&Number.isSafeInteger(r.revId)&&r.revId>0;
      const original=(r,p)=>matches(r,p)&&r.parentId===0&&r.timestamp===timestamp&&r.comment===summary;
      // BWIKI 1.37 can append a second, same-content automatic import
      // acknowledgement revision. Accept only the observed two-level chain:
      // exact original XML revision (parent=0) + documented import comment
      // on the immediate current child, never an arbitrary historical edit.
      const ids=[];
      for(let i=0;i<after.length;i++){
        const r=after[i],p=pages[i];
        if(!r.exists||!matches(r,p))fail();
        if(r.parentId===0){if(!original(r,p))fail();continue;}
        const delta=Date.parse(r.timestamp)-Date.parse(timestamp);
        if(!Number.isSafeInteger(r.parentId)||r.parentId<=0||r.revId<=r.parentId||!Number.isFinite(delta)||delta<0||delta>120000||Date.parse(r.timestamp)>Date.parse(r.startTimestamp)||typeof r.comment!=='string'||!r.comment.includes(summary)||!/\u5bfc\u5165\s*1\s*\u4e2a\u7248\u672c/u.test(r.comment))fail();
        ids.push(r.parentId);
      }
      const parents=ids.length?await this.#readImportParents(ids):new Map();
      return after.map((r,i)=>{
        if(r.parentId!==0&&!original(parents.get(r.parentId),pages[i]))fail();
        return {status:'verified',title:r.title,revId:r.revId};
      });
    }catch(error){throw new BwikiApiError(error instanceof BwikiApiError?error.code:'import-post-read-failure',{uncertain:true,retryAfterMs:error instanceof BwikiApiError?error.retryAfterMs:null});}
  }
  async readFile(filename){
    safeFilename(filename);
    const result=await this.#request({action:'query',titles:'File:'+filename,prop:'imageinfo',iiprop:'sha1|size'});
    const page=result.query?.pages?.[0],image=page?.imageinfo?.[0];
    if(!page||page.invalid)throw new BwikiApiError('invalid-file-read');
    if(page.missing&&!image)return {exists:false,sha1:null,size:null};
    const hash=toSha1Hex(image?.sha1);
    if(!hash||!Number.isSafeInteger(image?.size))throw new BwikiApiError('file-metadata-unavailable');
    return {exists:true,sha1:hash,size:image.size};
  }
  async uploadFile({filename,bytes,description='',comment}){
    await this.#ready('upload');safeFilename(filename);summaryText(comment);
    if(typeof description!=='string'||Buffer.byteLength(description,'utf8')>this.#maxPageBytes)throw new Error('Invalid file description');
    if(!(bytes instanceof Uint8Array)||bytes.byteLength<=0||bytes.byteLength>this.#maxUploadBytes)throw new Error('File exceeds configured conservative upload limit');
    const buffer=Buffer.from(bytes),hash=sha1(buffer),before=await this.readFile(filename);
    if(before.exists){
      if(before.sha1===hash&&before.size===buffer.length)return {status:'unchanged',sha1:hash,filename};
      throw new BwikiApiError('existing-file-conflict');
    }
    const common={action:'upload',filename,comment,text:description};
    let result;
    if(buffer.length<=this.#chunkSize){
      const form=new FormData();form.append('file',new Blob([buffer]),filename);
      result=await this.#mutate(common,form);
    }else{
      let filekey;
      for(let offset=0;offset<buffer.length;offset+=this.#chunkSize){
        const end=Math.min(offset+this.#chunkSize,buffer.length),form=new FormData();
        form.append('chunk',new Blob([buffer.subarray(offset,end)]),filename);
        const response=await this.#mutate({action:'upload',filename,stash:'1',filesize:buffer.length,offset,...(filekey?{filekey}:{})},form);
        const upload=response.upload;
        if(!upload||upload.warnings||!['Continue','Success'].includes(upload.result)||typeof upload.filekey!=='string'||!upload.filekey||
           (filekey&&upload.filekey!==filekey)||
           (upload.offset!==undefined&&Number(upload.offset)!==end)||
           (end<buffer.length&&(upload.result!=='Continue'||Number(upload.offset)!==end))||
           (end===buffer.length&&upload.result!=='Success'))throw new BwikiApiError('chunk-stash-verification-failed',{uncertain:true});
        filekey=upload.filekey;
      }
      // Never enable ignorewarnings; a same-name file created concurrently must fail closed.
      result=await this.#mutate({...common,filekey});
    }
    if(result.upload?.result!=='Success'||result.upload?.warnings)throw new BwikiApiError('upload-result-unverified',{uncertain:true});
    const after=await this.readFile(filename);
    if(!after.exists||after.sha1!==hash||after.size!==buffer.length)throw new BwikiApiError('post-upload-verification-failed',{uncertain:true});
    return {status:'uploaded',filename,sha1:hash};
  }
  async restorePage({baseline,expectedCurrentRevId,summary}){
    await this.#ready('edit');
    if(!baseline?.exists||typeof baseline.text!=='string')throw new Error('Restore requires existing page snapshot; automatic deletion is forbidden');
    if(!Number.isSafeInteger(expectedCurrentRevId)||expectedCurrentRevId<=0)throw new Error('Restore revision guard required');
    const now=await this.readPage(baseline.title);
    if(now.revId!==expectedCurrentRevId)throw new BwikiApiError('rollback-conflict');
    return this.editPage({title:baseline.title,text:baseline.text,baseline:now,summary,contentModel:baseline.contentModel||undefined});
  }
}


