// MediaWiki canonical storage observed on target BWIKI: CRLF / CR become LF
// and terminal SP/TAB/LF are removed. Canonicalize proposed content before
// hashing, planning or submitting; never normalize returned live baselines.
export function canonicalWikiText(text) {
  if(typeof text!=='string')throw new TypeError('Expected Wiki text');
  return text.replace(/\r\n?/g,'\n').replace(/[\t \n]+$/g,'');
}
// JSON content model preSaveTransform is FormatJson::encode(value,true,UTF8_OK):
// PHP JSON_PRETTY_PRINT (4 spaces), UNESCAPED_UNICODE, UNESCAPED_SLASHES,
// HEX_TAG, HEX_AMP, with line terminators escaped. Use strings/integer-only
// control objects here; arbitrary payload numbers stay serialized as strings.
export function canonicalWikiJson(value) {
  return canonicalWikiText(JSON.stringify(value,null,4).replace(/[<>&\u2028\u2029]/gu,
    ch=>'\\u'+ch.charCodeAt(0).toString(16).toUpperCase().padStart(4,'0')));
}
