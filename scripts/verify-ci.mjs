import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dist=path.join(root,'dist');
const sha=process.argv[2];
assert(/^[0-9a-f]{40}$/.test(sha??''),'Expected full immutable source SHA');
const release=JSON.parse(fs.readFileSync(path.join(dist,'release.json'),'utf8'));
const report=JSON.parse(fs.readFileSync(path.join(dist,'build-report.json'),'utf8'));
const plan=JSON.parse(fs.readFileSync(path.join(dist,'publish-plan.json'),'utf8'));
assert.equal(release.commit,sha);
assert.equal(report.source,sha);
assert.equal(release.complete,true);
assert.equal(release.sourceOnly,true);
assert.equal(report.expected,report.rendered);
assert.equal(report.errors.length,0);
assert.equal(release.routes.length,report.rendered);
assert.equal(plan.mode,'dry-run');
assert.equal(plan.status,'blocked-until-production-adapter-validation');
assert.equal(plan.version,release.version);
assert.equal(plan.routes,release.routes.length);
for (const name of ['assets/runtime.js','assets/site.css','bwiki-workspace','public/search-index.json','assets/fonts/geist/OFL.txt']) assert(fs.existsSync(path.join(dist,name)),name+' missing');
if(process.argv.includes('--require-notices')) {
  const provenance=JSON.parse(fs.readFileSync(path.join(dist,'provenance.json'),'utf8'));
  assert.equal(provenance.source.commit,sha);
  assert(/^[0-9a-f]{40}$/.test(provenance.builder.commit));
  for(const dir of ['source','builder'])for(const name of ['LICENSE','LICENSE-CONTENT','NOTICE.md'])assert(fs.existsSync(path.join(dist,'licenses',dir,name)),'Missing license: '+dir+'/'+name);
}
function inspect(dir){
 for(const e of fs.readdirSync(dir,{withFileTypes:true})){
  assert(!/^(?:\.git|refs|\.env(?:\..*)?|cookies?)$/i.test(e.name),'Unexpected private/reserved name in artifact: '+e.name);
  assert(!e.isSymbolicLink(),'Symlink in artifact: '+e.name);
  if(e.isDirectory())inspect(path.join(dir,e.name));
 }
}
inspect(dist);
console.log('Verified immutable source, complete release, CSS, runtime, public assets, and dry-run plan: '+release.routes.length+' routes.');

