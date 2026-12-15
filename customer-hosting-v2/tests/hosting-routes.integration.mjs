import {withStudioCredit} from '../../supabase/functions/_shared/hosting-sales-links.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {stageRelease} from '../src/release-publisher.mjs';
import {edgeHarness,postgrestFixture} from './helpers/edge-harness.mjs';
import {commercialPolicy,paidInput,quoteInput} from './helpers/commercial-fixture.mjs';
import {resourceDatabase} from './helpers/resource-db.mjs';
import {deliveryBoundaries,deliveryMaterials} from './helpers/delivery-fixture.mjs';

const ADMIN='11111111-1111-4111-8111-111111111111',CUSTOMER='22222222-2222-4222-8222-222222222222',STRANGER='33333333-3333-4333-8333-333333333333';
const DOMAIN='routes.example';
const SALES_ORIGIN='https://sho-web-support-preview.zodiac-suu.workers.dev';
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
const page=title=>'<!doctype html><html lang="ja"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title></head><body><h1>'+title+'</h1></body></html>';
test('both canonical HTTP entrypoints reject receipt-only commercial actions before DB writes or messages',async()=>{
 const admin={from(table){assert.equal(table,'website_admins');const chain={select(){return chain;},eq(){return chain;},maybeSingle:async()=>({data:{user_id:ADMIN},error:null})};return chain;},rpc(){throw Error('Reserved fixture reached a database mutation');}};
 for(const mode of [undefined,'cloudflare-r2'])for(const slug of ['website-api/index.ts','website-customer-access/index.ts']){
  const h=await edgeHarness({slug,admin,users:{admin:{id:ADMIN}},env:{WEBSITE_CUSTOMER_HOSTING:mode}});
  const actions=['admin_send_final_quote','admin_activate_order','admin_record_contract_acceptance',...(slug.startsWith('website-customer-access')?['admin_resend_intake','admin_resolve_free_url']:[])];
  for(const action of actions){
   const r=await h.handler(new Request('https://fixture.supabase.co',{method:'POST',headers:{authorization:'Bearer admin','content-type':'application/json'},body:JSON.stringify({action,order_code:'9000001001'})}));
   assert.equal(r.status,409);assert.equal((await r.json()).code,'line_receipt_test_only');
  }
  assert.equal(h.messages.length,0);assert.equal(h.background.length,0);assert.equal(h.requests.length,0);
 }
});
test('actual order, signed LINE receipt, review and publication handlers share one customer journey',async t=>{
  const sql=await resourceDatabase();t.after(()=>sql.close());
  const runtime=new Miniflare(convertV4MiniflareOptions({
    modules:['../worker.mjs','../src/site-router.mjs'].map(path=>({type:'ESModule',path:fileURLToPath(new URL(path,import.meta.url))})),
    compatibilityDate:'2026-11-07',r2Buckets:{SITES:'routes-local-only'},bindings:{CUSTOMER_BASE_DOMAIN:DOMAIN}
  }));
  t.after(()=>runtime.dispose());
  await sql.exec(await readFile(new URL('./fixtures/hosting-base.sql',import.meta.url),'utf8'));
  await sql.exec("alter table public.website_orders add column custom_domain boolean, add column custom_domain_note text, add column extra_request text, add column request_hash text, add column line_link_token_hash text, add column line_linked_at timestamptz, add column created_at timestamptz not null default now()");
  await sql.exec("alter table public.website_intakes add column last_saved_at timestamptz, add column submitted_at timestamptz");
  await sql.exec("alter table public.website_jobs add column created_at timestamptz not null default now(), add column started_at timestamptz, add column error_message text");
  await sql.exec("create table public.website_profiles(site_id text primary key references public.website_sites(site_id),industry text,summary text,preferences jsonb,decisions jsonb); grant select,insert,update on public.website_profiles to service_role;");
  await sql.exec(await readFile(new URL('./fixtures/resource-storage.sql',import.meta.url),'utf8'));
  await sql.exec(await readFile(new URL('../../supabase/migrations/20261112053755_website_cloudflare_publication_protocol.sql',import.meta.url),'utf8'));
  await sql.exec(await readFile(new URL('../../supabase/migrations/20261112123022_website_resource_guardrails.sql',import.meta.url),'utf8'));
  await sql.exec(await readFile(new URL('../../supabase/migrations/20261112170006_website_commercial_quote_protocol.sql',import.meta.url),'utf8'));
  await sql.exec("update public.website_resource_limits set ai_enabled=true,pricing_checked_on=(clock_timestamp() at time zone 'UTC')::date");
  await sql.exec('set role service_role');
  await sql.query("insert into public.website_settings(key,value) values('commercial_policy',$1),('bank_transfer',$2),('bank_transfer_test',$3)",[
    JSON.stringify(commercialPolicy()),
    JSON.stringify({message:'架空の銀行・支店・口座・名義（実サービスへの通知はありません）'}),
    JSON.stringify({message:'テスト銀行 普通0000000',is_test:true,order_codes:['9000001001']})
  ]);
  const admin=postgrestFixture(sql),raw=await runtime.getR2Bucket('SITES');
  const deliveryFixture=await deliveryBoundaries();
  admin.storage=deliveryFixture.storage;
  const env={WEBSITE_CUSTOMER_HOSTING:'cloudflare-r2',CUSTOMER_BASE_DOMAIN:DOMAIN,CUSTOMER_HOSTING_DOMAIN_READY:DOMAIN,
    SUPABASE_URL:'https://fixtureproject.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-not-a-real-key',LINE_OWNER_USER_ID:'U_FAKE_OWNER'};
  const users={admin:{id:ADMIN},customer:{id:CUSTOMER},stranger:{id:STRANGER}};
  let orderNumber;
  const intake=await edgeHarness({slug:'website-order-api/index.ts',users,env:{...env,WEBSITE_ORDER_INTAKE_OPEN:'true'},
    admin:{...admin,rpc:(name,args)=>name==='next_website_order_number'?{data:orderNumber,error:null}:admin.rpc(name,args)}});
  const access=await edgeHarness({slug:'website-customer-access/index.ts',admin,bucket:raw,users,env});
  const authorization=await edgeHarness({slug:'_shared/website.ts',admin,legacyHelper:true});
  const api=await edgeHarness({slug:'website-api/index.ts',admin,bucket:raw,users,env,
    roleResolver:authorization.module.namespace.siteRole});
  const preview=await edgeHarness({slug:'website-preview/index.ts',admin,bucket:raw,users,env});
  const worker=await edgeHarness({slug:'website-worker/index.ts',admin,bucket:raw,legacyHelper:true,
    env:{...env,GITHUB_PAGES_TOKEN:'synthetic-qa-source',OPENAI_API_KEY:'synthetic-qa-model'},
    fetcher:deliveryFixture.fetcher});
  const lineSecret='synthetic-line-signing-secret',lineReplies=[];
  const webhook=await edgeHarness({
    slug:'website-line-webhook/index.ts',admin,
    env:{...env,LINE_CHANNEL_SECRET:lineSecret,LINE_CHANNEL_ACCESS_TOKEN:'synthetic-line-token'},
    async fetcher(url,options){
      assert.equal(options.headers.Authorization,'Bearer synthetic-line-token');
      if(/^https:\/\/api\.line\.me\/v2\/bot\/profile\/U_FAKE_\d+$/.test(url))return Response.json({displayName:'通し試験のお客様'});
      assert.equal(url,'https://api.line.me/v2/bot/message/reply');
      assert.equal(options.method,'POST');
      lineReplies.push(...JSON.parse(options.body).messages.map(({text})=>text));
      return Response.json({});
    }
  });
  async function receiveLine(message,userId,validSignature=true){
    const body=JSON.stringify({events:[{
      type:'message',message:{type:'text',text:message},source:{type:'user',userId},replyToken:'synthetic-reply-token'
    }]});
    const signature=validSignature?createHmac('sha256',lineSecret).update(body).digest('base64'):'invalid';
    return webhook.handler(new Request('https://fixtureproject.supabase.co/functions/v1/website-line-webhook',{
      method:'POST',headers:{'x-line-signature':signature},body
    }));
  }
  const rpc=async(name,args)=>{const r=await admin.rpc('website_hosting_'+name,args);if(r.error)throw r.error;return r.data;};
  const send=async(h,body,token)=>{
    const response=await h.handler(new Request('https://fixtureproject.supabase.co/functions/v1/'+h.slug,{method:'POST',headers:{'content-type':'application/json',origin:SALES_ORIGIN,...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)}));
    return {status:response.status,body:await response.json()};
  };
  async function order(n,plan,{paidUpdate=false}={}){
    const amount=plan==='one'?(paidUpdate?22000:15000):plan==='semi'?22000:30000;
    orderNumber=Number(n);
    const receipt=await intake.handler(new Request('https://fixtureproject.supabase.co/functions/v1/website-order-api',{
      method:'POST',headers:{'content-type':'application/json',origin:SALES_ORIGIN},body:JSON.stringify({
        plan,update_plan:plan==='one'?(paidUpdate?'unlimited':'none'):'free3',template_style:plan==='semi'?'rock':null,
        hosting_offer_version:'hosting-20261113',hosting_offer_acknowledged:true
      })
    }));
    assert.equal(receipt.status,201);
    const {order:created}=await receipt.json(),code=created.order_code;
    assert.equal(code,n);
    assert.equal(created.amount_from,paidUpdate?15000:amount);
    const lineUser='U_FAKE_'+n;
    const message='注文ID: '+code+'\n連携コード: '+created.link_token;
    assert.match(created.link_token,/^[a-f0-9]{40}$/);
    assert.equal((await receiveLine(message,lineUser,false)).status,401);
    assert.equal((await sql.query('select status from public.website_orders where order_code=$1',[code])).rows[0].status,'pending_line');
    assert.equal((await receiveLine(message,lineUser)).status,200);
    assert.match(lineReplies.at(-1),/見積り依頼を受け付けました/);
    assert.doesNotMatch(lineReplies.at(-1),/テスト銀行|0000000/);
    const linked=(await sql.query('select status,line_user_id from public.website_orders where order_code=$1',[code])).rows[0];
    assert.deepEqual(linked,{status:'pending_payment',line_user_id:lineUser});
    assert.equal((await receiveLine(message,'U_FAKE_9999')).status,200);
    assert.match(lineReplies.at(-1),/別のLINEアカウント/);
    const quote=await send(access,{action:'admin_send_final_quote',order_code:code,...quoteInput(paidUpdate?15000:amount)},'admin');assert.equal(quote.status,200,JSON.stringify(quote.body));
    const accepted=await send(access,{action:'admin_record_contract_acceptance',order_code:code,quote_fingerprint:quote.body.quote_fingerprint,acceptance_reference:'架空LINE同意返信・日時確認済み'},'admin');assert.equal(accepted.status,200);
    const r=await send(access,{action:'admin_activate_order',order_code:code,...paidInput(amount)},'admin');assert.equal(r.status,200);assert.equal(r.body.site_id,n);
    const intakeUrl=new URL(access.messages.at(-1).text.split('\n').at(-1));
    assert.equal(intakeUrl.origin,SALES_ORIGIN);
    assert.equal(intakeUrl.pathname,'/website-intake.html');
    assert.equal(intakeUrl.searchParams.get('id'),n);
    assert.equal(intakeUrl.searchParams.get('prod'),'1');
    assert.equal((await send(access,{action:'admin_resend_intake',order_code:code},'admin')).status,200);
    const sentAgain=new URL(access.messages.at(-2).text.split('\n').at(-1));
    assert.equal(sentAgain.origin,SALES_ORIGIN);
    assert.equal(sentAgain.pathname,'/website-intake.html');
    assert.notEqual(sentAgain.searchParams.get('key'),intakeUrl.searchParams.get('key'));
    const notice=await send(access,{action:'load',site_id:n,key:sentAgain.searchParams.get('key')});
    assert.equal(notice.status,200);
    assert.match(notice.body.payment_notice,/受領・受注承諾通知書/);
    assert.ok(notice.body.payment_notice.includes(amount.toLocaleString('ja-JP')+'円'));
    const fixture=deliveryMaterials[plan];
    const materials={fields:{site_name:fixture.name,contact_email:'private-contact@example.test',
       ...(plan==='semi'?{youtube:'https://youtu.be/abcdefghijk',image_text:'トップに「北風に響く、音の夜。」と表示'}:{})},
      checks:{rights:['確認'],privacy:['確認'],live_announcement:['yes']},
      contacts:[{type:'メール',value:'stage@example.test',label:'出演のお問い合わせ'}],
      lives:[{date:'2099-04-06',name:'春の公演',venue:'風のホール'},{date:'2020-10-24',name:'秋の公演',venue:'風のホール'}],
      files:{top_photos:[{path:n+'/secure-intake/top_photos/fixture.webp',name:'fixture.webp'}],
        ...(fixture.photos.includes('gallery.webp')?{gallery_photos:[{path:n+'/secure-intake/gallery_photos/gallery.webp',name:'gallery.webp'}]}:{})}};
    const submit={action:'submit_intake',site_id:n,key:sentAgain.searchParams.get('key'),payload:materials};
    assert.equal((await send(access,{...submit,key:intakeUrl.searchParams.get('key')})).status,403);
    const intakeResponse=await send(access,submit);
    assert.equal(intakeResponse.status,200,JSON.stringify(intakeResponse.body));
    assert.equal((await send(access,submit)).status,409);
    const {rows:[draft]}=await sql.query('select payload from public.website_intakes where site_id=$1',[n]);
    assert.equal(draft.payload.fields.build_plan,plan);
    assert.equal(draft.payload.files.top_photos[0].size,deliveryFixture.photoSize);
    await sql.query('insert into public.website_site_users(site_id,user_id,role) values($1,$2,$3)',[n,CUSTOMER,'owner']);
    return n;
  }
  async function produce(n,plan){
    const envKey=env.SUPABASE_SERVICE_ROLE_KEY;
    const run=token=>worker.handler(new Request(env.SUPABASE_URL+'/functions/v1/website-worker',{
      method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({site_id:n})
    }));
    assert.equal((await run('unauthorized')).status,403);
    const aiCalls=deliveryFixture.ai.length;
    const dispatches=deliveryFixture.jobDispatches.length;
    for(let attempt=0;attempt<7;attempt++){
      assert.equal((await run(envKey)).status,202);
      await worker.background.at(-1);
      const {rows:[job]}=await sql.query("select status,payload,error_message from public.website_jobs where site_id=$1 and kind='initial_create'",[n]);
      if(job.status==='queued')continue;
      assert.equal(job.status,'sho_review',job.error_message||'Initial order is produced and checked');
      assert.equal(deliveryFixture.ai.length-aiCalls,plan==='semi'?0:plan==='one'?1:4);
      assert.equal(deliveryFixture.jobDispatches.length-dispatches,plan==='full'?4:0);
      return job.payload.hosting.release_id;
    }
    assert.fail('Staged production did not finish within the fixture dispatch limit');
  }
  async function checkDelivery(url,n,release,plan){
    const manifest=await(await raw.get(`sites/${n}/release-manifests/${release}.json`)).json();
    assert.ok(manifest.files.some(f=>f.path==='assets/top_photos/fixture.webp'));
    const pages=manifest.files.filter(({path})=>path.endsWith('.html'));
    assert.equal(pages.length,plan==='full'?2:1);
    for(const file of manifest.files){
      const served=await runtime.dispatchFetch(new URL(file.path,url).href);
      assert.equal(served.status,200,file.path);
      assert.equal(served.headers.get('x-sho-release'),release);
      const bytes=new Uint8Array(await served.arrayBuffer());
      assert.equal(bytes.length,file.bytes);
      if(file.path.endsWith('.html')){
        const html=new TextDecoder().decode(bytes);
        const credit=withStudioCredit([{path:'index.html',content:'</body>'}])[0].content.slice(0,-7);
        assert.equal(html.split(credit).length,2,'one exact approved studio link');
        assert.doesNotMatch(html.replace(credit,''),/private-contact@example\.test|SHO WEB SUPPORT|frozen A/);
      }
      if(process.env.SHO_DELIVERY_FIXTURES_DIR){
        const dest=join(process.env.SHO_DELIVERY_FIXTURES_DIR,plan,file.path);
        await mkdir(dirname(dest),{recursive:true});
        await writeFile(dest,bytes);
      }
    }
  }
  async function stage(n,title,kind='initial_create'){
    const id=crypto.randomUUID().replace(/-/g,'');
    const {rows:[job]}=await sql.query("update public.website_jobs set status='running' where site_id=$1 and kind=$2 and status='queued' returning id,payload",[n,kind]);
    assert.ok(job,'The production job was queued by the application');
    if(job.payload?.update_request_id){
      await sql.query("update public.website_update_requests set status='building' where site_id=$1 and id=$2",[n,job.payload.update_request_id]);
    }
    await stageRelease({bucket:raw,siteId:n,releaseId:id,files:[{path:'index.html',content:page(title)}]});
    const m=await raw.get(`sites/${n}/release-manifests/${id}.json`);
    await sql.query("update public.website_sites set status='sho_review',repo_full_name=$1 where site_id=$2",['sho-support/site-'+n,n]);
    await rpc('register_release',{p_site:n,p_job:job.id,p_release:id,p_commit:'b'.repeat(40),p_manifest:await hash(await m.text()),p_quality:{ok:true}});
    await sql.query("update public.website_jobs set status='sho_review' where id=$1",[job.id]);return id;
  }
  const view=(id,key,path='index.html')=>preview.handler(new Request(`https://fixtureproject.supabase.co/functions/v1/website-preview?id=${id}&key=${key}&path=${encodeURIComponent(path)}`));
  for(const[i,plan]of['one','semi','full'].entries())await t.test(`${plan}: signed receipt through delivery, completed update, private state and restoration`,async()=>{
    const n=await order(String(8100+i),plan,{paidUpdate:plan==='one'}),release=await produce(n,plan);
    const originalName=deliveryMaterials[plan].name;
    assert.equal((await send(access,{action:'admin_publish_site',site_id:n,approved:true})).status,401);
    assert.equal((await send(api,{action:'admin_publish_site',site_id:n,approved:true},'customer')).status,403);
    assert.equal((await send(access,{action:'admin_publish_site',site_id:n},'admin')).status,409);
    const review=await send(api,{action:'admin_transition',status:'customer_review',site_id:n},'admin');assert.equal(review.status,200);
    assert.equal(new URL(review.body.review_url).origin,SALES_ORIGIN);
    assert.equal(new URL(review.body.review_url).searchParams.get('prod'),'1');
    const key=new URL(review.body.review_url).searchParams.get('key');
    const first=await view(n,key);assert.equal(first.status,200);assert.ok((await first.json()).html.includes(originalName));
    const publicBefore=await runtime.dispatchFetch('https://s'+n+'.'+DOMAIN+'/');assert.equal(publicBefore.status,404);
    assert.equal((await send(api,{action:'review_action',review_action:'approve',site_id:n},'stranger')).status,403);
    const approve=i===1?await send(api,{action:'review_action',review_action:'approve',site_id:n},'customer'):
      await send(access,{action:'review_approve',site_id:n,key});
    assert.equal(approve.status,200);assert.equal(approve.body.release_id,release);
    assert.equal((await send(api,{action:'review_action',review_action:'publish',site_id:n},'customer')).status,403);
    const published=await send(access,{action:'admin_publish_site',site_id:n},'admin');assert.equal(published.status,200);assert.equal(published.body.status,'live');
    assert.equal(published.body.warning,undefined);
    const delivery=access.messages.find(({to,text})=>to==='U_FAKE_'+n&&text.includes('ホームページを公開しました。'));
    assert.ok(delivery?.text.includes(published.body.public_url),'The correct customer receives the delivery URL');
    assert.ok((await(await runtime.dispatchFetch(published.body.public_url)).text()).includes(originalName));
    await checkDelivery(published.body.public_url,n,release,plan);
    assert.equal((await view(n,key)).status,403,'The private preview ends after publication');
    const loaded=await send(access,{action:'review_load',site_id:n,key});assert.equal(loaded.status,200);
    assert.equal(new URL(loaded.body.update_url).origin,SALES_ORIGIN);
    assert.equal(new URL(loaded.body.update_url).searchParams.get('key'),key);
    assert.equal((await sql.query('select customer_access_token_hash from public.website_orders where site_id=$1',[n])).rows[0].customer_access_token_hash,await hash(key));
    const updated=await send(access,{action:'update_status',site_id:n,key});assert.equal(updated.status,200);assert.equal(updated.body.analytics_available,false);
    assert.equal(updated.body.paid_initial_update,plan==='one');
    assert.ok(new Date(updated.body.site.update_free_until)>new Date());
    assert.equal(updated.body.update_allowance.remaining,8);
    assert.equal(updated.body.update_allowance.period,plan==='one'?'paid_first_month':'calendar_month');
    const noticeCount=access.messages.length;
    assert.equal((await send(access,{action:'admin_publish_site',site_id:n},'admin')).status,200);
    assert.equal(access.messages.length,noticeCount,'A duplicate publish does not send duplicate LINE messages');
    assert.equal((await send(api,{action:'admin_domain',site_id:n,custom_domain:'different.example'},'admin')).status,409);
    const changeBody={action:'request_update',site_id:n,key,detail:'トップの見出しを更新してください。',client_request_id:crypto.randomUUID()};
    const change=await send(access,changeBody);
    assert.equal(change.status,200,JSON.stringify(change.body));
    assert.equal(change.body.category,'free_monthly');
    assert.equal(change.body.update_allowance.remaining,7);
    const notifications=access.messages.length;
    const duplicate=await send(access,changeBody);
    assert.equal(duplicate.body.request_id,change.body.request_id);
    assert.equal(duplicate.body.reused,true);
    assert.equal(duplicate.body.update_allowance.remaining,7);
    assert.equal(access.messages.length,notifications);
    assert.equal((await send(access,{...changeBody,detail:'同じ受付番号から異なる内容を送った場合'})).status,409);
    const more=await send(access,{action:'request_update',site_id:n,key,detail:'別の更新の見積りをお願いします。'});
    assert.equal(more.status,200);
    const startUpdate={action:'admin_start_update',site_id:n,update_request_id:change.body.request_id};
    assert.equal((await send(api,startUpdate,'customer')).status,403);
    const started=await send(api,startUpdate,'admin');
    assert.equal(started.status,200,JSON.stringify(started.body));
    let updateRelease=await stage(n,plan+' frozen B','customer_update');
    assert.ok((await(await runtime.dispatchFetch(published.body.public_url)).text()).includes(originalName));
    const reviewNext={action:'admin_transition',status:'customer_review',site_id:n};
    let nextReview=await send(api,reviewNext,'admin');
    assert.equal(nextReview.status,200);
    if(plan==='semi'){
      const firstUpdateKey=new URL(nextReview.body.review_url).searchParams.get('key');
      const revision=await send(access,{action:'review_revision',site_id:n,key:firstUpdateKey,detail:'見出しをもう少し短くしてください。'});
      assert.equal(revision.status,200);
      updateRelease=await stage(n,plan+' frozen B revised','customer_revision');
      nextReview=await send(api,reviewNext,'admin');
      assert.equal(nextReview.status,200);
      assert.equal((await send(access,{action:'review_approve',site_id:n,key:firstUpdateKey})).status,403);
    }
    const nextKey=new URL(nextReview.body.review_url).searchParams.get('key');
    assert.notEqual(key,nextKey);
    assert.equal((await send(access,{action:'review_approve',site_id:n,key:nextKey})).body.release_id,updateRelease);
    const deliveredUpdate=await send(access,{action:'admin_publish_site',site_id:n},'admin');
    assert.equal(deliveredUpdate.status,200);
    assert.equal(deliveredUpdate.body.public_url,published.body.public_url);
    assert.match(await(await runtime.dispatchFetch(published.body.public_url)).text(),/frozen B/);
    const ticket=(await sql.query('select status from public.website_update_requests where id=$1',[change.body.request_id])).rows[0];
    assert.equal(ticket.status,'completed','Publication also completes the customer update request');
    assert.equal((await sql.query('select status from public.website_update_requests where id=$1',[more.body.request_id])).rows[0].status,'pending_sho');
    assert.equal((await send(api,{action:'admin_transition',status:'private',site_id:n},'admin')).status,200);
    assert.equal((await runtime.dispatchFetch('https://s'+n+'.'+DOMAIN+'/')).status,404);
    const privateView=await send(access,{action:'review_load',site_id:n,key:nextKey});
    assert.equal(privateView.status,200);
    assert.equal(privateView.body.site.preview_url,null);
    assert.equal(privateView.body.update_url,null);
    const restored=await send(api,{action:'admin_rollback_site',site_id:n,release_id:release},'admin');
    assert.equal(restored.status,200);
    assert.equal(restored.body.public_url,published.body.public_url);
    assert.ok((await(await runtime.dispatchFetch(published.body.public_url)).text()).includes(originalName));
  });
  await t.test('concurrent submissions cannot both use the final included update', {skip:!sql.independent}, async()=>{
    const n='8100';
    const {rows:[order]}=await sql.query('select customer_access_token_hash from public.website_orders where site_id=$1',[n]);
    const first=await sql.independent(),second=await sql.independent();
    try{
      await sql.query("update public.website_sites set published_at=now()-interval '2 days',adjustment_free_until=now()-interval '1 day' where site_id=$1",[n]);
      await sql.query("insert into public.website_update_requests(site_id,request_note,billing_category,created_at) select $1,'既存の架空更新依頼','free_monthly',now()-interval '2 hours' from generate_series(1,5)",[n]);
      await Promise.all([first.query('set role service_role'),second.query('set role service_role')]);
      const submitted=await Promise.all([first,second].map((db,i)=>db.query(
        'select public.website_hosting_submit_update($1,$2,$3,$4,$5) as receipt',
        [n,order.customer_access_token_hash,crypto.randomUUID(),'別々の更新依頼 '+i,'{}']
      )));
      assert.deepEqual(submitted.map(x=>x.rows[0].receipt.category).sort(),['estimate_required','free_monthly']);
      assert.equal((await sql.query("select count(*)::int as n from public.website_update_requests where site_id=$1 and billing_category='free_monthly'",[n])).rows[0].n,8);
    }finally{await Promise.all([first.end(),second.end()]);}
  });
  await t.test('a revision queues one job and preserves a receipt without restoring preview access',async()=>{
    const n=await order('8200','one');await stage(n,'Revision A');
    const r=await send(api,{action:'admin_transition',site_id:n,status:'customer_review'},'admin'),key=new URL(r.body.review_url).searchParams.get('key');
    const revision={action:'review_revision',site_id:n,key,detail:'見出しの文章を変更してください。'};
    assert.equal((await send(access,revision)).status,200);assert.equal((await send(access,revision)).status,409);
    const jobs=await sql.query("select count(*)::int as n from public.website_jobs where site_id=$1 and status='queued'",[n]);assert.equal(jobs.rows[0].n,1);
    assert.equal((await send(access,{action:'review_approve',site_id:n,key})).status,409);
    assert.equal((await view(n,key)).status,403);
    const receipt=await send(access,{action:'review_load',site_id:n,key});
    assert.equal(receipt.status,200);
    assert.ok(receipt.body.revision_received_at);
    assert.equal(receipt.body.site,undefined);
    assert.equal((await send(access,{action:'review_load',site_id:'8101',key})).status,403);
  });
  await t.test('tenant preview tokens and unapproved publish requests cannot select another tenant',async()=>{
    const n=await order('8201','one');await stage(n,'Other tenant');
    const r=await send(api,{action:'admin_transition',site_id:n,status:'customer_review'},'admin'),key=new URL(r.body.review_url).searchParams.get('key');
    assert.equal((await view('8200',key)).status,403);
    assert.equal((await view(n,key,'../active.json')).status,403);
    const loaded=await send(access,{action:'review_load',site_id:n,key});
    assert.equal(loaded.status,200);assert.ok(!JSON.stringify(loaded.body).includes('token_hash'));assert.ok(!JSON.stringify(loaded.body).includes('repo_full_name'));
    assert.equal((await send(access,{action:'admin_publish_site',site_id:n,key,approved:true},'stranger')).status,403);
    assert.equal((await send(api,{action:'admin_publish_site',site_id:n,approved:true},'admin')).status,409);
  });
  await t.test('the next source branch starts from the active restored commit, rather than a stale GitHub branch',async()=>{
    const n='8100';
    const active=(await sql.query('select active_release from public.website_hosting_sites where site_id=$1',[n])).rows[0].active_release;
    await sql.query('update public.website_hosting_releases set source_commit=$1 where site_id=$2 and release_id=$3',['c'.repeat(40),n,active]);
    const calls=[];
    const h=await edgeHarness({slug:'_shared/hosting-service.ts',admin,bucket:raw,users,env:{...env,GITHUB_PAGES_TOKEN:'SYNTHETIC_SOURCE_TOKEN'},fetcher:async(url,options)=>{
      calls.push({url,options});return Response.json({ref:'fixture'},{status:201});
    }});
    const branch=await h.module.namespace.beginHostingSourceBranch(admin,{site_id:n,repo_full_name:'sho-support/site-'+n});
    assert.match(branch,/^sho-review-[a-f0-9-]{36}$/);assert.equal(calls.length,1);
    assert.equal(calls[0].url,'https://api.github.com/repos/sho-support/site-8100/git/refs');
    assert.equal(JSON.parse(calls[0].options.body).sha,'c'.repeat(40));
  });
  await t.test('revoking the original administrator leaves recovery available to another current administrator',async()=>{
    const n=await order('8300','one'),release=await stage(n,'Administrator revocation');
    const review=await send(api,{action:'admin_transition',site_id:n,status:'customer_review'},'admin');
    const key=new URL(review.body.review_url).searchParams.get('key');
    assert.equal((await send(access,{action:'review_approve',site_id:n,key})).status,200);
    const operation=crypto.randomUUID();
    await rpc('claim',{p_actor:ADMIN,p_site:n,p_operation:operation,p_kind:'publish',p_release:release,p_base:null});
    await sql.query('insert into public.website_admins(user_id) values($1)',[STRANGER]);
    await sql.exec('reset role');
    await sql.query('delete from public.website_admins where user_id=$1',[ADMIN]);
    await sql.exec('set role service_role');
    const request={action:'admin_reconcile_publication',site_id:n,operation_id:operation};
    assert.equal((await send(access,request,'admin')).status,403);
    const recovered=await send(access,request,'stranger');assert.equal(recovered.status,200);assert.equal(recovered.body.state,'fenced');
    assert.equal((await sql.query('select actor_id from public.website_hosting_operations where operation_id=$1',[operation])).rows[0].actor_id,ADMIN);
    assert.equal((await sql.query("select actor_user_id from public.website_activity where site_id=$1 and action='publication_reconciled'",[n])).rows[0].actor_user_id,null);
    await sql.query('insert into public.website_admins(user_id) values($1)',[ADMIN]);
  });
  assert.equal(access.requests.length+api.requests.length+preview.requests.length+intake.requests.length,0,'No HTTP request may leave the local fixture');
});

test('all live-helper snapshots block Pages, domain and merge mutations when Cloudflare is enabled',async()=>{
  for(const slug of ['website-api','website-customer-access','website-worker','website-preview']){
    const h=await edgeHarness({slug:slug+'/_shared/website.ts',admin:{},legacyHelper:true,env:{WEBSITE_CUSTOMER_HOSTING:'cloudflare-r2'}});
    for(const fn of ['setGithubPagesSource','setGithubPagesDomain','publishApprovedStagedBranch'])if(h.module.namespace[fn]){
      await assert.rejects(h.module.namespace[fn]('sho-support/site-1000','main',null),/disabled/);
    }
    assert.equal(h.requests.length,0);
  }
});
