import crypto from 'node:crypto';
const MAX_BYTES=1024*1024;
const resource=/^MediaWiki:NZM\/(?:resource\/(?:js\/[0-9a-f]{64}\.js|css\/[0-9a-f]{64}\.css|(?:data|shards)\/[0-9a-f]{64}\.(?:json|txt))|release\/[a-zA-Z0-9.-]+\/[0-9a-f]{64}\.json)$/;
const resourceProbe=/^MediaWiki:NZM\/Sandbox\/ResourceImportProbe-[0-9a-f]{32}\/(?:A\.js|B\.css|C\.json|D\.txt)$/;
const extModel={js:'javascript',css:'css',json:'json',txt:'text'};
const modelFormat={wikitext:'text/x-wiki',javascript:'text/javascript',css:'text/css',json:'application/json',text:'text/plain'};
const route=/^[A-Z][a-z0-9-]*(?:\/[^\x00-\x1f\x7f%#<>\[\]{}|\\:]+)*$/u;
const marker='<!-- NZM-BWIKI managed component route; source https://nzm-wiki.com/ -->\n';
const x=s=>{if(typeof s!=='string'||/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/u.test(s))throw Error('Invalid XML text');return s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');};
export function buildImportXml(pages,{author,summary,timestamp,probe=false,resources=false}){
 if(!Array.isArray(pages)||pages.length<1||pages.length>20||!/^\d+$/.test(author)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(timestamp))throw Error('Invalid XML import inputs');
 const seen=new Set();
 const body=pages.map(({title,text,contentModel},i)=>{
  if(typeof text!=='string'||typeof title!=='string'||Buffer.byteLength(title)>255||title.split('/').some(s=>!s||s==='.'||s==='..'))throw Error('Invalid XML page');
  if(resources){
   if(!(probe?resourceProbe:resource).test(title)||extModel[title.split('.').at(-1)]!==contentModel)throw Error('Import limited to new immutable resource/probe pages');
  }else if(contentModel!=='wikitext'||Buffer.byteLength(text)>2048||(!probe&&!route.test(title))||(!probe&&!text.startsWith(marker))||(probe&&!/^NZM-Sandbox\/ImportProbe-[a-f0-9]{32}\/[AB]$/.test(title))||title.startsWith('NZM-Sandbox/')!==probe)throw Error('Import limited to new managed ordinary route/probe pages');
  const key=title.replaceAll('_',' ').replace(/\s+/g,' ').toLowerCase();if(seen.has(key))throw Error('Duplicate imported title');seen.add(key);
  // Import XML IDs are source-local ephemeral numbers, not target IDs. One
  // generated current revision only; the real publishing account is attributed.
  const bytes=Buffer.byteLength(text),sha1=BigInt('0x'+crypto.createHash('sha1').update(text).digest('hex')).toString(36).padStart(31,'0');
  return '<page><title>'+x(title)+'</title><ns>'+(resources?8:0)+'</ns><id>'+(i+1)+'</id><revision><id>'+(i+1)+'</id><timestamp>'+timestamp+'</timestamp><contributor><username>'+x(author)+'</username></contributor><comment>'+x(summary)+'</comment><model>'+contentModel+'</model><format>'+modelFormat[contentModel]+'</format><text xml:space="preserve" bytes="'+bytes+'">'+x(text)+'</text><sha1>'+sha1+'</sha1></revision></page>';
 }).join('\n');
 const xml='<?xml version="1.0" encoding="UTF-8"?>\n<mediawiki xmlns="http://www.mediawiki.org/xml/export-0.10/" version="0.10" xml:lang="zh">\n<siteinfo><sitename>NZM Wiki generated release</sitename><dbname>nzm_wiki_build</dbname><base>https://nzm-wiki.com/</base><generator>NZM Wiki Build</generator><case>first-letter</case><namespaces><namespace key="0" case="first-letter" /><namespace key="8" case="first-letter">MediaWiki</namespace></namespaces></siteinfo>\n'+body+'\n</mediawiki>';
 if(Buffer.byteLength(xml)>MAX_BYTES)throw Error('XML import exceeds 1 MiB');return xml;
}
