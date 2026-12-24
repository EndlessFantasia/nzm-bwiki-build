import crypto from 'node:crypto';
import {BwikiApiClient} from './bwiki-api.mjs';
const expectedUser='3494356482787443';
async function main(){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.CI!=='true'||process.env.GITHUB_REF!=='refs/heads/main'||process.env.BWIKI_PROTECTED_DEPLOY!=='1'||!process.env.BWIKI_SESSDATA)throw Error('Protected main deployment only');
 const api=new BwikiApiClient({cookie:'SESSDATA='+process.env.BWIKI_SESSDATA,expectedUser,allowWrite:true,minIntervalMs:1800});
 const identity=await api.authenticate();if(identity.name!==expectedUser)throw Error('Wrong account');
 const nonce=crypto.randomBytes(16).toString('hex');
 const pages=['A','B'].map(letter=>({title:'NZM-Sandbox/ImportProbe-'+nonce+'/'+letter,contentModel:'wikitext',text:'NZM Wiki XML import compatibility probe '+nonce+' '+letter+' (generated current test revision only).'}));
 console.log('Attempting independently named XML probe; no production pages.');
 const result=await api.importPages({pages,summary:'NZM Wiki XML import compatibility probe',probe:true});
 console.log('XML probe verified: '+JSON.stringify(result));
}
main().catch(error=>{console.error(error instanceof Error?error.message:'BWIKI import probe failed');process.exitCode=1;});
