import assert from 'node:assert/strict';
export const BWIKI_ORIGIN='https://wiki.biligame.com';
export function smokeArgs(argv,env=process.env){
 const flags=argv.filter(a=>a.startsWith('--')),positionals=argv.filter(a=>!a.startsWith('--'));
 assert(flags.every(x=>x==='--production')&&flags.length<=1&&positionals.length<=1,'Usage: node scripts/bwiki-live-smoke.mjs [--production] [plan-file]');
 const production=flags.includes('--production');
 const planFile=positionals[0]||(production?env.NZM_PRODUCTION_PLAN:env.NZM_SANDBOX_PLAN||'.cache/native-sandbox/release-plan.json');
 assert(planFile,'Production verification requires an explicit production plan path');
 return {production,planFile};
}
export function smokePageUrl(route,production){
 assert(route&&typeof route.title==='string'&&typeof route.path==='string','Missing route title/path');
 assert(route.title&&!/[\x00-\x1f%#<>\[\]{}|\\:]/u.test(route.title)&&route.title.split('/').every(s=>s&&s!=='.'&&s!=='..')&&!route.title.startsWith('NZM-Sandbox/'),'Unsafe route title');
 return BWIKI_ORIGIN+'/nzwl/'+(production?'':'NZM-Sandbox/')+route.title.split('/').map(encodeURIComponent).join('/');
}
export function targetDocument(url){
 try{const u=new URL(url);return u.origin===BWIKI_ORIGIN&&u.pathname.startsWith('/nzwl/');}catch{return false;}
}
export function smokeRoutes(plan,production){
 assert.equal(plan.sandbox,!production,production?'Production verification requires a production plan':'Verification requires an isolated sandbox plan');
 const manifest=plan.native?.manifest;
 assert(manifest&&Array.isArray(manifest.routes),'Missing native manifest');
 assert.equal(manifest.version,plan.version);
 const weapons=manifest.routes.find(r=>r.path==='/weapons');
 const detail=manifest.routes.find(r=>decodeURIComponent(r.path)==='/weapons/\u7cbe\u7edd\u517d\u795e');
 const home=manifest.routes.find(r=>r.path==='/');
 const perks=manifest.routes.find(r=>r.path==='/perks');
 assert(weapons&&detail&&home&&perks,'Plan must include weapons, matching detail, homepage and perks');
 for(const route of [weapons,detail,home,perks]){
  smokePageUrl(route,production);
  const title=(production?'':'NZM-Sandbox/')+route.title;
  assert(plan.operations?.some(o=>o.title===title&&['stage-routes','activate-homepage'].includes(o.phase)),'Route missing from plan operations: '+title);
 }
 return {manifest,weapons,detail,home,perks};
}
