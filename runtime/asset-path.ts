import {config} from './bridge';
import {readReleaseJson} from './native-json';
export function resolvePublicAsset(path:string) {
 if(!path || /^[a-z][a-z0-9+.-]*:/i.test(path)||path.startsWith('//')||!path.startsWith('/'))return path;
 const c=config();
 if(c.assetBase&&path.startsWith(c.assetBase.replace(/\/$/,'')+'/'))return path;
 return c.assetMap?.[path]||c.manifest?.assetMap?.[path]||(c.assetBase||'').replace(/\/$/,'')+path;
}
export function getAssetPath(path:string) {
 if(/^[a-z][a-z0-9+.-]*:/i.test(path)||path.startsWith('//'))return path;
 const p=path.startsWith('/')?path:'/'+path;
 const x=p.endsWith('.png')?'/webp'+p.replace(/\.png$/,'.webp'):p;
 return resolvePublicAsset(x);
}
export function fetchPublicJson(path:string, options?:{signal?:AbortSignal}) {
 return readReleaseJson(getAssetPath(path),config().assetParts?.[path],options?.signal);
}

