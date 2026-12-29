// Offline browser test. Every request is intercepted, including the Stripe redirect.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const html = require('node:fs').readFileSync('admin/readiness.html','utf8');
const preview = 'https://sho-web-support-preview.zodiac-suu.workers.dev';
const path = '/admin/readiness.html#card-check';
async function exercise(browser,width) {
  const page = await browser.newPage({viewport:{width,height:780},serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  const calls=[], errors=[];
  let loggedIn=false, state='configured', amount=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.exposeFunction('mockInvoke',(name,{body})=>{
    if(name==='website-sales-readiness')return {data:{configuration:{}}};
    calls.push({name,...body});
    if(state==='created')return {data:{state,session:'cs_test_mock0001',url:'https://checkout.stripe.com/mock'}};
    return {data:{state,amount}};
  });
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/admin/readiness.html')return route.fulfill({contentType:'text/html',body:html});
    if(url.pathname==='/website-client.js')return route.fulfill({contentType:'text/javascript',body:
      'export async function requireWebsiteSession(){return '+loggedIn+'} export const websiteSupabase={functions:{invoke:window.mockInvoke}}'});
    if(url.href==='https://checkout.stripe.com/mock')return route.fulfill({contentType:'text/html',body:'Mock Checkout'});
    return route.abort();
  });
  await page.goto(preview+path);
  assert(await page.isHidden('#card-check'));
  loggedIn=true;
  await page.goto('https://production.invalid'+path);
  assert(await page.isHidden('#card-check'));
  assert.equal(calls.length,0);
  await page.goto(preview+path);
  const waitFor = label=>page.waitForFunction(label=>document.querySelector('#cardState').textContent.includes(label),label);
  await waitFor('設定済み');
  assert.equal(calls.at(-1).action,'ready');
  await page.selectOption('#cardPlan','order');
  await page.fill('#cardOrder','xyz');
  await page.click('#cardStart');
  await waitFor('数字');
  assert.equal(calls.length,1);
  for(const [plan,total] of Object.entries({one:15000,semi:22000,full:30000,order:19800})){
    await page.selectOption('#cardPlan',plan);
    if(plan==='order')await page.fill('#cardOrder','1234');
    state='created';
    await page.click('#cardStart');
    await page.waitForURL('https://checkout.stripe.com/mock');
    const sent=calls.at(-1);
    assert.equal(sent.action,'create');
    if(plan==='order')assert.equal(sent.order,'1234');
    else {assert.equal(sent.plan,plan);assert.match(sent.nonce,/^[a-f0-9-]{36}$/);}
    state='unpaid';amount=total;
    await page.goto(preview+path);
    await waitFor(total.toLocaleString('ja-JP')+'円（税込）・テスト決済は未完了');
    assert.deepEqual(calls.at(-1),{...sent,action:'check',session:'cs_test_mock0001'});
    for(const [result,label] of Object.entries({failed:'拒否',expired:'期限が切れ',mismatch:'一致しません',paid:'決済が完了',review:'確認が必要',refunded:'全額返金済み',stripe_error:'権限'})){
      state=result;
      await page.click('#cardReload');
      await waitFor(label);
    }
  }
  assert(calls.every(c=>c.name==='website-card-test'));
  assert.deepEqual(errors,[]);
  console.log('Admin checkout simulation PASS',width,calls.length);
  await page.close();
}
(async()=>{const browser=await chromium.launch();try{for(const w of [360,1366])await exercise(browser,w);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
