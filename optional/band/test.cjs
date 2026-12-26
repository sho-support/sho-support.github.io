const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch();
 try{
 const p=await b.newPage({viewport:{width:320,height:800}});
 await p.route('**/*',r=>r.request().url().includes('website-client.js')?r.fulfill({contentType:'application/javascript',body:`
 export const requireWebsiteSession=async()=>({user:{id:'self'}});
 const data={band_roster:{can_edit:false,can_post:!location.search.includes('reader')},band_studios:[{name:'A'}],band_events:JSON.parse(sessionStorage.rows||'[]')};
 export const websiteSupabase={auth:{onAuthStateChange(){}},from(key){return {select(){return this},single(){return this},eq(){return this},gte(){return this},lt(){return this},order(){return this},insert(row){data[key].push({...row,id:crypto.randomUUID(),author:'self'});sessionStorage.rows=JSON.stringify(data.band_events);return this},then(ok){ok({data:data[key]})}}}};
 `}):r.fulfill({contentType:'text/html',path:'index.html'}));
 const url='https://band.invalid/?site=a';
 await p.goto(url);

 p.setDefaultTimeout(6000);
 await p.waitForSelector('[aria-current]');
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await p.click('#next');await p.click('#prev');
 for(const kind of ['練習','ライブ']){
 await p.click('[aria-current]');
 await p.check('input[value="'+kind+'"]');
 await p.fill('#time','19:00');
 if(kind==='練習'){
 assert.equal(await p.isVisible('#set'),false);
 await p.fill('#room','B室');await p.selectOption('#studio','A');
 }else{
 assert.equal(await p.isVisible('#practice'),false);
 await p.fill('#venue','Hall');
 await p.click('#set summary');
 assert.equal(await p.locator('#songs input').count(),3);
 await p.click('#extra');
 for(let i=0;i<4;i++)await p.locator('#songs input').nth(i).fill('曲'+(i+1));
 }
 await p.fill('#notes','<img>');await p.click('#event button:not([type])');
 await p.locator('article').filter({hasText:kind}).waitFor();
 assert.equal(await p.locator('article img').count(),0);
 }
 assert.equal(await p.locator('article').count(),2);
 assert.equal(await p.locator('article ol li').count(),4);
 assert.equal(await p.locator('article ol li').last().textContent(),'曲4');
 assert.ok(await p.getByText('A ・ B室').isVisible());
 await p.locator('article').last().getByText('変更').click();
 assert.equal(await p.locator('#songs input').nth(3).inputValue(),'曲4');
 await p.goto(url+'&reader');await p.locator('article').first().waitFor();
 assert.equal(await p.locator('#editor').isVisible(),false);
 assert.equal(await p.locator('article button').count(),0);
 const demo=await b.newPage({viewport:{width:360,height:820}});
 demo.setDefaultTimeout(6000);
 await demo.route('**/*',r=>r.fulfill({contentType:'text/html',path:'demo.html'}));
 await demo.goto('https://demo.invalid/');
 await demo.click('[aria-current]');
 await demo.check('input[value="ライブ"]');
 await demo.fill('#venue','Hall');await demo.fill('#time','20:00');
 await demo.click('#set summary');await demo.click('#extra');
 await demo.locator('#songs input').nth(3).fill('Encore');
 await demo.click('#event button:not([type])');
 await demo.getByText('Hall',{exact:true}).waitFor();
 assert.equal(await demo.locator('article ol li').textContent(),'Encore');
 await demo.reload();await demo.waitForSelector('[aria-current]');
 assert.equal(await demo.locator('article').count(),1);
 }finally{await b.close()}
})()