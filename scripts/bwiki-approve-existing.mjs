import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { BwikiApiClient } from './bwiki-api.mjs';

// The owner authorized the new root and native navigation. Capture their
// precise public revisions before staging; activation refuses concurrent edits.
const out=path.resolve(process.argv[2]||'.cache/native-plan/approved-replacements.json');
const cache=path.resolve('.cache');
if(!out.startsWith(cache+path.sep))throw new Error('Approval snapshot must be staged under .cache');
const api=new BwikiApiClient({minIntervalMs:1800});
const pages=[];
const requested=['首页','MediaWiki:Sidebar'];
const live=await api.readPages(requested);
for(let i=0;i<requested.length;i++){
  const item=live[i];
  if(item.title!==requested[i])throw new Error('Unexpected canonical title');
  if(!item.exists)continue;
  if(item.contentModel!=='wikitext')throw new Error('Unexpected homepage or navigation content model');
  pages.push({title:item.title,revId:item.revId,sha256:crypto.createHash('sha256').update(item.text,'utf8').digest('hex')});
}
await fs.writeFile(out,JSON.stringify({pages},null,2)+'\n',{flag:'wx'});
console.log('Captured exact public activation baselines for '+pages.length+' existing pages.');
