import {useMemo,useSyncExternalStore} from 'react';
import {canonicalPath,navigate,searchString,subscribeNavigation} from './bridge';
export function usePathname(){return useSyncExternalStore(subscribeNavigation,canonicalPath,()=>'/');}
export function useSearchParams(){const q=useSyncExternalStore(subscribeNavigation,searchString,()=>'');return useMemo(()=>new URLSearchParams(q),[q]);}
export function useParams(){return {};}
const router={
 push:(v:string,opts?:{scroll?:boolean})=>navigate(v,false,opts?.scroll!==false),
 replace:(v:string,opts?:{scroll?:boolean})=>navigate(v,true,opts?.scroll!==false),
 back:()=>history.back(),forward:()=>history.forward(),refresh:()=>location.reload(),prefetch:()=>Promise.resolve()
};
export function useRouter(){return router;}
export function notFound():never {throw Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;404'),{digest:'NEXT_HTTP_ERROR_FALLBACK;404'});}
export function redirect(to:string):never {navigate(to,true);throw new Error('NEXT_REDIRECT');}
export const permanentRedirect=redirect;
