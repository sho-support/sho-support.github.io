import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import * as core from './core.mjs';
import assert from 'node:assert/strict';
const origin='https://sho-web-support-preview.zodiac-suu.workers.dev';
const entry=stripTypeScriptTypes(readFileSync(new URL('./index.ts',import.meta.url),'utf8').replace(/^import .*$/gm,''));
let handler,key='rk_test_mock',admin=true,accepted=true,calls=0,checkout;
const quote='b'.repeat(64);
const order={plan:'one',order_code:'1234',status:'pending_payment',selections:{final_quote_amount:22000,commercial_quote:{state:'accepted',accepted_at:'2026-12-20',fingerprint:quote,snapshot:{schema:1,order_code:'1234',plan:'one',production_amount_jpy:15000,hosting_initial_fee_jpy:0,update_initial_fee_jpy:7000,initial_total_jpy:22000,payment_deadline:'2099-12-31'}}}};
let slot;
const client={auth:{getUser:async()=>({data:{user:{id:'user'}}})},from(table){
 if(table==='website_card_link_slots')return {
  upsert(row){slot??={...row,id:'mock',created_at:new Date().toISOString()};return {}},
  select(){return this},eq(){return this},maybeSingle(){return {data:slot}},update(row){Object.assign(slot,row);return this},single(){return {}}
 };
 return {select(){return this},eq(){return this},maybeSingle(){return {data:admin?{}:null}},single(){return {data:accepted?order:null}}}
}};
let refunded=0;
const session='cs_live_simulation1234';
async function stripe(url,opt){
 calls++;checkout=opt.body;
 const pi={status:'succeeded',id:'pi_fixture',amount_received:22000,currency:'jpy',livemode:true,metadata:{quote},latest_charge:{payment_intent:'pi_fixture',livemode:true,paid:true,currency:'jpy',amount_captured:22000,disputed:false,amount_refunded:refunded,refunded:false}};
 return Response.json({id:session,livemode:true,mode:'payment',client_reference_id:quote,metadata:{quote},currency:'jpy',amount_total:22000,url:'https://checkout.stripe.com/mock',...(opt.method==='POST'?{payment_status:'unpaid',status:'open'}:{payment_status:'paid',status:'complete',payment_intent:pi})});
}
new Function('Deno','createClient','fetch',...Object.keys(core),entry)({serve:f=>handler=f,env:{get:k=>k==='SHO_CARD_LINKS_ENABLED'?'true':key}},()=>client,stripe,...Object.values(core));
async function check(body,expected,auth=true){
 const res=await handler(new Request('https://example.invalid',{method:'POST',headers:{origin,...(auth?{authorization:'Bearer fixture'}:{})},body:JSON.stringify(body)}));
 assert.equal((await res.json()).state,expected);console.log('PASS',body.action,expected);
}
const create={action:'create',order:'1234',amount:1,fingerprint:quote};
await check(create,'forbidden',false);
admin=false;await check(create,'forbidden');admin=true;
await check(create,'disabled');key='rk_live_mock';
await check({...create,fingerprint:''},'review');
accepted=false;await check(create,'review');accepted=true;
assert.equal(calls,0);
await check(create,'open');
assert.equal(checkout.get('line_items[0][price_data][unit_amount]'),'22000');
assert.equal(checkout.get('line_items[0][price_data][tax_behavior]'),'inclusive');
await check({...create,action:'check'},'paid');
refunded=1;await check(create,'review');
assert.equal(calls,3);
