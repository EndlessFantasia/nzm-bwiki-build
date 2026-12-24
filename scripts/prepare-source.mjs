import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const sourceDir = path.join(root, '.cache', 'source');
export const defaultRevision = '42a1ab9cb6a5686612cee780e5373ae26bafb1b6';
export const defaultRepo = process.env.NZM_SOURCE_REPO ?? path.resolve(root,'..','nzm-wiki');
const included = ['app','components','config','constants','data','hooks','lib','public','scripts','types',
  'mdx-components.tsx','next.config.ts','package.json','pnpm-lock.yaml','pnpm-workspace.yaml',
  'postcss.config.mjs','tsconfig.json','tsconfig.build.json','desktop/package.json','NOTICE.md','LICENSE','LICENSE-CONTENT','AGENTS.md'];

function run(command, args, options = {}) {
  return execFileSync(command, args, { encoding: 'utf8', maxBuffer: 64*1024*1024, ...options });
}
function pnpm(args, cwd) {
  const exe = process.platform === 'win32' ? 'cmd.exe' : 'pnpm';
  const argv = process.platform === 'win32' ? ['/d','/c','pnpm',...args] : args;
  const result = spawnSync(exe, argv, { cwd, stdio: 'inherit', env: {...process.env, CI:'true'} });
  if (result.error || result.status !== 0) throw new Error(`pnpm install exited ${result.status}: ${result.error ?? ''}`);
}

export function prepareSource({repo = defaultRepo, revision = defaultRevision, install = true} = {}) {
  const sha = run('git',['-C',repo,'rev-parse',`${revision}^{commit}`]).trim();
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Invalid Git commit');
  fs.mkdirSync(path.dirname(sourceDir),{recursive:true});
  const metaPath = path.join(sourceDir,'.nzm-source.json');
  if (fs.existsSync(sourceDir)) {
    if (!fs.existsSync(metaPath)) throw new Error(`Existing unmanaged cache: ${sourceDir}`);
    const old = JSON.parse(fs.readFileSync(metaPath,'utf8'));
    if (old.sha !== sha) {
      const saveTo = path.join(root,'.cache',`source-${old.sha.slice(0,12)}-${Date.now()}`);
      fs.renameSync(sourceDir,saveTo);
      console.log(`Previous source preserved at ${saveTo}`);
    }
  }
  if (!fs.existsSync(metaPath)) {
    const files = run('git',['-C',repo,'ls-tree','-r','--name-only','-z',sha,'--',...included]).split('\0').filter(Boolean);
    if (files.some(f=>/(^|\/)(?:refs|\.env(?:\..*)?|cookies?)(?:\/|$)/i.test(f))) throw new Error('Unexpected private input in source allowlist');
    const tarFile = path.join(root,'.cache',`nzm-${sha.slice(0,12)}.zip`);
    fs.mkdirSync(sourceDir,{recursive:false});
    run('git',['-C',repo,'archive','--format=zip',`--output=${tarFile}`,sha,'--',...included]);
    if(process.platform==='win32') {
      const sq = value => `'${value.replaceAll("'", "''")}'`;
      run('powershell.exe',['-NoProfile','-NonInteractive','-Command',`Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory(${sq(tarFile)},${sq(sourceDir)},[Text.Encoding]::UTF8)`]);
    } else run('unzip',['-q',tarFile,'-d',sourceDir]);
    for (const f of files) if(!fs.existsSync(path.join(sourceDir,f))) throw new Error(`Archive extraction missed tracked path: ${f}`);
    fs.unlinkSync(tarFile);
    fs.writeFileSync(metaPath,JSON.stringify({sha,trackedFileCount:files.length},null,2));
    console.log(`Clean source snapshot ${sha}, ${files.length} files (no working tree, refs or environment files).`);
  } else console.log(`Reusing clean source snapshot ${sha}.`);
  if (install && !fs.existsSync(path.join(sourceDir,'node_modules','tsx'))) {
    // Fresh hosted CI runners have no prewarmed pnpm store. Local builds stay offline by default.
    const offline=process.env.NZM_PNPM_OFFLINE!=='0';
    pnpm(['install','--frozen-lockfile',...(offline?['--offline']:[]),'--ignore-scripts'],sourceDir);
  }
  return {sha,sourceDir};
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2); const flag=(name)=>{const i=args.indexOf(name);return i>=0?args[i+1]:undefined};
  prepareSource({repo:flag('--repository'),revision:flag('--revision'),install:!args.includes('--no-install')});
}


