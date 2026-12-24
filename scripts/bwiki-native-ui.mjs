import fs from 'node:fs/promises';
import path from 'node:path';
import {canonicalWikiText} from './bwiki-wikitext.mjs';
export const NATIVE_UI_MODELS=Object.freeze({
 'MediaWiki:Common.css':'css',
 'MediaWiki:Common.js':'javascript',
 'MediaWiki:Sitenotice':'wikitext',
 'MediaWiki:Gadgets-definition':'wikitext'
});
export const NATIVE_UI_TITLES=Object.freeze(Object.keys(NATIVE_UI_MODELS));
const ICONS=['weapons','perks','tower-defense','enemies','overlimit','records'];
const HOST='html:has(#mw-content-text .nzm-widget[data-nzm-root]) {';
const TOKEN_END='  font-size: 16px !important;';
const check=(x,m)=>{if(!x)throw new Error(m);};
const pngSignature=Buffer.from([137,80,78,71,13,10,26,10]);
export function renderNativeUiCss(template,globals,iconBytes){
 template=canonicalWikiText(template);globals=canonicalWikiText(globals);
 const matches=[...globals.matchAll(/^:root\s*\{([\s\S]*?)^\}/gm)];
 check(matches.length===1,'Source semantic :root token block changed; review host adapter');
 const tokens=matches[0][1],decls=tokens.replace(/\/\*[\s\S]*?\*\//g,'').trim();
 // Only exact source custom-property declarations are copied, never arbitrary
 // app CSS/HTML/scripts. Fail closed if source grammar/layout changes.
 check(!/[{}]/.test(decls)&&decls.split(';').filter(s=>s.trim()).every(s=>/^\s*--[a-zA-Z0-9_-]+\s*:[^;]+$/s.test(s))&&decls.includes('--surface-1:')&&decls.includes('--canvas:')&&decls.includes('--foreground:'),'Invalid source semantic token block');
 const start=template.indexOf(HOST),begin=start+HOST.length,end=template.indexOf(TOKEN_END,begin);
 check(start>=0&&end>begin&&template.slice(begin,end).includes('--surface-1:'),'Host compatibility template token boundary changed');
 let css=template.slice(0,begin)+'\n'+tokens+'\n'+template.slice(end);
 const glyphs=/\/icons\/home\/([a-z-]+)\."\] \{ --glyph: url\("data:image\/png;base64,([A-Za-z0-9+/=]+)"\)/g;
 const seen=new Set();
 css=css.replace(glyphs,(full,key,old)=>{
  const bytes=iconBytes[key];check(ICONS.includes(key)&&!seen.has(key)&&Buffer.isBuffer(bytes)&&bytes.length>8&&bytes.length<=256*1024&&bytes.subarray(0,8).equals(pngSignature),'Invalid public home glyph: '+key);
  seen.add(key);return full.replace(old,bytes.toString('base64'));
 });
 check(seen.size===ICONS.length,'Host public home glyph template changed');
 return canonicalWikiText(css);
}
export async function nativeUiPages({root,sourceDir=path.join(root,'.cache/source'),commit,bootstrapExact=false}){
 const template=await fs.readFile(path.join(root,'runtime/bwiki-native-compat.css'),'utf8');
 let css=canonicalWikiText(template);
 if(!bootstrapExact){
  const meta=JSON.parse(await fs.readFile(path.join(sourceDir,'.nzm-source.json'),'utf8'));
  check(/^[a-f0-9]{40}$/.test(commit||'')&&meta.sha===commit,'Host UI source snapshot must match exact release commit');
  const globals=await fs.readFile(path.join(sourceDir,'app/globals.css'),'utf8'),icons={};
  for(const key of ICONS)icons[key]=await fs.readFile(path.join(sourceDir,'public/icons/home',key+'.png'));
  css=renderNativeUiCss(template,globals,icons);
 }
 const js=canonicalWikiText(await fs.readFile(path.join(root,'runtime/bwiki-native-compat.js'),'utf8'));
 return [
  {title:'MediaWiki:Common.css',contentModel:'css',phase:'stage-native-ui',text:css},
  {title:'MediaWiki:Common.js',contentModel:'javascript',phase:'stage-native-ui',text:js},
  {title:'MediaWiki:Sitenotice',contentModel:'wikitext',phase:'stage-native-ui',text:'<!-- Legacy custom top navigation and fixed footer retired for NZM Wiki; native BWIKI navigation and legal footer remain. -->'},
  {title:'MediaWiki:Gadgets-definition',contentModel:'wikitext',phase:'stage-native-ui',text:'<!-- Archived legacy site-specific gadget definitions retired. Native MediaWiki/BWIKI features are unchanged. -->'}
 ];
}
