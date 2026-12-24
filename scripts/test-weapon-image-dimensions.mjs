import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {parseWebpDimensions,loadWeaponImageDimensions} from './weapon-image-dimensions.mjs';
import {correctedWeaponImageHeight} from '../runtime/weapon-image-size.ts';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
function riff(kind,payload) {
  const data=Buffer.alloc(20+payload.length+(payload.length&1));
  data.write('RIFF',0);data.writeUInt32LE(data.length-8,4);data.write('WEBP',8);
  data.write(kind,12);data.writeUInt32LE(payload.length,16);payload.copy(data,20);return data;
}
const x=Buffer.alloc(10);x.writeUIntLE(639,4,3);x.writeUIntLE(239,7,3);
assert.deepEqual(parseWebpDimensions(riff('VP8X',x)),[640,240]);
const l=Buffer.alloc(5);l[0]=0x2f;l.writeUInt32LE((239<<14)|639,1);
assert.deepEqual(parseWebpDimensions(riff('VP8L',l)),[640,240]);
const v=Buffer.alloc(10);v[3]=0x9d;v[4]=1;v[5]=0x2a;v.writeUInt16LE(640,6);v.writeUInt16LE(240,8);
assert.deepEqual(parseWebpDimensions(riff('VP8 ',v)),[640,240]);
assert.equal(parseWebpDimensions(Buffer.from('invalid')),null);
assert.equal(parseWebpDimensions(riff('VP8X',x).subarray(0,22)),null);
assert.equal(parseWebpDimensions(riff('VP8L',Buffer.alloc(5))),null);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'nzm-image-test-'));
try{
 const dir=path.join(tmp,'webp','icons','weapons','normal');fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'known.webp'),riff('VP8X',x));fs.writeFileSync(path.join(dir,'bad.webp'),'invalid');
 const warnings=[];const map=loadWeaponImageDimensions(tmp,s=>warnings.push(s));assert.deepEqual(Object.keys(map),['/webp/icons/weapons/normal/known.webp']);assert.equal(warnings.length,1);
 const src='/webp/icons/weapons/normal/known.webp';
 assert.equal(correctedWeaponImageHeight(src,320,160,'h-auto w-full',false,map),120);
 assert.equal(correctedWeaponImageHeight(src,'320','160','h-full w-auto',false,map),120);
 assert.equal(correctedWeaponImageHeight(src,320,160,'w-auto',false,map),160);
 assert.equal(correctedWeaponImageHeight(src,320,160,'h-auto w-full',true,map),160);
 assert.equal(correctedWeaponImageHeight('https://example.test'+src,320,160,'h-auto',false,map),160);
 assert.equal(correctedWeaponImageHeight('/webp/icons/weapons/normal/unknown.webp',320,160,'h-auto',false,map),160);
 assert.equal(correctedWeaponImageHeight(src,320,160,'h-20 w-20',false,map),160);
 assert.equal(correctedWeaponImageHeight(src,320,undefined,'h-auto',false,map),undefined);
 assert.equal(correctedWeaponImageHeight(src,320,160,'h-auto',false,{[src]:[500,200]}),128);
}finally{
 const resolved=path.resolve(tmp),tempRoot=path.resolve(os.tmpdir());
 assert(resolved.startsWith(tempRoot+path.sep)&&path.basename(resolved).startsWith('nzm-image-test-'));
 fs.rmSync(resolved,{recursive:true,force:true});
}
const publicDir=process.argv[2]||path.join(root,'.cache','source','public');
if(fs.existsSync(publicDir)){
 const warnings=[];const real=loadWeaponImageDimensions(publicDir,s=>warnings.push(s));
 const entries=Object.entries(real);assert.ok(entries.length>0);
 for(const [src,size] of entries)assert.equal(correctedWeaponImageHeight(src,320,160,'h-auto',false,real),Math.round(320*size[1]/size[0]));
 console.log('real weapon image dimensions:',entries.length,'warnings:',warnings.length,'8:3:',entries.filter(([,s])=>s[0]*3===s[1]*8).length);
}
console.log('weapon image metadata and isolated correction tests passed');
