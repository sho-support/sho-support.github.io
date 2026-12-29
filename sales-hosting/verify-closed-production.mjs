import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const release=JSON.parse(readFileSync('sales-hosting/closed-production-20261224.json'));
const spec=JSON.parse(readFileSync('sales-hosting/'+release.candidate));
const configure=(s,settings)=>s.replace(/Deno\.env\.get\('([A-Z_]+)'\)/g,(expr,name)=>Object.hasOwn(settings,name)?'('+JSON.stringify(settings[name])+' as string)':expr);
for(const f of spec.functions){
 for(const item of f.files){
 const raw=readFileSync(item.path,'utf8');
 assert.equal(createHash('sha256').update(raw).digest('hex'),item.sha256);
 const code=configure(raw,release.settings);
 if(item.path===f.entrypoint&&f.slug==='website-order-api')assert(code.includes('const intake=("false" as string)'));
 }
}
const base='https://tyhymvgjkoebetyypspj.supabase.co/functions/v1/website-';
async function probe(name,method,status,body={},origin){
 const res=await fetch(base+name,{method,redirect:'error',headers:{'content-type':'application/json',...(origin?{origin}:{})},body:method==='GET'?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 console.log(name,origin||'direct',res.status);
 assert.equal(res.status,status);
 if(status===409)assert.equal((await res.json()).code,'sales_release_pending');
}
await probe('api','POST',401);
await probe('worker','POST',401);
await probe('preview','GET',403);
await probe('customer-access','POST',401,{action:'admin_list_orders'});
await probe('sales-setup','POST',401,{action:'admin_get_sales_settings'});
await probe('line-webhook','POST',401,{events:[]});
await probe('order-api','POST',400);
for(const origin of ['https://sho-web-support-preview.zodiac-suu.workers.dev','https://sho-support.github.io','https://sho-web-support.netlify.app',null]){
 await probe('order-api','POST',409,{plan:'one',hosting_offer_version:'hosting-20261113',hosting_offer_acknowledged:true},origin);
}

const previewOrigin='https://sho-web-support-preview.zodiac-suu.workers.dev';
await probe('card-test','POST',401,{action:'ready'},previewOrigin);
await probe('card-test','POST',401,{action:'create'},previewOrigin);
await probe('card-test','POST',401,{action:'check'},previewOrigin);
// verify_jwt rejects missing credentials before the function can check Origin.
await probe('card-test','POST',401,{action:'ready'},'https://sho-support.github.io');
