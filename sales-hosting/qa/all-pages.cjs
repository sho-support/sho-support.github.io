const {chromium}=require('playwright'),fs=require('fs');
const {origin}=require('../preview-deployment.json');
const pages=JSON.parse(fs.readFileSync('test-results/sales-cloudflare/package.json')).files.filter(f=>f.path.endsWith('.html'));
(async()=>{
 const browser=await chromium.launch();
 try{
 const failures=[];
 for(const width of [360,1366]){
 const context=await browser.newContext({viewport:{width,height:820},locale:'ja-JP',timezoneId:'Asia/Tokyo',serviceWorkers:'block'});
 await context.route('**/*',r=>{
 const u=new URL(r.request().url());
 if(['GET','HEAD'].includes(r.request().method())&&[origin,'https://cdn.jsdelivr.net','https://esm.sh','https://fonts.gstatic.com','https://fonts.googleapis.com'].includes(u.origin))return r.continue();
 return r.fulfill({status:403,body:''});
 });
 const work=pages.slice();
 await Promise.all(Array.from({length:4},async()=>{
 while(work.length){
 const {path}=work.shift(),page=await context.newPage(),issues=[];
 page.on('pageerror',e=>issues.push(e.message.slice(0,90)));
 page.on('response',r=>{if(r.url().startsWith(origin)&&r.status()>=400)issues.push(r.status()+' '+new URL(r.url()).pathname)});
 try{
 await page.goto(origin+'/'+path,{waitUntil:'domcontentloaded',timeout:18000});
 await page.waitForTimeout(850);
 const body=await page.evaluate(()=>({len:document.body.innerText.trim().length,extra:document.documentElement.scrollWidth-innerWidth,url:location.pathname}));
 if(!body.len||body.extra>2)issues.push(JSON.stringify(body));
 console.log(width,path,body.url,issues.length?'CHECK':'OK');
 }catch(e){issues.push(e.message.slice(0,90))}
 if(issues.length)failures.push([width,path,issues]);
 await page.close();
 }
 }));
 await context.close();
 }
 console.log('PAGES',pages.length,'ISSUES',failures.length);
 failures.forEach(x=>console.log('REVIEW',JSON.stringify(x)));
 if(failures.length)process.exitCode=1;
 }finally{await browser.close()}
})();