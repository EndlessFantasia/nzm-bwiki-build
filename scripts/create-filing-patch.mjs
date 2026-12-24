import fs from 'node:fs';
import path from 'node:path';
import {spawnSync,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=path.join(root,'.cache/source');
const component='components/IcpFilingNotice.tsx';
const helper='lib/icp-filing.ts';
const old=path.join(source,component),replacement=path.join(root,'patches/source/IcpFilingNotice.tsx');
const diff=spawnSync('git',['diff','--no-index','--no-color','--',old,replacement],{encoding:'utf8'});
if(diff.status!==1)throw Error('Expected distinct clean source and replacement component: '+diff.stderr);
const body=diff.stdout.replace(/\r\n/g,'\n');const idx=body.indexOf('\n@@');
if(idx<0)throw Error('No contextual diff hunk');
const helperLines=fs.readFileSync(path.join(root,'runtime/filing-mode.ts'),'utf8').replace(/\r\n/g,'\n').trimEnd().split('\n');
const patch=`diff --git a/${component} b/${component}\n--- a/${component}\n+++ b/${component}${body.slice(idx).trimEnd()}\n`+
 `diff --git a/${helper} b/${helper}\nnew file mode 100644\n--- /dev/null\n+++ b/${helper}\n@@ -0,0 +1,${helperLines.length} @@\n`+helperLines.map(l=>'+'+l).join('\n')+'\n';
const file=path.join(root,'patches/source-icp-mode.patch');fs.writeFileSync(file,patch);
execFileSync('git',['apply','--check',file],{cwd:source,stdio:'inherit'});
console.log('Source-only ICP patch generated and checked against the clean Git snapshot; not applied.');
