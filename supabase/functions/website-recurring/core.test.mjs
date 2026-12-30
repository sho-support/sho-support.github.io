import test from 'node:test';
import assert from 'node:assert/strict';
import {offer,agree,checkout,readSession,inspect,notification,version,day} from './core.mjs';
const now=Date.parse('2026-12-30T00:00:00Z')/1000,site={site_id:'1042',status:'live',published_at:'2026-12-29T00:00:00Z'},order={site_id:'1042',status:'site_created',plan:'semi',line_user_id:'fixture'};
const base={site_id:'1042',accepted_at:new Date(now*1000).toISOString(),version,id:'ref',live:false,sub_id:'sub_demo',customer_id:'cus_demo',state:'active'};
for(const [plan,amount,interval] of [['monthly',7000,'month'],['annual',6000,'year']]){
 const q=offer(site,order,plan,now),r={...base,...q};
 test(plan+' consent, expiry and total',()=>{
 assert.equal(q.amount,amount);assert.equal(q.first,Date.parse(plan==='monthly'?'2027-03-29T00:00:00Z':'2027-12-29T00:00:00Z')/1000);
 agree(q,{...q,accept:true});
 for(const patch of [{accept:false},{amount:1},{first:0},{version:'old'},{site:'other'}])assert.throws(()=>agree(q,{...q,accept:true,...patch}));
 const x=checkout(r,'https://example.invalid');
 assert.equal(x.get('line_items[0][price_data][recurring][interval]'),interval);
 assert.equal(x.get('line_items[0][price_data][tax_behavior]'),'inclusive');
 assert.equal(x.get('subscription_data[trial_end]'),String(q.first));
 assert.equal(x.get('line_items[0][price_data][unit_amount]'),String(amount));
 });
 const invoice={id:'in_test',status:'paid',livemode:false,customer:r.customer_id,currency:'jpy',amount_due:amount,amount_paid:amount,total:amount,amount_remaining:0,parent:{subscription_details:{subscription:r.sub_id}},lines:{data:[{amount,period:{start:now,end:q.first}}]}};
 const sub={id:r.sub_id,customer:r.customer_id,collection_method:'charge_automatically',livemode:false,currency:'jpy',metadata:{sho_contract:r.id},status:'active',items:{data:[{current_period_start:now,current_period_end:q.first,quantity:1,price:{currency:'jpy',unit_amount:amount,recurring:{interval,interval_count:1},tax_behavior:'inclusive'}}]},latest_invoice:invoice};
 test(plan+' subscription validation',()=>{
 assert.equal(inspect(r,sub).paid_until,q.first);assert.equal(inspect(r,sub).paid_from,now);
 assert.equal(inspect(r,{...sub,status:'trialing',trial_end:q.first}).paid_until,undefined);
 assert.equal(inspect(r,{...sub,cancel_at_period_end:true}).state,'stopping');
 assert.equal(inspect(r,{...sub,status:'past_due'}).state,'failed');
 assert.equal(inspect(r,{...sub,status:'canceled'}).state,'ended');
 for(const patch of [{livemode:true},{customer:'cus_another'},{metadata:{}},{latest_invoice:{...invoice,amount_paid:0}},{items:{data:[]}}])assert.throws(()=>inspect(r,{...sub,...patch}));
 });
 test(plan+' notices before and after stop',()=>{
 const row={...r,live:true,next_at:q.first};
 for(const n of [30,7,3])assert.equal(!!notification(row,q.first-n*day),plan==='annual'?n!==3:n===3);
 assert.equal(notification({...row,state:'failed'},now).kind,'failed');
 for(const state of ['ended','stopping','pending'])assert.equal(notification({...row,state},q.first-3*day),null);
 assert.equal(notification({...row,live:false},q.first-3*day),null);
 });
}
test('no monthly fee before paid first month ends',()=>{
 const paid={...order,plan:'one',selections:{commercial_quote:{snapshot:{update_initial_fee_jpy:7000}}}};
 assert.equal(offer(site,paid,'monthly',now).first,Date.parse('2027-01-29T00:00:00Z')/1000);
 assert.equal(offer(site,{...order,plan:'one'},'monthly',now).first,0);
 assert.throws(()=>offer(site,paid,'monthly',now+28*day));
 assert.throws(()=>offer(site,order,'calendar',now));
});
test('never trust the return URL or an unrelated checkout',()=>{
 const s={id:'cs_test_x',livemode:false,mode:'subscription',metadata:{sho_contract:'ref'},client_reference_id:'ref',status:'complete',subscription:base.sub_id,customer:base.customer_id};
 const r={...base,session_id:s.id};
 assert.equal(readSession(r,s).sub_id,s.subscription);
 for(const patch of [{id:'wrong'},{livemode:true},{status:'open',url:'https://example.com'},{customer:null}])assert.throws(()=>readSession(r,{...s,...patch}));
});