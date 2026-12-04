import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resourceDatabase} from './helpers/resource-db.mjs';
import {edgeHarness,postgrestFixture} from './helpers/edge-harness.mjs';
const actor='11111111-1111-4111-8111-111111111111';
test('the customer site list returns active card failure notices for owned sites only',async t=>{
 const db=await resourceDatabase();t.after(()=>db.close());
 await db.exec(await readFile(new URL('./fixtures/hosting-base.sql',import.meta.url),'utf8'));
 await db.exec('set role service_role');
 const customer='22222222-2222-4222-8222-222222222222';
 const other='33333333-3333-4333-8333-333333333333';
 await db.exec("insert into public.website_sites(site_id) values('9100'),('9101'),('9102')");
 await db.query("insert into public.website_site_users(site_id,user_id,role) values('9100',$1,'owner'),('9101',$1,'viewer'),('9101',$2,'owner'),('9102',$2,'owner')",[customer,other]);
 const failedAt='2026-11-20T09:00:00Z';
 const failed={kind:'card_renewal_failed',failed_at:failedAt,provider_detail:'private-fixture'};
 await db.query("insert into public.website_settings(key,value) values('hosting_card_renewal_notice:9100',$1), ('hosting_card_renewal_notice:9101',$1), ('hosting_card_renewal_notice:9102',$1)",[JSON.stringify(failed)]);
 const h=await edgeHarness({slug:'website-api/index.ts',admin:postgrestFixture(db),users:{customer:{id:customer},other:{id:other}}});
 const list=token=>h.handler(new Request('https://fixture.supabase.co/functions/v1/website-api',{
  method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
  body:JSON.stringify({action:'list_sites',site_id:'9102'}),
 }));
 assert.equal((await list()).status,401);
 const response=await list('customer');
 const body=await response.json();
 assert.equal(response.status,200,JSON.stringify(body));
 assert.deepEqual(body.sites.map(s=>s.site_id).sort(),['9100','9101']);
 assert.deepEqual(body.billing_notices,[{site_id:'9100',kind:failed.kind,failed_at:failedAt}]);
 assert.deepEqual((await (await list('other')).json()).billing_notices.map(n=>n.site_id).sort(),['9101','9102']);
 await db.query("update public.website_settings set value=$1 where key='hosting_card_renewal_notice:9100'",[JSON.stringify({kind:'settled',failed_at:failedAt})]);
 assert.deepEqual((await (await list('customer')).json()).billing_notices,[]);
 assert.equal(h.messages.length+h.requests.length+h.background.length,0);
});

test('actual sales setup HTTP endpoints protect private details and never send or activate orders',async t=>{
 const db=await resourceDatabase();t.after(()=>db.close());await db.exec(await readFile(new URL('./fixtures/hosting-base.sql',import.meta.url),'utf8'));await db.exec('set role service_role');
 const h=await edgeHarness({slug:'website-sales-setup/index.ts',admin:postgrestFixture(db),users:{admin:{id:actor},stranger:{id:'33333333-3333-4333-8333-333333333333'}}});
 const send=async(body,token='admin',origin='https://sho-web-support.netlify.app')=>{const r=await h.handler(new Request('https://fixture.supabase.co/functions/v1/website-sales-setup',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token,origin},body:JSON.stringify(body)}));return{status:r.status,body:await r.json()};};
 assert.equal((await send({action:'admin_get_sales_settings'},'')).status,401);
 assert.equal((await send({action:'admin_get_sales_settings'},'stranger')).status,403);
 assert.equal((await send({action:'admin_get_sales_settings'},'admin','https://evil.invalid')).status,403);
 for(const action of ['admin_activate_order','admin_send_final_quote','admin_publish_site'])assert.equal((await send({action})).status,403);
 const draft=await send({action:'admin_save_sales_settings',enable:false,seller:{legal_name:'下書きのみ'}});assert.equal(draft.status,200);assert.equal(draft.body.enabled,false);
 assert.equal((await send({action:'admin_commercial_policy_status'})).body.ready,false);
 const payload={action:'admin_save_sales_settings',enable:true,seller:{legal_name:'単体試験事業者',address:'検証県検証市検証区1-2-3',phone:'000-1234-5678',contact:'qa@example.test'},bank_message:'単体試験銀行／支店／普通1234567／試験名義',backup_reference:'単体試験のみ・復元確認記録20261113',confirm_terms:true,confirm_disclosure:true,confirm_backup:true};
 const fake='【テスト専用・振込禁止】テスト銀行 テスト支店 普通0000000 テスト用';
 const trial=await send({...payload,enable:false,bank_message:fake,bank_is_test:false});assert.equal(trial.status,200);assert.equal(trial.body.bank_is_test,true);
 const trialRead=await send({action:'admin_get_sales_settings'});assert.equal(trialRead.body.bank_is_test,true);assert.equal(trialRead.body.bank_message,fake);
 assert.equal((await db.query("select value->>'message' as message from public.website_settings where key='bank_transfer'")).rows[0].message,'');
 const fixture={message:fake,is_test:true,order_codes:['9000001001']};
 await db.query("update public.website_settings set value=$1 where key='bank_transfer_test'",[JSON.stringify(fixture)]);
 const changedDraft=await send({...payload,enable:false,bank_message:fake,seller:{...payload.seller,legal_name:'下書きの変更'}});
 assert.equal(changedDraft.status,200);
 assert.deepEqual((await db.query("select value from public.website_settings where key='bank_transfer_test'")).rows[0].value,fixture);
 assert.equal((await send({action:'admin_get_sales_settings'})).body.seller.legal_name,'下書きの変更');
 assert.notEqual((await send({...payload,bank_message:fake,bank_is_test:false})).status,200);
 assert.notEqual((await send({...payload,confirm_backup:false})).status,200);
 const saved=await send(payload);assert.equal(saved.status,200,JSON.stringify(saved));assert.equal(saved.body.enabled,true);
 const read=await send({action:'admin_get_sales_settings'});assert.equal(read.body.seller.address,payload.seller.address);assert.equal(read.body.policy.approved_by,actor);assert.equal(read.body.policy.hosting.renewal_fee_jpy,6000);
 assert.equal(read.body.backup.reference,payload.backup_reference);
 assert.equal(read.body.backup.attested_by,actor);
 assert.equal(read.body.backup.attested_at,read.body.policy.approved_at);
 assert.equal(read.body.bank_is_test,false);assert.equal(read.body.bank_message,payload.bank_message);
 const status=await send({action:'admin_commercial_policy_status'});assert.equal(status.body.ready,false);assert.equal(status.body.policy_ready,true);assert.match(status.body.reason,/本番切り替え/);
 const configured={WEBSITE_CUSTOMER_HOSTING:'cloudflare-r2',CUSTOMER_BASE_DOMAIN:'fixture.invalid',CUSTOMER_HOSTING_DOMAIN_READY:'fixture.invalid',CUSTOMER_R2_ACCOUNT_ID:'fixture',CUSTOMER_R2_BUCKET:'fixture',CUSTOMER_R2_ACCESS_KEY_ID:'fixture',CUSTOMER_R2_SECRET_ACCESS_KEY:'fixture'};
 for(const [env,expected,reason] of [[{WEBSITE_CUSTOMER_HOSTING:'cloudflare-r2'},false,/正式URL/],[{...configured,CUSTOMER_R2_SECRET_ACCESS_KEY:''},false,/R2/],[configured,true,null]]){
  const setup=await edgeHarness({slug:'website-sales-setup/index.ts',admin:postgrestFixture(db),users:{admin:{id:actor}},env});
  const response=await setup.handler(new Request('https://fixture.supabase.co/functions/v1/website-sales-setup',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer admin'},body:JSON.stringify({action:'admin_commercial_policy_status'})}));
  const state=await response.json();assert.equal(state.ready,expected);if(reason)assert.match(state.reason,reason);
  assert.equal(setup.messages.length,0);assert.equal(setup.requests.length,0);
 }
 for(const slug of ['website-customer-access/index.ts','website-api/index.ts']){
  const disabled=await edgeHarness({slug,admin:postgrestFixture(db),users:{admin:{id:actor}}});
  for(const action of ['admin_activate_order','create_site','admin_publish_site','admin_send_final_quote']){
   const response=await disabled.handler(new Request('https://fixture.supabase.co/functions/v1/'+slug.split('/')[0],{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer admin'},body:JSON.stringify({action,site_id:'9100',order_code:'P9100'})}));
   assert.equal(response.status,409,slug+' must block legacy mutation '+action);
  }
  assert.equal(disabled.messages.length,0);assert.equal(disabled.requests.length,0);
 }
 assert.equal((await db.query('select count(*)::integer as n from public.website_orders')).rows[0].n,0);
 assert.equal(h.requests.length,0);assert.equal(h.messages.length,0);assert.equal(h.background.length,0);
});
test('public order endpoint rejects missing or outdated hosting acknowledgement before DB or notification',async()=>{
 const h=await edgeHarness({slug:'website-order-api/index.ts',admin:{from(){throw Error('No database operation expected');}}});
 for(const extra of [{},{hosting_offer_version:'stale',hosting_offer_acknowledged:true},{hosting_offer_version:'hosting-20261113',hosting_offer_acknowledged:false}]){
  const r=await h.handler(new Request('https://fixture.supabase.co/functions/v1/website-order-api',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({plan:'one',update_plan:'none',...extra})}));assert.equal(r.status,400);
 }
 assert.equal(h.requests.length,0);assert.equal(h.messages.length,0);
});

test('the Cloudflare sales frontend stays paused before the hosting switch',async()=>{
 const origin='https://sho-web-support-preview.zodiac-suu.workers.dev';
 const cases=[
  ['website-order-api/index.ts',{plan:'one',update_plan:'none',hosting_offer_version:'hosting-20261113',hosting_offer_acknowledged:true}],
  ['website-customer-access/index.ts',{action:'admin_resend_intake',order_code:'1001'}],
  ['website-api/index.ts',{action:'admin_transition',site_id:'1001',status:'live'}]
 ];
 for(const [slug,body] of cases){
  const admin=new Proxy({},{get(_target,key){assert.fail('Paused route attempted '+String(key));}});
  const h=await edgeHarness({slug,admin,users:{admin:{id:actor}}});
  const r=await h.handler(new Request('https://fixture.supabase.co/functions/v1/'+slug.split('/')[0],{
   method:'POST',headers:{'content-type':'application/json',authorization:'Bearer admin',origin},body:JSON.stringify(body)
  }));
  assert.equal(r.status,409);
  assert.equal((await r.json()).code,'sales_release_pending');
  assert.equal(h.requests.length+h.messages.length+h.background.length,0);
 }
});

test('the hosting switch alone cannot open intake on any sales origin',async()=>{
 const official=['https://sho-web-support-preview.zodiac-suu.workers.dev','https://sho-web-support.netlify.app','https://sho-support.github.io',''];
 const stopped=new Proxy({},{get(_target,key){assert.fail('Closed order intake attempted '+String(key));}});
 const body=JSON.stringify({plan:'one',update_plan:'none',hosting_offer_version:'hosting-20261113',hosting_offer_acknowledged:true});
 for(const env of [
  {WEBSITE_CUSTOMER_HOSTING:'cloudflare-r2'},
  {WEBSITE_CUSTOMER_HOSTING:'cloudflare-r2',WEBSITE_ORDER_INTAKE_OPEN:'false'},
  {WEBSITE_CUSTOMER_HOSTING:'cloudflare-r2',WEBSITE_ORDER_INTAKE_OPEN:'TRUE'},
  {WEBSITE_ORDER_INTAKE_OPEN:'false'},
 ]){
  const h=await edgeHarness({slug:'website-order-api/index.ts',admin:stopped,env});
  for(const origin of official){
   const r=await h.handler(new Request('https://fixture.supabase.co/functions/v1/website-order-api',{
    method:'POST',headers:{'content-type':'application/json',...(origin?{origin}:{})},body
   }));
   assert.equal(r.status,409);assert.equal((await r.json()).code,'sales_release_pending');
  }
  assert.equal(h.requests.length+h.messages.length+h.background.length,0);
 }
});
