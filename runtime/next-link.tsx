import React,{forwardRef} from 'react';
import {hrefFor} from './bridge';
const Link=forwardRef<HTMLAnchorElement,any>(function Link({href,children,prefetch,replace,scroll,shallow,locale,as,legacyBehavior,passHref,...props},ref) {
 return <a {...props} href={hrefFor(as||href)} ref={ref}>{children}</a>;
});
export default Link;
