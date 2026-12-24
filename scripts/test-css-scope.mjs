import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const req=createRequire(path.join(root,'.cache/source/package.json'));
const postcss=createRequire(req.resolve('@tailwindcss/postcss'))('postcss');
const out=path.resolve(root,process.argv[2]||'dist');
const ast=postcss.parse(fs.readFileSync(path.join(out,'assets/site.css'),'utf8'));
let reset=-1,spacing=-1,divide=-1,responsive=-1,seq=0;
ast.walkRules(rule=>{
  ++seq;
  if(rule.selector.includes('.nzm-widget *')&&rule.nodes?.some(n=>n.prop==='margin'&&n.value==='0'))reset=seq;
  if(rule.selector.includes('.nzm-widget :where(.space-y-3 > :not(:last-child))'))spacing=seq;
  if(rule.selector.includes('.nzm-widget :where(.divide-y > :not(:last-child))'))divide=seq;
  if(rule.selector.includes('.nzm-widget :where(.xl\\:space-y-1 > :not(:last-child))'))responsive=seq;
  if(rule.selector.includes('space-y-')||rule.selector.includes('space-x-')||rule.selector.includes('divide-y')){
    assert(!rule.selector.includes(':where(&'),`Unlowered nested spacing rule: ${rule.selector}`);
  }
});
assert(reset>=0,'Missing scoped universal reset');
assert(spacing>reset,'Spacing scope lost or ordered before reset');
assert(divide>reset,'Divide scope lost or ordered before reset');
assert(responsive>reset,'Responsive spacing scope lost or ordered before reset');
console.log('Scoped space-y, responsive space-y, and divide selectors preserve their scope outside :where and follow the reset.');
