import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import crypto from 'node:crypto';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

// Materialize the release's public assets from its clean committed snapshot.
// Hard links only refer to our own cache, never to the original checkout.
export function stagePublic(sourceDir,outDir){
  const base=path.join(sourceDir,'public'),target=path.join(outDir,'public');
  if(!path.resolve(outDir).startsWith(root+path.sep))throw Error('Unsafe release output');
  let count=0,bytes=0;
  function walk(folder,dest){fs.mkdirSync(dest,{recursive:true});for(const item of fs.readdirSync(folder,{withFileTypes:true})){
    const from=path.join(folder,item.name),to=path.join(dest,item.name);
    if(item.isDirectory()){walk(from,to);continue;}
    if(!item.isFile())throw Error(`Unexpected public asset kind: ${from}`);
    if(!fs.existsSync(to)){try{fs.linkSync(from,to)}catch{fs.copyFileSync(from,to)}}
    else if(fs.statSync(from).size!==fs.statSync(to).size)throw Error(`Existing staged public asset differs: ${to}`);
    count++;bytes+=fs.statSync(from).size;
  }}
  walk(base,target);
  const searchFile=path.join(target,'search-index.json');
  if(fs.existsSync(searchFile)){
    const raw=JSON.parse(fs.readFileSync(searchFile,'utf8'));
    if(Array.isArray(raw)){
      const filtered=raw.filter(item=>item?.path!=='/records'&&item?.url!=='/records');
      if(filtered.length!==raw.length){
        fs.unlinkSync(searchFile);
        fs.writeFileSync(searchFile,JSON.stringify(filtered));
      }
    }
  }
  const derived={};for(const name of ['search-index.json','weapon-stats.json']){
    const file=path.join(target,name);if(!fs.existsSync(file))throw Error(`Missing derived public data ${name}`);
    derived[name]=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  }
  console.log(`Release-local public: ${count} files (${Math.round(bytes/1048576)} MiB, hard-linked from clean cache where supported).`);
  return {count,bytes,derived};
}
if(path.resolve(process.argv[1]||'')===fileURLToPath(import.meta.url))stagePublic(path.join(root,'.cache/source'),path.resolve(root,process.argv[2]||'dist'));
