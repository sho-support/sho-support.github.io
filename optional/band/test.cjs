const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch();
 try{
 const p=await b.newPage({viewport:{width:320,height:800}});
 await p.route('**/*',r=>r.request().url().includes('website-client.js')?r.fulfill({contentType:'application/javascript',body:`
 export const requireWebsiteSession=async()=>true;
 const data={band_roster:{can_edit:!location.search.includes('reader')},band_studios:[{name:'A'}],band_events:JSON.parse(sessionStorage.rows||'[]')};
 export const websiteSupabase={auth:{onAuthStateChange(){}},from(key){return {select(){return this},single(){return this},eq(){return this},gte(){return this},order(){return this},insert(row){data[key].push(row);sessionStorage.rows=JSON.stringify(data.band_events);return this},then(ok){ok({data:data[key]})}}}};
 `}):r.fulfill({contentType:'text/html',path:'index.html'}));
 const url='https://band.invalid/?site=a';
 await p.goto(url);
 for(const kind of ['練習','ライブ']){
 await p.locator('#entry summary').click();
 await p.selectOption('#kind',kind);
 await p.fill('#day','2030-02-01');await p.fill('#time','19:00');
 if(kind==='練習')await p.selectOption('#studio','A');else await p.fill('#venue','B');
 await p.fill('#notes','<img>');await p.click('#event button');
 await p.locator('article').filter({hasText:kind}).waitFor();
 assert.equal(await p.locator('article img').count(),0);
 }
 assert.equal(await p.locator('article').count(),2);
 await p.goto(url+'&reader');await p.locator('article').first().waitFor();
 assert.equal(await p.locator('#editor').isVisible(),false);
 assert.equal(await p.locator('article button').count(),0);
 }finally{await b.close()}
})()