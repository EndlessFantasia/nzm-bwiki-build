// Former local preview ports intentionally forward to the current verified release.
// Never proxy or contact an external host. This prevents stale preview links.
import http from 'node:http';
for(const port of [4328,4329,4330,4331]){
 const server=http.createServer((req,res)=>{
   const pathname=req.url?.startsWith('/')&&!req.url.startsWith('//')?req.url:'/site';
   res.writeHead(302,{Location:'http://127.0.0.1:4327'+pathname,'Cache-Control':'no-store'});res.end();
 });
 server.on('error',error=>console.warn(`Preview redirect ${port}: ${error.message}`));
 server.listen(port,'127.0.0.1',()=>console.log(`Preview redirect ${port} → 4327`));
}
