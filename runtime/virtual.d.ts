declare module 'nzm:registry' {
 const registry: Record<string,()=>Promise<Record<string,unknown>>>;
 export default registry;
}
