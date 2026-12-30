const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{const browser=await chromium.launch();try{
for(const width of [360,1366]){
 const p=await browser.newPage({viewport:{width,height:820}});p.setDefaultTimeout(4500);
 const calls=[],errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.exposeFunction('mock',async(name,{body:b})=>{
  assert.equal(name,'website-recurring');calls.push(b);
  if(b.action==='stop')return {data:{ok:true}};
  if(b.action==='enroll')return {data:{url:'https://checkout.stripe.com/mock'}};
  if(b.plan==='annual')return {data:{live:false,id:'fixture',next:1840000000,state:'active'}};
  return {data:{quote:{plan:b.plan,first:1830000000,amount:7000,version:'fixture',site:b.site},live:false}};
 });
 await p.route('**/*',r=>{const u=new URL(r.request().url());
 if(u.pathname==='/website-recurring.html')return r.fulfill({contentType:'text/html',body:fs.readFileSync('website-recurring.html','utf8')});
 if(u.pathname==='/website-client.js')return r.fulfill({contentType:'text/javascript',body:'export async function requireWebsiteSession(){return true};export const websiteSupabase={functions:{invoke:window.mock}}'});
 if(u.href==='https://checkout.stripe.com/mock')return r.fulfill({contentType:'text/html',body:'mock'});
 return r.abort()});
 await p.goto('https://example.invalid/website-recurring.html?site=1042');
 const button=p.getByText('カード決済画面へ');await button.waitFor();
 assert(await button.isDisabled());assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 p.once('dialog',d=>d.dismiss());await p.getByText('次回の自動請求を停止').click();
 assert(!calls.some(c=>c.action==='stop'));
 await p.getByRole('checkbox').check();await button.click();await p.waitForURL('https://checkout.stripe.com/mock');
 assert(calls.some(c=>c.accept&&c.action==='enroll'&&c.amount===7000));assert.deepEqual(errors,[]);
 console.log('Recurring consent UI PASS',width);await p.close();
}
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});