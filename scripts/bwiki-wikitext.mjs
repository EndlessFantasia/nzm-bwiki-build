// MediaWiki canonical storage observed on target BWIKI: CRLF / CR become LF
// and terminal SP/TAB/LF are removed. Canonicalize proposed content before
// hashing, planning or submitting; never normalize returned live baselines.
export function canonicalWikiText(text) {
  if(typeof text!=='string')throw new TypeError('Expected Wiki text');
  return text.replace(/\r\n?/g,'\n').replace(/[\t \n]+$/g,'');
}
