import fs from 'node:fs';
import path from 'node:path';

/** Parse only RIFF WEBP dimensions; never decode image pixels. */
export function parseWebpDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 20 ||
      buffer.toString('ascii',0,4)!=='RIFF' || buffer.toString('ascii',8,12)!=='WEBP') return null;
  const end=buffer.readUInt32LE(4)+8;
  if(end<20||end>buffer.length)return null;
  for(let i=12;i+8<=end;){
    const kind=buffer.toString('ascii',i,i+4), size=buffer.readUInt32LE(i+4), start=i+8, finish=start+size;
    if(finish>end)return null;
    let w=0,h=0;
    if(kind==='VP8X'){
      if(size<10)return null;
      w=buffer.readUIntLE(start+4,3)+1; h=buffer.readUIntLE(start+7,3)+1;
    }else if(kind==='VP8L'){
      if(size<5||buffer[start]!==0x2f)return null;
      const bits=buffer.readUInt32LE(start+1);
      if((bits>>>29)!==0)return null;
      w=(bits&0x3fff)+1; h=((bits>>>14)&0x3fff)+1;
    }else if(kind==='VP8 '){
      if(size<10||(buffer[start]&1)!==0||buffer[start+3]!==0x9d||buffer[start+4]!==0x01||buffer[start+5]!==0x2a)return null;
      w=buffer.readUInt16LE(start+6)&0x3fff; h=buffer.readUInt16LE(start+8)&0x3fff;
    }
    if(w>0&&h>0)return [w,h];
    if(kind==='VP8X'||kind==='VP8L'||kind==='VP8 ')return null;
    i=finish+(size&1);
  }
  return null;
}

export function loadWeaponImageDimensions(publicDir, warn=console.warn) {
  const dir=path.join(publicDir,'webp','icons','weapons','normal');
  const dimensions=Object.create(null);
  if(!fs.existsSync(dir)){warn('[weapon-images] normal icon directory missing; retaining original image dimensions');return dimensions;}
  for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
    if(!entry.isFile()||!entry.name.toLowerCase().endsWith('.webp'))continue;
    try{
      const size=parseWebpDimensions(fs.readFileSync(path.join(dir,entry.name)));
      if(size)dimensions['/webp/icons/weapons/normal/'+entry.name]=size;
      else warn('[weapon-images] skipping malformed or unsupported image: '+entry.name);
    }catch(error){warn('[weapon-images] unable to read '+entry.name+': '+error.message);}
  }
  return dimensions;
}
