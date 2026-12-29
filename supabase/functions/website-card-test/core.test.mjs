import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptedOrder,checkout,reconcile,specimen} from './core.mjs';
const ref='a'.repeat(64),now=Date.parse('2026-12-29T03:00:00Z');
const snapshot={schema:1,order_code:'1234',plan:'one',production_amount_jpy:15000,hosting_initial_fee_jpy:0,update_initial_fee_jpy:7000,initial_total_jpy:22000,payment_deadline:'2026-12-31'};
const contract={state:'accepted',snapshot,accepted_at:'2026-12-28',fingerprint:ref};
const order={status:'pending_payment',plan:'one',order_code:'1234',selections:{commercial_quote:contract,final_quote_amount:22000}};
const q=acceptedOrder(order,now);
test('use the agreed total including initial update fees, never the browser amount',()=>{
 const form=checkout(q,'https://example.invalid',now);
 assert.equal(form.get('line_items[0][price_data][unit_amount]'),'22000');
 assert.equal(form.get('line_items[0][price_data][tax_behavior]'),'inclusive');
 assert.equal(form.get('client_reference_id'),ref);
 assert.equal(form.has('payment_method_types[0]'),false);
});
for(const [name,patch] of Object.entries({canceled:{status:'cancelled'},started:{site_id:'issued'},wrongPlan:{plan:'full'},wrongOrder:{order_code:'7777'},changed:{selections:{...order.selections,final_quote_amount:15000}}}))
 test(name,()=>assert.throws(()=>acceptedOrder({...order,...patch},now)));
for(const [name,patch] of Object.entries({monitor:{offer_kind:'band_monitor'},expired:{payment_deadline:'2026-12-28'},invalid:{initial_total_jpy:15000},negative:{hosting_initial_fee_jpy:-1}}))
 test(name,()=>assert.throws(()=>acceptedOrder({...order,selections:{...order.selections,commercial_quote:{...contract,snapshot:{...snapshot,...patch}}}},now)));
test('consent required',()=>assert.throws(()=>acceptedOrder({...order,selections:{...order.selections,commercial_quote:{...contract,state:'sent'}}},now)));
for(const [plan,amount] of Object.entries({one:15000,semi:22000,full:30000}))test(plan,()=>assert.equal(specimen(plan,crypto.randomUUID()).amount,amount));
const c={payment_intent:'pi_1',livemode:false,paid:true,amount_captured:22000,currency:'jpy',disputed:false,amount_refunded:0,refunded:false};
const p={id:'pi_1',status:'succeeded',currency:'jpy',amount_received:22000,livemode:false,metadata:{quote:ref},latest_charge:c};
const s={id:'cs_test_1',mode:'payment',status:'complete',client_reference_id:ref,metadata:{quote:ref},livemode:false,payment_status:'paid',currency:'jpy',amount_total:22000,payment_intent:p};
test('repeated checks have no activation side effects',()=>{for(let i=0;i<3;i++)assert.equal(reconcile(q,s),'paid')});
for(const [name,patch,result] of [
 ['live',{livemode:true},'mismatch'],['other order',{client_reference_id:'x'},'mismatch'],['currency',{currency:'usd'},'mismatch'],['underpaid',{amount_total:15000},'mismatch'],['pending',{payment_status:'unpaid',payment_intent:null},'unpaid'],['declined',{payment_status:'unpaid',payment_intent:{last_payment_error:{}}},'failed'],['expired checkout',{status:'expired'},'expired'],['no charge',{payment_intent:{...p,latest_charge:null}},'review'],
 ...[{amount_refunded:1},{amount_refunded:22000,refunded:true},{disputed:true},{payment_intent:'pi_2'}].map(x=>[JSON.stringify(x),{payment_intent:{...p,latest_charge:{...c,...x}}},x.refunded?'refunded':'review'])
]) test(name,()=>assert.equal(reconcile(q,{...s,...patch}),result));
