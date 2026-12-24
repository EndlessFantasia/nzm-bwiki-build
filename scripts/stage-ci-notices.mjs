import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const [sourceSha,builderSha]=process.argv.slice(2);
for(const sha of [sourceSha,builderSha])assert(/^[0-9a-f]{40}$/.test(sha??''),'Expected source and builder full immutable commit SHA');
const dist=path.resolve(root,process.env.NZM_DIST_DIR||'dist');
assert(dist.startsWith(root+path.sep),'Output must remain in builder');
const release=JSON.parse(fs.readFileSync(path.join(dist,'release.json'),'utf8'));
assert.equal(release.commit,sourceSha);
const snapshot=path.join(root,'.cache/source');
const metadata=JSON.parse(fs.readFileSync(path.join(snapshot,'.nzm-source.json'),'utf8'));
assert.equal(metadata.sha,sourceSha);
const licenses=path.join(dist,'licenses');
for(const [dir,base] of [['source',snapshot],['builder',root]]) {
  fs.mkdirSync(path.join(licenses,dir),{recursive:true});
  for(const name of ['LICENSE','LICENSE-CONTENT','NOTICE.md']) {
    fs.copyFileSync(path.join(base,name),path.join(licenses,dir,name));
  }
}
// Include notices for the primary third-party components distributed in the
// browser bundle, without placing node_modules or dependency source in artifact.
const req=createRequire(path.join(snapshot,'package.json'));
for(const name of ['react','react-dom','katex','recharts','lucide-react']) {
  let dir=path.dirname(req.resolve(name));
  while(!fs.existsSync(path.join(dir,'package.json'))&&path.dirname(dir)!==dir)dir=path.dirname(dir);
  const candidates=fs.readdirSync(dir).filter(f=>/^(LICENSE|LICENCE|COPYING|NOTICE)(?:\.|$)/i.test(f));
  for(const file of candidates){
    if(!fs.statSync(path.join(dir,file)).isFile())continue;
    const dest=path.join(licenses,'third-party',name);
    fs.mkdirSync(dest,{recursive:true});
    fs.copyFileSync(path.join(dir,file),path.join(dest,file));
  }
}
const provenance={
  source:{repository:'https://github.com/EndlessFantasia/nzm-wiki',commit:sourceSha,url:'https://github.com/EndlessFantasia/nzm-wiki/tree/'+sourceSha},
  builder:{repository:'https://github.com/EndlessFantasia/nzm-bwiki-build',commit:builderSha,url:'https://github.com/EndlessFantasia/nzm-bwiki-build/tree/'+builderSha},
  notices:['licenses/source/NOTICE.md','licenses/builder/NOTICE.md','assets/fonts/geist/OFL.txt'],
  publication:'dry-run-only; no BWIKI writes'
};
fs.writeFileSync(path.join(dist,'provenance.json'),JSON.stringify(provenance,null,2)+'\n');
console.log('Source/builder licensing, source links and selected dependency notices staged.');
