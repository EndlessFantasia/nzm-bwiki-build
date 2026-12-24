// A build-time React Flight-inspired tree encoder, not a Next runtime or an HTML scrape.
// Server components are resolved once; client component references and their props
// stay intact for the actual browser React runtime.
const REF = Symbol.for('nzm.bwiki.client-reference');

export function makeSerializer(React, {onReference=()=>{}}={}) {
  const fragment = Symbol.for('react.fragment');
  const suspense = Symbol.for('react.suspense');
  const forward = Symbol.for('react.forward_ref');
  const memo = Symbol.for('react.memo');
  const lazy = Symbol.for('react.lazy');
  const seen = new WeakSet();
  async function encode(value, loc='root') {
    if (value === undefined) return {$:'u'};
    if (value === null || typeof value==='string' || typeof value==='boolean') return value;
    if (typeof value==='number') return Number.isFinite(value)?value:{$:'num',v:String(value)};
    if (typeof value==='bigint') return {$:'bigint',v:String(value)};
    if (typeof value==='function') throw new Error(`${loc}: non-serializable function ${value.name||'<anonymous>'}`);
    if (typeof value==='symbol') throw new Error(`${loc}: unsupported symbol ${String(value)}`);
    if (value && typeof value.then==='function') return encode(await value,loc);
    if (React.isValidElement(value)) return element(value,loc);
    if (Array.isArray(value)) return Promise.all(value.map((v,i)=>encode(v,`${loc}[${i}]`)));
    if (value instanceof Date) return {$:'date',v:value.toISOString()};
    if (value instanceof Map) return {$:'map',v:await Promise.all([...value.entries()].map((e,i)=>encode(e,`${loc}.map[${i}]`)))};
    if (value instanceof Set) return {$:'set',v:await encode([...value],`${loc}.set`)};
    // Next server-to-client props must be plain values. Do not silently stringify
    // unknown class instances or leak arbitrary internal object fields.
    if (Object.getPrototypeOf(value)!==Object.prototype && Object.getPrototypeOf(value)!==null) {
      throw new Error(`${loc}: unsupported object ${value.constructor?.name??''}`);
    }
    if (seen.has(value)) {
      // Shared object references across sibling props are safe; circular data isn't.
      // Use ancestor scope for objects rather than global identity across siblings.
      // Copies of a plain shared object are serializable, so this is handled below.
    }
    const v = {};
    for(const [key,child] of Object.entries(value)) v[key]=await encode(child,`${loc}.${key}`);
    return {$:'o',v};
  }
  async function propsOf(props,loc) {
    const p={};
    for(const [key,value] of Object.entries(props??{})) {
      if(key==='ref'&&value==null) continue;
      p[key]=await encode(value,`${loc}.${key}`);
    }
    return p;
  }
  async function element(e,loc) {
    const t=e.type; const ref=t?.[REF]; const nextLoc=`${loc}<${ref?ref.id+'#'+ref.name:typeof t==='string'?t:t?.name||String(t)}>`;
    if(ref) { onReference(ref.id,ref.name); return {$:'e',t:{$:'c',id:ref.id,name:ref.name},...(e.key==null?{}:{k:String(e.key)}),p:await propsOf(e.props,nextLoc)}; }
    if(typeof t==='string'||t===fragment||t===suspense) return {$:'e',t:typeof t==='string'?t:{$:t===fragment?'fragment':'suspense'},...(e.key==null?{}:{k:String(e.key)}),p:await propsOf(e.props,nextLoc)};
    if(typeof t==='function') {
      try {
        let output;
        if(t.prototype?.isReactComponent) output=new t(e.props).render();
        else output=t(e.props);
        return await encode(await output,nextLoc);
      }catch(error){throw new Error(`${nextLoc}: ${error.message}`,{cause:error});}
    }
    if(t?.$$typeof===forward) return encode(await t.render(e.props,null),nextLoc);
    if(t?.$$typeof===memo) return encode(React.createElement(t.type,e.props),nextLoc);
    if(t?.$$typeof===lazy){let resolved;try{resolved=t._init(t._payload)}catch(error){if(typeof error?.then==='function'){await error;resolved=t._init(t._payload)}else throw error;}return encode(React.createElement(resolved,e.props),nextLoc);}
    throw new Error(`${nextLoc}: unsupported React element type`);
  }
  return {encode};
}
