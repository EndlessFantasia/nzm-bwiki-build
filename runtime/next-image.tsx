import React,{forwardRef} from 'react';
import {resolvePublicAsset} from './asset-path';
import {correctedWeaponImageHeight} from './weapon-image-size';
export type ImageProps=React.ImgHTMLAttributes<HTMLImageElement>&{src:string|{src:string;width?:number;height?:number};fill?:boolean;priority?:boolean;unoptimized?:boolean;placeholder?:string;blurDataURL?:string;quality?:number;loader?:unknown};
const Image=forwardRef<HTMLImageElement,ImageProps>(function Image({src,width,height,fill,priority,unoptimized,placeholder,blurDataURL,quality,loader,style,loading,...props},ref) {
 const source=typeof src==='string'?src:src?.src;
 const w=width||(typeof src==='object'?src.width:undefined),h=height||(typeof src==='object'?src.height:undefined);
 return <img {...props} ref={ref} src={resolvePublicAsset(source)} width={fill?undefined:w} height={fill?undefined:correctedWeaponImageHeight(source,w,h,props.className,fill)} loading={priority?'eager':loading||'lazy'} style={fill?{position:'absolute',inset:0,width:'100%',height:'100%',...style}:style}/>;
});
export default Image;


