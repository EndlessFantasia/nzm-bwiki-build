import React,{lazy,Suspense} from 'react';
export default function dynamic(loader:()=>Promise<any>,opts?:{loading?:React.ComponentType<any>;ssr?:boolean}) {
 const Component=lazy(async ()=>{const v=await loader();return {default:v.default||v};});
 const Loading=opts?.loading;
 return function Dynamic(props:any){return <Suspense fallback={Loading?<Loading/>:null}><Component {...props}/></Suspense>};
}
