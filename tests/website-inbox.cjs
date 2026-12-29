const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{const browser=await chromium.launch();try{
for(const width of [360,1366]){
const p=await browser.newPage({viewport:{width,height:820}});
p.setDefaultTimeout(4000);
const calls=[];const errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.exposeFunction('mock',async(name,{body:b})=>{
assert.equal(name,'website-inbox');calls.push(b);
const row={inquiry_no:12,revision:0,state:'new',display_name:'佐藤',site_name:'テスト店',site_id:'1234',body:'無料で修正？<script>bad</script>',received_at:new Date().toISOString(),tag:'要判断',suggestion:'確認します'};
return {data:b.action==='list'?{items:[row]}:b.action==='detail'?{history:[],updates:[],canSend:true,order:{code:'1234',plan:'one',amount:15000,consent:'accepted',status:'pending_payment'}}:{ok:true}}
});
await p.route('**/*',r=>{const u=new URL(r.request().url());
if(u.pathname==='/admin/inbox.html')return r.fulfill({contentType:'text/html',body:fs.readFileSync('admin/inbox.html','utf8')});
if(u.pathname==='/website-client.js')return r.fulfill({contentType:'text/javascript',body:'export async function requireWebsiteSession(){return true};export const websiteSupabase={functions:{invoke:window.mock}}'});
return r.abort()});
await p.goto('https://example.invalid/admin/inbox.html#12');
await p.locator('textarea').last().waitFor();
assert.equal(await p.locator('textarea').last().inputValue(),'確認します');
assert.equal(await p.locator('article script').count(),0);
assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
await p.getByText('送信内容を確認').click();await p.getByText('戻る').click();
assert(!calls.some(x=>x.action==='send'));
await p.getByText('送信内容を確認').click();await p.getByText('この内容で送信').click();
await p.getByText(/送信受付済み/).waitFor();
assert.equal(calls.filter(x=>x.action==='send'&&x.confirm).length,1);
assert.deepEqual(errors,[]);console.log('Inbox offline PASS',width);await p.close();
}
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
