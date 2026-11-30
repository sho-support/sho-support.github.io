// Actual HTML rendering; authentication, DB, LINE and hosting are isolated browser mocks.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {mkdirSync}=require('node:fs');
const {join}=require('node:path');
const base='http://127.0.0.1:8765/',widths=[320,360,390,430,768,1366];
const a='a'.repeat(32),b='b'.repeat(32),op='11111111-1111-4111-8111-111111111111';
const formal='https://s8100.customer-sites.example/';
const previewKey='r'.repeat(40),updateKey='m'.repeat(40),receivedAt='2026-11-30T16:15:00Z';
const client=recovery=>`
 const a=${JSON.stringify(a)},b=${JSON.stringify(b)};
 const detail={site:{site_id:'8100',site_name:'ホームページ公開・復元の確認用サイト',status:'${recovery?'customer_review':'private'}',public_url:${JSON.stringify(formal)},preview_url:'',current_note:'確認用の仮データ',updated_at:'2026-11-12T01:00:00Z'},intake:{payload:{fields:{build_plan:'one'}}},activity:[],jobs:[],updates:[],reviewIssues:[],hosting:{provider:'cloudflare-r2',status:'${recovery?'unpublished':'private'}',public_url:${JSON.stringify(formal)},active_release:${recovery?'null':'a'},active_publication_id:${JSON.stringify(op)},active_operation_id:${recovery?JSON.stringify(op):'null'},releases:${recovery?'[]':"[{release_id:a,published_at:'2026-11-12T01:00:00Z'},{release_id:b,published_at:'2026-11-11T01:00:00Z'}]"}}};
 window.__hostingActions=[];
 export async function requireWebsiteSession(){return {user:{id:'synthetic-admin'}};}
 export async function websiteApi(action,payload={}){
  if(action==='list_sites')return {admin:true,sites:[structuredClone(detail.site)]};
  if(action==='load_site')return structuredClone(detail);
  if(action==='admin_resource_usage')return {resources:{limits:{ai_enabled:false,upload_enabled:true,ai_month_micro_usd:10000000,upload_bucket_bytes:800000000,upload_site_bytes:400000000,pricing_checked_on:'2026-11-12'},ai_month_micro_usd:1250000,ai_uncertain_calls:1,upload_reserved_bytes:14000000,site_upload_reserved_bytes:7000000}};
  window.__hostingActions.push({action,payload});
  if(action==='admin_rollback_site'){detail.site.status='live';detail.hosting.status='live';detail.hosting.active_release=payload.release_id;}
  else if(action==='admin_reconcile_publication'){detail.hosting.active_operation_id=null;detail.hosting.status='private';}
  else if(action!=='admin_resend_publication')throw new Error('Unexpected mocked action '+action);
  return {ok:true,status:detail.site.status,public_url:detail.site.public_url};
 }
 export const websiteSupabase={functions:{invoke:async()=>{throw new Error('Unexpected legacy function invocation');}},storage:{from:()=>({uploadToSignedUrl:async()=>({error:null})})}};
`;
// Validate both generated ESM fixture variants before starting any browser.
for(const recovery of [false,true])new Function(client(recovery).replace(/\bexport\s+/g,''));
async function inlineScreenshot(page,label,width){
 if(process.env.QA_INLINE_SCREENSHOTS!=='true'||![320,390,1366].includes(width))return;
 const data=(await page.screenshot({type:'jpeg',quality:45,fullPage:true})).toString('base64');
 const total=Math.ceil(data.length/8000);
 for(let i=0;i<total;i++)console.log('SHO_UI_IMAGE '+label+'-'+width+' '+i+'/'+total+' '+data.slice(i*8000,(i+1)*8000));
}
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.QA_CHROMIUM_EXECUTABLE?{executablePath:process.env.QA_CHROMIUM_EXECUTABLE}:{})});let checks=0;
 const check=(value,label)=>{assert.ok(value,label);checks++;};
 try{
  for(const width of widths){
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
   const external=[],errors=[];
   let revisionReceived=false,revisionSends=0,uploadTickets=0;
   const updateSends=[];
   const updateAllowance=()=>({remaining:updateSends.length?7:8,limit:8,period:'paid_first_month',period_end:'2031-01-02T03:57:00Z',
    latest:updateSends.length?{id:42,status:'pending_sho',received_at:receivedAt}:null});
   await context.route('**/*',async route=>{
    const request=route.request(),url=request.url();
    if(url===base+'website-client.js')return route.fulfill({status:200,contentType:'text/javascript',body:client(false)});
    if(url.startsWith(base)||url.startsWith('data:'))return route.continue();
    if(url==='https://tyhymvgjkoebetyypspj.supabase.co/functions/v1/website-customer-access'){
     if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'content-type'}});
     const body=request.postDataJSON();assert.equal(body.site_id,'8100');
     const json=data=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
     if(body.key===previewKey){
      if(body.action==='review_revision'){
       revisionSends++;revisionReceived=true;
       assert.equal(body.release_id,a);
       assert.equal(body.detail,'トップの案内文を変更してください。');
       return route.abort('connectionreset');
      }
      assert.equal(body.action,'review_load');
      return json(revisionReceived?{ok:true,revision_received_at:receivedAt}:{ok:true,release_id:a,site:{site_id:'8100',site_name:'制作確認用サイト',status:'customer_review'}});
     }
     if(body.key===updateKey){
      if(body.action==='update_status')return json({ok:true,site:{site_name:'制作確認用サイト',status:'live'},analytics_available:false,update_allowance:updateAllowance()});
      if(body.action==='signed_upload'){
       uploadTickets++;
       return json({path:'8100/secure-intake/gallery_photos/sample.png',token:'synthetic'});
      }
      assert.equal(body.action,'request_update');
      updateSends.push(body);
      if(updateSends.length===1)return route.abort('connectionreset');
      assert.deepEqual(body,updateSends[0]);
      return json({ok:true,request_id:42,category:'free_monthly',update_allowance:updateAllowance()});
     }
     assert.equal(body.action,'review_load');
     return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({ok:true,site:{site_id:'8100',site_name:'公開済みの確認用サイト',status:'live',public_url:formal,preview_url:formal},update_url:base+'website-update.html?id=8100&key='+'k'.repeat(40)})});
    }
    external.push(url);return route.abort();
   });
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
   await page.goto(base+'admin/index.html?site=8100',{waitUntil:'domcontentloaded'});
   try{await page.locator('#restorePublication').waitFor({state:'visible',timeout:10000});}
   catch(e){if(process.env.QA_SCREENSHOTS_DIR){mkdirSync(process.env.QA_SCREENSHOTS_DIR,{recursive:true});await page.screenshot({path:join(process.env.QA_SCREENSHOTS_DIR,'hosting-error-'+width+'.png'),fullPage:true});}throw new Error('Admin fixture did not render; page errors='+errors.join('; ')+'; body='+(await page.locator('body').innerText()).slice(0,1500),{cause:e});}
   const layout=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth+1,
    clipped:[...document.querySelectorAll('header a,header .brand,button,select,textarea,input')].filter(e=>e.getClientRects().length&&!e.closest('[hidden]')&&!e.closest('.tabs')).filter(e=>{const r=e.getBoundingClientRect();return r.left< -1||r.right>innerWidth+1;}).map(e=>e.id||e.textContent.trim())}));
   check(!layout.overflow,'No page overflow at '+width);check(!layout.clipped.length,'Visible controls fit at '+width+': '+layout.clipped.join(','));
   await page.locator('.resource-panel > summary').click();await page.locator('#loadResourceUsage').click();await page.waitForFunction(()=>document.getElementById('resourceUsage').textContent.includes('$1.25'));
   check((await page.locator('#resourceUsage').innerText()).includes('AI制作：停止中'),'Paused AI and conservative usage are shown');
   check((await page.locator('#resourceUsage').innerText()).includes('確認待ちのAI呼び出し：1件'),'Unknown requests stay visible');
   check((await page.locator('#resourceUsage').innerText()).includes('14.0MB / 800.0MB'),'Reserved image capacity is labelled separately from a bill');
   check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Resource usage fits at '+width);
   check((await page.locator('#restoreRelease option').count())===2,'Only server-provided published releases are offered');
   if(process.env.QA_SCREENSHOTS_DIR){mkdirSync(process.env.QA_SCREENSHOTS_DIR,{recursive:true});await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await page.screenshot({path:join(process.env.QA_SCREENSHOTS_DIR,'hosting-admin-'+width+'.png'),fullPage:true});}
   await inlineScreenshot(page,'hosting-admin',width);
   await page.locator('#restoreRelease').selectOption(b);await page.locator('#restorePublication').click();
   await page.waitForFunction(()=>window.__hostingActions.some(x=>x.action==='admin_rollback_site'));
   const restored=await page.evaluate(()=>window.__hostingActions.find(x=>x.action==='admin_rollback_site'));
   check(restored.payload.site_id==='8100'&&restored.payload.release_id===b,'Restore sends the exact selected site/release');
   check((await page.getByRole('link',{name:formal,exact:true}).getAttribute('href'))===formal,'Restore keeps the formal URL');
   await page.locator('#resendPublicationNotice').click();
   await page.waitForFunction(()=>window.__hostingActions.some(x=>x.action==='admin_resend_publication'));
   check(true,'Notice retry uses its own operation');
   await page.goto(base+'website-customer-review.html?id=8100&prod=1&key='+'k'.repeat(40),{waitUntil:'domcontentloaded'});
   const update=page.getByRole('link',{name:'更新・管理画面を開く',exact:true});await update.waitFor({state:'visible'});
   check(new URL(await update.getAttribute('href')).searchParams.get('key')==='k'.repeat(40),'Published customer review links to the authenticated update page');
   check((await page.locator('#reviewIntro').textContent()).includes('今後の更新依頼'),'The published screen explains its current actions');
   check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Published review has no overflow at '+width);
   if(process.env.QA_SCREENSHOTS_DIR)await page.screenshot({path:join(process.env.QA_SCREENSHOTS_DIR,'hosting-review-'+width+'.png'),fullPage:true});
   await inlineScreenshot(page,'hosting-review',width);
   const reviewUrl=base+'website-customer-review.html?id=8100&prod=1&key='+previewKey;
   await page.goto(reviewUrl,{waitUntil:'domcontentloaded'});
   await page.getByRole('button',{name:'修正を依頼する'}).click();
   await page.getByRole('button',{name:'修正内容を送信'}).click();
   check((await page.locator('#revisionStatus').textContent()).includes('入力してください'),'Empty note is explained beside the input');
   await page.getByLabel('修正してほしい内容').fill('トップの案内文を変更してください。');
   await page.getByRole('button',{name:'修正内容を送信'}).click();
   await page.getByRole('heading',{name:'修正依頼を受け付けました'}).waitFor();
   check(revisionSends===1,'A lost response recovers the receipt without a second mutation');
   await page.reload({waitUntil:'domcontentloaded'});
   await page.locator('#revisionReceivedAt').waitFor({state:'visible'});
   check((await page.locator('#revisionReceivedAt').textContent()).includes('日本時間'),'The same private link keeps the timestamp after reload');
   check(await page.locator('#approve,#sendRevision').count()===0,'A saved revision receipt has no controls for the previous proposal');
   await page.goto(base+'website-update.html?id=8100&key='+updateKey,{waitUntil:'domcontentloaded'});
   await page.getByText('更新枠 残り 8 / 8 回',{exact:true}).waitFor();
   check((await page.locator('#account').textContent()).includes('初月の更新枠'),'Paid first month has its own expiry label');
   await page.locator('#detail').fill('写真を1枚差し替えてください。');
   await page.locator('#photos').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=','base64')});
   check((await page.locator('#photoCount').textContent())==='1枚を選択中','The selected photo count is displayed in Japanese');
   await page.locator('#send').click();
   await page.waitForFunction(()=>document.getElementById('result').textContent.includes('入力は残っています'));
   check((await page.locator('#detail').inputValue())==='写真を1枚差し替えてください。','A lost response preserves text');
   await page.locator('#send').click();
   await page.getByText('更新枠 残り 7 / 8 回',{exact:true}).waitFor();
   check(updateSends.length===2&&uploadTickets===1,'Retry reuses one request identifier and its uploaded photo');
   check((await page.locator('#recentSummary').textContent()).includes('受付 #42'),'The received request is visible after sending');
   check((await page.locator('#detail').inputValue())==='','The next update starts with a clean form');
   check((await page.locator('#photoCount').textContent())==='未選択','The photo status resets for the next update');
   check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Update form has no overflow at '+width);
   if(process.env.QA_SCREENSHOTS_DIR)await page.screenshot({path:join(process.env.QA_SCREENSHOTS_DIR,'hosting-update-'+width+'.png'),fullPage:true});
   check(!errors.length,'No JavaScript page errors: '+errors.join(';'));
   check(external.every(url=>url==='https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js'),'No real external service request');
   await context.close();
  }
  const context=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:'block'});
  await context.route('**/*',route=>route.request().url()===base+'website-client.js'?route.fulfill({status:200,contentType:'text/javascript',body:client(true)}):route.request().url().startsWith(base)?route.continue():route.abort());
  const page=await context.newPage();page.on('dialog',d=>d.accept());
  await page.goto(base+'admin/index.html?site=8100',{waitUntil:'domcontentloaded'});await page.locator('#recoverPublication').waitFor();
  check(await page.locator('#restorePublication').count()===0,'An unknown publication hides new publish/restore controls');
  await page.locator('#recoverPublication').click();await page.waitForFunction(()=>window.__hostingActions.some(x=>x.action==='admin_reconcile_publication'));
  const recovered=await page.evaluate(()=>window.__hostingActions[0]);check(recovered.payload.operation_id===op,'Recovery uses the persisted operation ID');
  await context.close();
  console.log('HOSTING UI PASS; widths=6; assertions='+checks+'; external_writes=0');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
