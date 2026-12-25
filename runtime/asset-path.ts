import {config} from './bridge';
import {readReleaseJson} from './native-json';
const DEFAULT_CORS_MIRROR='https://endlessfantasia.github.io/nzm-wiki';
export function resolvePublicAsset(path:string) {
 if(!path || /^[a-z][a-z0-9+.-]*:/i.test(path)||path.startsWith('//')||!path.startsWith('/'))return path;
 const c=config();
 if(c.assetBase&&path.startsWith(c.assetBase.replace(/\/$/,'')+'/'))return path;
 return c.assetMap?.[path]||c.manifest?.assetMap?.[path]||(c.assetBase||'').replace(/\/$/,'')+path;
}
export function resolveCorsAsset(path:string) {
 if(!path)return path;
 const c=config();
 const mirror=(c.assetMirrorBase||DEFAULT_CORS_MIRROR).replace(/\/$/,'');
 if(c.preview===false) {
  const main=(c.assetBase||'https://nzm-wiki.com').replace(/\/$/,'');
  if(path.startsWith(main+'/'))return mirror+path.slice(main.length);
  if(path.startsWith('/')&&!path.startsWith('//'))return mirror+path;
 }
 return resolvePublicAsset(path);
}
export function getAssetPath(path:string) {
 if(/^[a-z][a-z0-9+.-]*:/i.test(path)||path.startsWith('//'))return path;
 const p=path.startsWith('/')?path:'/'+path;
 const x=p.endsWith('.png')?'/webp'+p.replace(/\.png$/,'.webp'):p;
 return resolvePublicAsset(x);
}
export function getCorsAssetPath(path:string) {
 if(/^[a-z][a-z0-9+.-]*:/i.test(path)||path.startsWith('//'))return resolveCorsAsset(path);
 const p=path.startsWith('/')?path:'/'+path;
 const x=p.endsWith('.png')?'/webp'+p.replace(/\.png$/,'.webp'):p;
 return resolveCorsAsset(x);
}
export function fetchPublicJson(path:string, options?:{signal?:AbortSignal}) {
 return readReleaseJson(getAssetPath(path),config().assetParts?.[path],options?.signal);
}
