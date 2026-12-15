// Local browser mocks only. Never sends a real order, LINE message or bank operation.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {mkdirSync}=require('node:fs');
const {join}=require('node:path');
const base='http://127.0.0.1:8765/',widths=[320,360,390,430,768,1366];
const client=ready=>`
 window.__contractCalls=[];
 const order={order_code:'P9100',status:'pending_payment',plan:'one',update_plan:'unlimited',amount_from:15000,line_user_id:'U_SYNTHETIC',line_display_name:'架空のお客様',created_at:'2026-11-12T00:00:00Z',contract_state:null};
 export async function requireWebsiteSession(){return true;}
 export async function websiteApi(){return {};}
 export const websiteSupabase={functions:{invoke:async(name,{body})=>{
  window.__contractCalls.push(body);
  if(body.action==='admin_list_orders')return{data:{orders:[structuredClone(order)]}};
  if(body.action==='admin_bank_settings')return{data:{message:'架空の銀行・支店・口座番号・名義です'}};
  if(body.action==='admin_commercial_policy_status')return{data:{ready:${ready},unpaid_cancellation_ready:${ready},version:'試験用・未公開',hosting:{initial_fee_jpy:0},reason:'販売条件が未承認です。送信できません。'}};
  if(body.action==='admin_resolve_free_url')return{data:{free_url:'https://s9100.contract.example/'}};
  if(body.action==='admin_send_final_quote'){
   order.final_quote_sent_at='2026-11-13T01:00:00Z';order.final_amount=22000;order.quoted_production_amount=body.final_amount;order.final_public_domain='https://s9100.contract.example/';order.contract_state='sent';order.contract_fingerprint='a'.repeat(64);order.quote_request={production_amount:body.final_amount,public_domain:body.public_domain,quote_note:body.quote_note,delivery_terms:body.delivery_terms,delivery_days:body.delivery_days,payment_deadline:body.payment_deadline};
   return{data:{ok:true}};
  }
  if(body.action==='admin_contract_detail')return{data:{payment_notice:order.status==='site_created'?{content:'試験用の電子通知書・実際の入金なし'}:null,contract:{state:order.contract_state,message:'保存済みの正式見積り・契約条件\\n初回合計22,000円\\n<script>window.__injected=true</script>'}}};
  if(body.action==='admin_record_contract_acceptance'){order.contract_state='accepted';order.contract_accepted_at='2026-11-13T01:02:00Z';return{data:{ok:true}};}
  if(body.action==='admin_activate_order'){order.status='site_created';order.site_id='9100';order.site_status='request_waiting';return{data:{ok:true}};}
  if(body.action==='admin_cancel_unpaid_order'&&body.confirm_unpaid===true){order.status='cancelled';return{data:{ok:true}};}
  throw Error('Unexpected contract mock action '+body.action);
 }}};
`;
(async()=>{
 const browser=await chromium.launch({headless:true});let checks=0;
 const check=(v,m)=>{assert.ok(v,m);checks++;};
 try{
  for(const width of widths){
   {
    const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
    const page=await context.newPage();page.setDefaultTimeout(6000);
    page.on('dialog',async d=>d.accept());
    await page.route('**/*',route=>{
     const url=route.request().url();
     if(url===base+'website-client.js')return route.fulfill({contentType:'text/javascript',body:client(true)
       .replace("update_plan:'unlimited'","update_plan:'none'").replace('order.final_amount=22000','order.final_amount=body.final_amount')
       .replace('order.quote_request={','order.quote_request={band_monitor:body.band_monitor,')});
     return url.startsWith(base)?route.continue():route.abort();
    });
    await page.goto(base+'admin/orders.html');
    await page.locator('.order-card > summary').click();
    check(await page.locator('#copyInvite').isDisabled(),'Policy alone never authorizes invites while intake is unknown');
    await page.locator('[data-monitor]').check();
    check(!await page.locator('[data-final-amount]').isVisible(),'No paid amount for invitation');
    await page.locator('[data-delivery-terms]').fill('バンド紹介とライブ情報を掲載する1ページ');
    await page.locator('[data-delivery-days]').fill('14');
    await page.locator('[data-payment-deadline]').fill('2027-01-05');
    await page.locator('[data-quote]').click();
    await page.locator('[data-contract]').waitFor({state:'attached'});
    check(await page.evaluate(()=>window.__contractCalls.some(c=>c.band_monitor&&c.confirm_waiver&&c.final_amount===0)),'Explicit waiver');
    check(!await page.locator('[data-monitor-start]').count(),'No start until accepted');
    await page.locator('.mini-fold:has([data-accept-contract]) > summary').click();
    await page.locator('[data-acceptance-reference]').fill('招待バンドの同意返信 12月16日');
    await page.locator('[data-accept-contract]').click();
    await page.locator('[data-monitor-start]').waitFor();
    check(await page.locator('#nPay').innerText()==='0'&&!await page.locator('[data-payment-form]').count(),'Free order never asks for a bank receipt');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No overflow on monitor');
    await page.locator('[data-monitor-start]').click();
    await page.locator('[data-resend]').waitFor();
    check(!await page.locator('[data-download-payment]').count(),'No receipt for a free order');
    await context.close();
   }
   for(const ready of [false,true]){
    const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),external=[],errors=[],dialogs=[];
    await context.route('**/*',route=>{
     const u=route.request().url();if(u===base+'website-client.js')return route.fulfill({status:200,contentType:'text/javascript',body:client(ready)});
     if(u.startsWith(base)||u.startsWith('data:'))return route.continue();external.push(u);return route.abort();
    });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{dialogs.push(d.message());await d.accept();});
    await page.goto(base+'admin/orders.html',{waitUntil:'domcontentloaded'});
    try{await page.locator('.order-card').waitFor({timeout:10000});}catch(e){throw Error('Contract UI failed to load; errors='+errors.join(';')+'; body='+(await page.locator('body').innerText()).slice(0,1800),{cause:e});}await page.locator('.order-card > summary').click();
    check(await page.locator('[data-activate]').count()===0,'Activation requires recorded customer acceptance');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal overflow at '+width);
    check(await page.locator('header .back').evaluateAll(els=>els.every(e=>e.getBoundingClientRect().width>=e.textContent.trim().length*7)),'Navigation links keep enough width to remain readable');
    check(await page.locator('#nQuote').innerText()==='1'&&await page.locator('#nPay').innerText()==='0','An unsent quotation has its own work queue');
    if(!ready){
     check(await page.locator('[data-quote]').isDisabled(),'Unapproved policy blocks final quotations');
     check((await page.locator('#commercialStatus').innerText()).includes('未承認'),'Blocked reason is visible');
     check(await page.locator('[data-cancel-unpaid]').count()===0,'An older backend does not offer cancellation');
    }else{
     await page.locator('[data-quote]').click();check(dialogs.some(x=>x.includes('納品までの日数')),'Missing delivery date/terms is explained');
     await page.locator('[data-delivery-terms]').fill('1サイト・1ページを制作。全素材受領と入金確認から14日以内に初回案を提出します。');
     await page.locator('[data-delivery-days]').fill('14');
     await page.locator('[data-payment-deadline]').fill('2026-11-20');
     await page.locator('[data-quote]').click();
     await page.waitForFunction(()=>document.querySelector('[data-quote]')?.disabled&&document.querySelector('[data-contract]'));
     check(dialogs.some(x=>x.includes('22,000円（税込')),'Operator confirms the exact itemized initial total');
     check(await page.locator('[data-activate]').count()===0,'Sent quote alone does not enable activation');
     check(await page.locator('#nConsent').innerText()==='1'&&await page.locator('#nPay').innerText()==='0','Sent quote awaits consent before it is counted as awaiting payment');
     check(await page.locator('.order-card').evaluate(el=>el.open),'The active order stays expanded after saving the quotation');
     check(await page.locator('[data-delivery-terms]').inputValue()==='1サイト・1ページを制作。全素材受領と入金確認から14日以内に初回案を提出します。','Frozen delivery terms remain visible');
     check(await page.locator('[data-delivery-days]').inputValue()==='14','Frozen delivery days remain visible');
     check(await page.locator('[data-final-amount]').isDisabled(),'Sent quotation values cannot be edited in the form');
     const fold=page.locator('.mini-fold').filter({has:page.locator('[data-contract]')});await fold.locator('summary').click();
     await page.locator('[data-contract]').click();await page.waitForFunction(()=>document.querySelector('[data-contract-text]').textContent.includes('保存済み'));
     check(await page.evaluate(()=>window.__injected!==true),'Frozen text is displayed without executing HTML');
     await page.locator('[data-accept-contract]').click();check(dialogs.some(x=>x.includes('同意返信のLINE日時')),'Acceptance evidence is required');
     await page.locator('[data-acceptance-reference]').fill('試験のみ：11月13日18時30分・上記見積りへの同意返信');
     await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
     if(process.env.QA_SCREENSHOTS_DIR){mkdirSync(process.env.QA_SCREENSHOTS_DIR,{recursive:true});await page.screenshot({path:join(process.env.QA_SCREENSHOTS_DIR,'contract-orders-'+width+'.png'),fullPage:true});}
     if(process.env.QA_INLINE_SCREENSHOTS==='true'&&[320,390,1366].includes(width)){
      const s=(await page.screenshot({type:'jpeg',quality:50,fullPage:true})).toString('base64'),n=Math.ceil(s.length/8000);
      for(let i=0;i<n;i++)console.log('SHO_UI_IMAGE contract-orders-'+width+' '+i+'/'+n+' '+s.slice(i*8000,(i+1)*8000));
     }
     await page.locator('[data-accept-contract]').click();await page.waitForFunction(()=>document.querySelector('[data-activate]')?.disabled===false);
     check(await page.locator('#nPay').innerText()==='1','Only the accepted quotation enters the payment queue');
     const calls=await page.evaluate(()=>window.__contractCalls);
     check(calls.filter(x=>x.action==='admin_send_final_quote').length===1,'One quote is sent');
     check(calls.filter(x=>x.action==='admin_record_contract_acceptance').length===1,'One exact acceptance is recorded');
     check(calls.find(x=>x.action==='admin_record_contract_acceptance').quote_fingerprint==='a'.repeat(64),'Acknowledgement is bound to the frozen quote hash');
     check(!calls.some(x=>x.action==='admin_activate_order'),'Recording acceptance does not itself confirm bank payment');
     const deposit=page.locator('[data-activate]');
     const feedback=page.locator('[data-payment-feedback]');
     check((await page.locator('.payment-expected').textContent()).includes('22,000円'),'The expected total remains visible while entering the transfer');
     await deposit.click();
     check(await feedback.isVisible()&&(await feedback.textContent()).includes('実際の入金日'),'The actual receipt date is required and explained beside the form');
     await page.locator('[data-received-on]').fill('2026-11-12');
     await deposit.click();
     check((await feedback.textContent()).includes('見積りの送信日より前'),'A transfer before the quote was sent is handled individually');
     await page.locator('[data-received-on]').fill('2026-11-21');
     await deposit.click();
     check((await feedback.textContent()).includes('支払期限を過ぎています'),'A late transfer cannot proceed through ordinary activation');
     await page.locator('[data-received-on]').fill('2026-11-14');
     await page.keyboard.press('Escape');
     const amountInput=page.locator('[data-received-amount]');
     await amountInput.click();
     await amountInput.fill('21999');
     check(await amountInput.inputValue()==='21999','The entered amount stays in the field at '+width+'px');
     await deposit.click();
     check((await feedback.textContent()).includes('見積りの合計が一致しません'),'The operator cannot confirm an incorrect received total');
     check(await page.locator('[data-received-amount]').getAttribute('aria-invalid')==='true','The invalid amount field is identified');
     if(process.env.QA_SCREENSHOTS_DIR&&width===390)await page.locator('[data-payment-form]').screenshot({path:join(process.env.QA_SCREENSHOTS_DIR,'contract-payment-390.png')});
     await amountInput.fill(width===390?'２２，０００':'22,000');
     await page.locator('[data-notice-method]').selectOption('line_download');
     await deposit.click();
     check((await feedback.textContent()).includes('電子交付を別途承諾'),'Digital delivery requires its own consent');
     check(await page.evaluate(()=>!window.__contractCalls.some(x=>x.action==='admin_activate_order')),'Invalid entries never submit a payment');
     if(width===390||width===430){
      await page.locator('[data-notice-reference]').fill('試験のみ：電子交付の方法への同意返信');
      if(width===430)await page.locator('[data-notice-method]').selectOption('paper');
      await deposit.click();
      const saveNotice=page.locator('[data-download-payment]');
      await saveNotice.waitFor();
      const file=page.waitForEvent('download');
      await saveNotice.click();
      check((await file).suggestedFilename()==='SHO-受領・承諾通知書.txt','An actual receipt file can be saved from an activated order');
      const recorded=await page.evaluate(()=>window.__contractCalls.find(x=>x.action==='admin_activate_order'));
      check(recorded.received_amount===22000&&recorded.received_on==='2026-11-14'&&recorded.notice_method===(width===390?'line_download':'paper'),'The operator submits the actual deposit and selected method together');
      check(width===390?recorded.notice_consent_reference.length>=8:recorded.notice_consent_reference==='','Switching back to paper discards the electronic consent from the submission');
     }else{
      await page.locator('[data-cancel-unpaid]').click();
      await page.locator('.order-card[data-stage="cancelled"]').waitFor();
      check(dialogs.some(x=>x.includes('着金がないことを確認')),'Cancellation asks the administrator to check that no funds arrived');
      check(await page.locator('[data-quote],[data-activate],[data-accept-contract],[data-cancel-unpaid]').count()===0,'A cancelled order has no sales actions');
      check(await page.locator('[data-contract]').count()===1,'The old quotation remains available to review');
      check(await page.evaluate(()=>window.__contractCalls.filter(x=>x.action==='admin_cancel_unpaid_order'&&x.confirm_unpaid===true).length===1),'One cancellation confirmation is sent');
     }
    }
    check(errors.length===0,'No page JavaScript errors: '+errors.join(','));check(external.length===0,'All requests stay inside the mock');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Expanded contract controls fit at '+width);
    await context.close();
   }
  }
  for (const width of [320, 1366]) {
   const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
   const external = [], errors = [];
   let unpaid = true;
   await context.route('**/*', route => {
    const url = route.request().url();
    if (url === base + 'website-client.js') {
     const fixture = {
      sites: [{ site_id: '9100', site_name: '架空のバンドサイト', status: 'private' }],
      billing_notices: unpaid ? ['9100','9101'].map(site_id => ({ site_id, kind:'card_renewal_failed', failed_at:'2026-11-20T09:00:00Z' })) : [],
     };
     return route.fulfill({ contentType:'text/javascript', body:`
      export async function currentSession(){return {}};
      export const websiteSupabase={auth:{signOut:async()=>{}}};
      export async function websiteApi(action){if(action==='list_sites')return ${JSON.stringify(fixture)};throw Error('Unexpected action '+action);}
     ` });
    }
    if (url.startsWith(base)) return route.continue();
    external.push(url);
    return route.abort();
   });
   const page = await context.newPage();
   page.on('pageerror', error => errors.push(error.message));
   await page.goto(base + 'customer-hosting-v2/renewal-preview/index.html');
   const scenario = page.getByLabel('見本の日時・入金状態');
   const decline = page.getByRole('button', { name: '継続しない', exact: true });
   const renew = page.getByRole('button', { name: '継続を希望する', exact: true });
   const access = page.locator('#access');
   const retention = page.locator('#retention');

   await scenario.selectOption('before');
   check(await decline.isDisabled(), 'Renewal selection begins at the notice date');
   await scenario.selectOption('open');
   await decline.click();
   check(await decline.getAttribute('aria-pressed') === 'true', 'The customer can decline renewal');
   await renew.click();
   check((await page.locator('#payment').innerText()).includes('入金確認後'), 'Renewal intent is recorded before payment confirmation');
   await decline.click();
   await scenario.selectOption('locked');
   check(await renew.isDisabled() && await decline.isDisabled(), 'The choice is locked at the deadline');
   check((await access.innerText()).includes('公開期間中'), 'The current term runs until expiry');
   await scenario.selectOption('expiry');
   check((await access.innerText()).includes('サイトは非公開'), 'The site becomes private at expiry');
   check((await retention.innerText()).includes('引き渡し') && (await retention.innerText()).includes('有料復元'), 'Both grace periods are shown at expiry');
   await scenario.selectOption('retained');
   check(/^有料復元/.test(await retention.innerText()), 'Only paid restoration is offered after the handover period');
   await scenario.selectOption('purged');
   check((await retention.innerText()).includes('復元の受付は終了しました'), 'The restoration window has closed');
   await scenario.selectOption('paid');
   check((await page.locator('#choice').innerText()).includes('継続が確定') && (await access.innerText()).includes('公開期間中'), 'Confirmed payment extends publication');
   await scenario.selectOption('open');
   const consent = page.getByRole('checkbox', { name: '年払いの自動更新に同意します' });
   const register = page.getByRole('button', { name: 'カード自動更新を登録（見本）' });
   const stop = page.getByRole('button', { name: '次回の自動請求を停止（見本）' });
   const cardStatus = page.locator('#card-status');
   const billingNotices = page.locator('#billing-notices');
   const cardTerms = await page.locator('#card-terms').innerText();
   check(cardTerms.includes('0円') && cardTerms.includes('6,000円（税込）') && cardTerms.includes('2027/11/20'), 'The charge date, annual amount and zero due now precede authorization');
   check(cardTerms.includes('確認に3日程度かかる場合があります'), 'The confirmation estimate appears before consent');
   check(!(await consent.isChecked()) && await register.isDisabled(), 'Card renewal requires an express opt-in');
   await consent.check();
   await register.click();
   check(await stop.isVisible() && await renew.isDisabled(), 'A registered customer can stop card billing, and bank selection is blocked');
   await scenario.selectOption('locked');
   await stop.click();
   check((await cardStatus.innerText()).includes('自動請求を停止') && (await access.innerText()).includes('公開期間中'), 'The last-day billing stop preserves the rest of the current paid period');
   await scenario.selectOption('card-processing');
   check((await access.innerText()).includes('サイトは非公開'), 'A customer who has stopped automatic renewal enters the ordinary expiry flow');
   await scenario.selectOption('open');
   await consent.check();
   await register.click();
   await scenario.selectOption('card-processing');
   check((await access.innerText()).includes('確認中は公開を続けます'), 'A scheduled card charge gets a confirmation hold at the due time');
   check((await cardStatus.innerText()).includes('確認に3日程度かかる場合があります'), 'Pending card charges show their confirmation estimate');
   check(await billingNotices.isHidden(), 'Payment confirmation does not present a failure warning');
   await scenario.selectOption('card-review');
   check((await cardStatus.innerText()).includes('運営側で決済状況を確認') && await retention.isHidden() && await page.locator('#restoration-price').isHidden(), 'An unresolved charge reaches operator review without offering a second payment for restoration');
   await scenario.selectOption('card-failed');
   check(await billingNotices.isVisible() && (await billingNotices.innerText()).includes('カード決済に失敗') && !(await page.locator('#choice').innerText()).includes('継続が確定'), 'A card failure is visible and does not extend the contract');
   await scenario.selectOption('card-paid');
   check((await cardStatus.innerText()).includes('公開維持を延長') && (await access.innerText()).includes('公開期間中'), 'A settled card renewal extends publication');
   check(await billingNotices.isHidden(), 'A settled card renewal clears the failure warning');
   check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Renewal controls fit at ' + width);

   await page.goto(base + 'website-portal.html');
   await page.locator('#sites details').waitFor();
   const notice = await billingNotices.innerText();
   check(await billingNotices.isVisible() && await billingNotices.locator('article').count() === 1, 'The portal surfaces the notice for the matching site');
   check(notice.includes('架空のバンドサイト') && notice.includes('18:00（日本時間）') && notice.includes('お知らせメールのリンク'), 'Failure notice includes the site, Japanese time and next action');
   check(await billingNotices.getByRole('link',{name:'公式LINE'}).getAttribute('href') === 'https://line.me/R/ti/p/@144dlsxp', 'Missing email has a fallback on the official support channel');
   check(await billingNotices.evaluate(el => el.getBoundingClientRect().bottom <= document.getElementById('sites').getBoundingClientRect().top), 'The notice is above the site listing');
   check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'The portal notice fits at ' + width);
   unpaid = false;
   await page.reload();
   await page.locator('#sites details').waitFor();
   check(await billingNotices.isHidden(), 'A cleared notice stays absent when the portal reloads');
   check(errors.length === 0 && external.length === 0, 'Renewal demo runs without page errors or external requests');
   await context.close();
  }
 }finally{await browser.close();}
 console.log('CONTRACT_UI_QA_PASS',JSON.stringify({checks,widths,real_notifications:0,real_payments:0}));
})().catch(e=>{console.error('CONTRACT_UI_QA_FAIL',e.stack||e);process.exitCode=1;});
