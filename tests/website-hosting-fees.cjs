// Isolated screen tests. All identities, banking data and submissions are synthetic.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {mkdirSync,readFileSync,writeFileSync}=require('node:fs');
const {join}=require('node:path');
const base='http://127.0.0.1:8765/',widths=[320,360,390,430,768,1366];

async function downloadedImage(page, button, filename) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', {name: button}).click();
  const download = await pending;
  assert.equal(download.suggestedFilename(), filename);
  return readFileSync(await download.path());
}

async function checkShareImages(page, check, outputDir) {
  await page.addInitScript(() => {
    window.drawnPriceLabels = [];
    const draw = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      window.drawnPriceLabels.push(text);
      draw.call(this, text, ...args);
    };
  });
  await page.goto(base+'website-support.html');
  const entry = page.getByRole('link', {name: 'ホームページを無料で試作 →'});
  check(await entry.isVisible(), 'The sales page links to the free trial');
  await page.locator('#priceThumb').waitFor();
  check(await page.locator('.calendar-shot img').evaluate(img=>img.naturalWidth===360),'Demo screenshot loaded');
  await page.click('#showSheet');
  check(await page.locator('#sheetDialog').isVisible(),'Price sheet can be enlarged');
  await page.click('#sheetDialog button');
  const prices = await downloadedImage(page, '料金表を画像で保存', 'sho-website-prices.png');
  const labels = await page.evaluate(() => window.drawnPriceLabels);
  check(labels.includes('1,980円')&&labels.includes('4,980円'),'Both one-time calendar prices are printed');
  check(prices.equals(Buffer.from((await page.locator('#priceThumb').getAttribute('src')).split(',')[1],'base64')),'Preview and download match exactly');
  check(['¥15,000〜', '¥22,000〜', '¥30,000〜', '6,000円 / 年', '9,000円', '¥7,000 / 月'].every(label => labels.includes(label)), 'The price image includes the fixed standard restoration amount');
  check(labels.join('').includes('公開終了から90日以内'), 'Price image states the restoration deadline from end of publication');
  check(labels.join('').includes('復元作業料 3,000円'), 'The price image itemizes the restoration work');
  check(prices.subarray(1, 4).toString() === 'PNG' && prices.readUInt32BE(16) === 900, 'The price sheet downloads as a readable PNG');

  await page.goto(base+'website-template-preview.html?style=cafe');
  check(await page.locator('#trialControls').isHidden() && (await page.title()).startsWith('CAFE'), 'Existing template samples keep their selected design');
  const requests = [];
  page.on('request', request => requests.push(request));
  await page.goto(base+'website-template-preview.html?trial=1');
  check(await page.locator('#trialStyle option').count() === 10, 'The trial offers ten existing designs');
  await page.getByLabel('デザイン').selectOption('cyber');
  check(await page.locator('body').getAttribute('data-theme') === 'cyber', 'The selected design is applied');
  const name = '<img src=x>';
  await page.getByLabel('バンド名・サイト名').fill(name);
  await page.getByLabel('紹介文').fill('仙台から届けるロック。'.repeat(10));
  check(await page.locator('#heroTitle').textContent() === name && await page.locator('#heroTitle img').count() === 0, 'User text is displayed literally');
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+3), 'The trial fits the viewport with long input');

  const photo = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    context.fillStyle = '#d14f79';
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL().split(',')[1];
  });
  await page.locator('#trialPhoto').setInputFiles({name: 'sample.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64')});
  await page.locator('#heroPhoto img').waitFor();
  const image = await downloadedImage(page, 'トップの試作画像を保存', 'sho-website-trial.png');
  check(image.subarray(1, 4).toString() === 'PNG' && image.readUInt32BE(16) === 900, 'The editable trial downloads as a PNG');
  const photoPixel = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    context.drawImage(image, -image.width / 2, -(image.height - 220));
    return Array.from(context.getImageData(0, 0, 1, 1).data);
  }, image.toString('base64'));
  check(photoPixel.join(',') === '209,79,121,255', 'The downloaded image contains the selected local photograph');
  await page.getByRole('button', {name: '写真を外す'}).click();
  check(await page.locator('#heroPhoto img').count() === 0, 'The local photograph can be removed');
  if (outputDir) {
    await page.getByLabel('デザイン').selectOption('rock');
    await page.getByLabel('バンド名・サイト名').fill('MIDNIGHT PARADE');
    await page.getByLabel('紹介文').fill('仙台を拠点に活動する架空のロックバンドです。');
    const sample = await downloadedImage(page, 'トップの試作画像を保存', 'sho-website-trial.png');
    mkdirSync(outputDir, {recursive: true});
    writeFileSync(join(outputDir, 'sho-website-trial-example.png'), sample);
    writeFileSync(join(outputDir, 'sho-website-prices-example.png'), prices);
  }
  check(requests.every(request => /^(?:data:|blob:)/.test(request.url()) || (request.url().startsWith(base) && request.method() === 'GET')), 'The trial makes no uploads or third-party requests');
}

(async()=>{
 const {DEFAULT_TERMS}=await import('../supabase/functions/_shared/commercial-setup.mjs');
 const browser=await chromium.launch({headless:true});let checks=0;
 const check=(v,m)=>{assert.ok(v,m);checks++;};
 try{for(const width of widths){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
  const previousApproval=width===1366;
  const customDraft=width===768;
  const oldDataTerms='制作・運営に必要な範囲で指定事業者へ処理を委託します。満了後30日の確認期間後、法令上必要な取引記録を除き順次削除します。バックアップは保持世代の期限で削除します。';
  const savedTerms={...DEFAULT_TERMS,cancellation:customDraft?'販売者が編集したキャンセル条件の画面試験です。':DEFAULT_TERMS.cancellation,data:customDraft?'販売者が編集したデータ保管条件の画面試験です。':oldDataTerms};
  await context.addInitScript(({terms,savedTerms,previousApproval})=>{
   if(location.origin!=='http://127.0.0.1:8765')return;
   localStorage.setItem('sho_web_order_v3',JSON.stringify({plan:'one',update:'none',template:'',domain:false}));
   window.__settingsCalls=[];let saved={terms:savedTerms,enable:previousApproval};
   window.__mockSales=async body=>{
    window.__settingsCalls.push(body);
    if(body.action==='admin_list_orders')return{data:{orders:[{order_code:'9000001001',status:'pending_payment',plan:'one',amount_from:15000,line_user_id:'U_SYNTHETIC_TEST',selections:{qa_purpose:'line_connection_acceptance_only'}}]}};
    if(body.action==='admin_bank_settings')return{data:{message:''}};
    if(body.action==='status')return{data:{ok:true,line_test:{order_code:'9000001001',line_linked:false,real_order:false,open_line_url:'https://line.me/R/oaMessage/%40144dlsxp/?'+encodeURIComponent('【HP販売 接続テスト】実注文ではありません。')},configuration:{seller_saved:true,test_bank_saved:true,hosting_schema_installed:false,hosting_mode_enabled:false,production_storage_configured:false,stable_domain_configured:false,backup_attested:false,commercial_policy_approved:false,production_bank_saved:false},order_to_delivery_live_test_verified:false}};
    if(body.action==='line_check')return{data:{ok:true,line:{credential_valid:true,official_account_matches:true,webhook_configured:true,webhook_active:true,signed_empty_webhook_verified:true,real_message_receipt_verified:false,real_messages_sent:0}}};
    if(body.action==='admin_get_sales_settings')return{data:{ok:true,seller:saved.seller||{},bank_message:saved.bank_message||'',backup:{reference:saved.backup_reference||''},policy:{terms:saved.terms,enabled:saved.enable},default_terms:terms}};
    if(body.action==='admin_commercial_policy_status')return{data:{ready:false,reason:'公開基盤の切り替え前です。'}};
    if(body.action==='admin_save_sales_settings'){saved=body;return{data:{ok:true,enabled:body.enable}};}
    throw Error('Unexpected setup mock request');
   };
  },{terms:DEFAULT_TERMS,savedTerms,previousApproval});
  await context.route('**/*',route=>{
   const url=route.request().url();
   if(url===base+'website-client.js')return route.fulfill({status:200,contentType:'text/javascript',body:"export async function requireWebsiteSession(){return true;}export async function websiteApi(){throw Error('Receipt tests cannot invoke production APIs');}export const websiteSupabase={functions:{invoke:async(name,{body})=>window.__mockSales(body)}};"});
   return url.startsWith(base)||url.startsWith('data:')?route.continue():route.abort();
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  for(const name of ['website-support','website-create','band-homepage','website-order','website-order-confirm','website-faq','website-legal','website-terms','website-payment']){
   await page.goto(base+name+'.html',{waitUntil:'domcontentloaded'});
   const fee=page.locator('.hosting-fee');check(await fee.isVisible(),'Hosting fee visible '+name+' '+width);
   const summary=fee.locator('summary');
   const initial=await fee.innerText();
   check(initial.includes('6,000円／年（税込・年払い）')&&initial.includes('自動更新・自動課金はありません')&&initial.includes('制作元の広告')&&!initial.includes('公開終了から90日以内'),'Pricing essentials remain visible before expansion');
   if(width===360&&name==='website-support'){
    const jpg=(await fee.screenshot({type:'jpeg',quality:85})).toString('base64').match(/.{1,4000}/g);
    jpg.forEach((data,i)=>console.log('SHO_UI_IMAGE fee-mobile '+i+'/'+jpg.length+' '+data));
   }
   await summary.click();
   const text=await fee.innerText();check(text.includes('6,000円／年（税込・年払い）')&&text.includes('月払いではありません'),'Annual billing unambiguous');
   check(text.includes('自動更新・自動課金はありません'),'Renewal requires opt-in');
   check(text.includes('公開終了から90日以内')&&text.includes('復元作業料 3,000円＝合計 9,000円（税込）'),'Fixed restoration is disclosed before applying');
   check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+3),'No horizontal overflow '+name+' '+width);
  }
  await page.goto(base+'website-order-confirm.html',{waitUntil:'domcontentloaded'});
  check((await page.locator('#amount').innerText()).includes('15,000'),'Renewal fee is not added to the initial amount');
  check((await page.locator('label:has(#termsCheck)').innerText()).includes('年6,000円'),'Consent includes renewal cost');
  const notice=await page.locator('.notice').first().innerText();
  check(notice.includes('振込前のキャンセルは無料')&&notice.includes('承認した内容を公開または納品した後'),'Application shows when cancellation is free and when the no-refund rule starts');
  check(await page.getByRole('link',{name:'キャンセル・返金条件'}).getAttribute('href')==='website-legal.html#cancellation','Refund and cancellation details are available before applying');
  await page.goto(base+'website-legal.html#cancellation',{waitUntil:'domcontentloaded'});
  const disclosure=await page.locator('[data-cancellation-terms]').textContent();
  check(disclosure.includes('残額を返金')&&disclosure.includes('法令上の権利'),'The disclosure includes early termination and legal remedies');
  if(width===320||width===1366)await checkShareImages(page,check,width===320?process.env.QA_SCREENSHOTS_DIR:undefined);
  await page.goto(base+'admin/sales-settings.html',{waitUntil:'domcontentloaded'});await page.locator('#salesForm').waitFor();
  check((await page.locator('#restorationTerms').innerText()).includes('合計 9,000円（税込）'),'The owner can review the restoration price');
  const expectedData=previousApproval||customDraft?savedTerms.data:DEFAULT_TERMS.data;
  check(await page.locator('#term_data').inputValue()===expectedData,'Only the unapproved standard data draft changes');
  const expectedCancellation=previousApproval||customDraft?savedTerms.cancellation:disclosure;
  check(await page.locator('#term_cancellation').inputValue()===expectedCancellation,'Only an unapproved standard draft is updated to match the disclosure');
  if(previousApproval){
   check((await page.locator('#saveDraft').innerText()).includes('見積りを停止'),'The active policy labels the effect of a draft save');
   page.once('dialog',dialog=>dialog.dismiss());
   await page.locator('#saveDraft').click();
   check(await page.evaluate(()=>window.__settingsCalls.every(x=>x.action!=='admin_save_sales_settings')),'Closing the confirmation leaves approved sales untouched');
   page.once('dialog',dialog=>dialog.accept());
  }
  await page.locator('#saveDraft').click();await page.waitForFunction(()=>document.querySelector('#saveResult').textContent.includes('下書きを保存'));
  const savedDraft=await page.evaluate(()=>window.__settingsCalls.find(x=>x.action==='admin_save_sales_settings'));
  check(savedDraft.enable===false&&savedDraft.terms.cancellation===expectedCancellation,'Saving the draft keeps the reviewed cancellation text without activating sales');
  check(savedDraft.terms.data===expectedData,'Saving preserves the reviewed retention terms');
  await page.locator('#enablePolicy').click();check((await page.locator('#saveResult').innerText()).includes('3つの確認'),'Explicit attestations required beside the save button');
  await page.locator('#replaceBank').click();
  for(const [idx,value] of ['画面試験銀行','試験支店','普通','1234567','シケン'].entries())await page.locator('#bankFields input').nth(idx).fill(value);
  for(const [id,value]of Object.entries({legal_name:'画面試験事業者',address:'検証県検証市検証区1-2-3',phone:'000-1234-5678',contact:'qa@example.test',backup_reference:'画面試験のみの確認記録20261113'}))await page.locator('#'+id).fill(value);
  for(const id of ['confirm_terms','confirm_disclosure','confirm_backup'])await page.locator('#'+id).check();
  await page.locator('#phone').fill('000-1234-1234');
  check(await page.locator('#confirm_terms').isChecked()&&!(await page.locator('#confirm_disclosure').isChecked()),'Changing the phone requires a new identity check without clearing other attestations');
  await page.locator('#confirm_disclosure').check();
  await page.locator('#enablePolicy').click();await page.waitForFunction(()=>document.querySelector('#saveResult').textContent.includes('確認した販売条件を保存'));
  check(await page.locator('.tick input:checked').count()===0,'A later change starts with fresh attestations');
  check(await page.evaluate(()=>window.__settingsCalls.filter(x=>x.action==='admin_save_sales_settings').length===2),'Only deliberate draft and approval saves');
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+3),'Setup form fits '+width);
  check(errors.length===0,'No script failures: '+errors.join(';'));
  if(process.env.QA_SCREENSHOTS_DIR){mkdirSync(process.env.QA_SCREENSHOTS_DIR,{recursive:true});await page.screenshot({path:join(process.env.QA_SCREENSHOTS_DIR,'sales-setup-'+width+'.png'),fullPage:true});await page.goto(base+'website-order-confirm.html');await page.screenshot({path:join(process.env.QA_SCREENSHOTS_DIR,'annual-hosting-confirm-'+width+'.png'),fullPage:true});}
  await page.goto(base+'admin/readiness.html',{waitUntil:'domcontentloaded'});await page.locator('#privateChecks').waitFor();
  check((await page.locator('#launchTasks').innerText()).includes('本番の振込先')&&await page.locator('#launchTasks li').count()>0,'Readiness shows unresolved actions');
  check(await page.locator('#launchTasks a').first().getAttribute('href')==='sales-settings.html','Missing details open the protected settings page');
  check((await page.locator('#journeyStatus').innerText()).includes('未確認'),'Configuration cannot claim completed order-to-delivery testing');
  check(await page.locator('#lineFixture').isVisible(),'Owner can start the isolated LINE acceptance test');
  check(new URL(await page.locator('#openLineFixture').getAttribute('href')).origin==='https://line.me','Fixture opens only the official LINE link');
  check((await page.locator('#lineFixture').innerText()).includes('実注文・契約・請求・サイト公開は発生しません'),'Fixture cannot be confused with a real purchase');
  check((await page.locator('#configuration').innerText()).includes('本番用の公開ストレージ設定'),'Production storage blocker is visible');
  check((await page.locator('#configuration').innerText()).includes('未確認'),'Missing configuration stays visible');
  await page.locator('#checkLine').click();await page.waitForFunction(()=>document.querySelector('#lineResults').children.length===6);
  check((await page.locator('#status').innerText()).includes('実際の問い合わせ・納品通知'),'Signed empty webhook cannot claim real message delivery');
  check(await page.locator('#lineResults div').filter({hasText:'実際の問い合わせの受信'}).locator('dd').innerText()==='未確認','Real message receipt remains explicitly unverified');
  check(await page.evaluate(()=>window.__settingsCalls.filter(x=>x.action==='line_check').length===1),'One explicit LINE inspection only');
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+3),'Readiness page fits '+width);
  check(errors.length===0,'No readiness script failures: '+errors.join(';'));
  if(process.env.QA_SCREENSHOTS_DIR)await page.screenshot({path:join(process.env.QA_SCREENSHOTS_DIR,'sales-readiness-'+width+'.png'),fullPage:true});
  await page.goto(base+'admin/orders.html',{waitUntil:'domcontentloaded'});await page.locator('[data-line-test]').waitFor();
  await page.locator('[data-line-test] > summary').click();
  check((await page.locator('[data-line-test]').innerText()).includes('テスト専用'),'Receipt fixture is visibly separate from real orders');
  check((await page.locator('[data-line-test]').innerText()).includes('実際の注文・契約・請求・制作・公開は発生しません'),'Test order explains its limits');
  check(await page.locator('[data-line-test] [data-quote],[data-line-test] [data-activate],[data-line-test] [data-resend],[data-line-test] [data-accept-contract]').count()===0,'Test fixture has no commercial action buttons');
  check(await page.locator('#nLine').innerText()==='0'&&await page.locator('#nPay').innerText()==='0'&&await page.locator('#nDone').innerText()==='0','Test fixture is excluded from real order counts');
  check(await page.locator('[data-line-test] a').getAttribute('href')==='readiness.html','Test fixture links back to its receipt test');
  check(await page.locator('[data-line-test] a').evaluate(el=>el.getBoundingClientRect().height>=44),'Receipt test link keeps a comfortable mobile touch target');
  await page.locator('#orderSearch').fill('9999');
  check(await page.locator('[data-line-test]').isHidden(),'Order search handles the LINE test fixture without a site ID');
  check((await page.locator('#visibleCount').innerText()).includes('0件の注文'),'Search count distinguishes business orders from the fixture');
  await page.locator('#orderSearch').fill('9000001001');
  check((await page.locator('#visibleCount').innerText()).includes('LINEテスト1件'),'The fixture remains findable by its own order number');
  check(await page.locator('#bankMessage').count()===0,'The sales preparation screen is the single place to enter a bank account');
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+3),'Test order fits '+width);
  check(errors.length===0,'No test-order script failures: '+errors.join(';'));
  if(process.env.QA_SCREENSHOTS_DIR)await page.screenshot({path:join(process.env.QA_SCREENSHOTS_DIR,'line-test-order-'+width+'.png'),fullPage:true});
  await context.close();
 }}finally{await browser.close();}
 console.log('HOSTING_FEES_UI_QA_PASS',JSON.stringify({checks,widths,real_notifications:0,real_payments:0}));
})().catch(e=>{console.error('HOSTING_FEES_UI_QA_FAIL',e.stack||e);process.exitCode=1;});
