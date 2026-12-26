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
 assert.equal(await p.locator('article details[open]').count(),0);
 await p.locator('article summary').first().click();
 assert.ok(await p.getByText('A ・ B室').isVisible());
 await p.locator('article summary').last().click();
 await p.locator('article').last().getByText('変更').click();
 assert.equal(await p.locator('#songs input').nth(3).inputValue(),'曲4');
 await p.goto(url+'&reader');await p.locator('article').first().waitFor();
 assert.equal(await p.locator('#editor').isVisible(),false);
 assert.equal(await p.locator('article button').count(),0);
 const demo=await b.newPage({viewport:{width:360,height:820}});
 demo.setDefaultTimeout(6000);
 await demo.route('**/*',r=>r.fulfill({contentType:'text/html',path:'demo.html'}));
 await demo.clock.setFixedTime(new Date('2027-01-09T00:00:00Z'));
 await demo.goto('https://demo.invalid/');
 await demo.waitForSelector('article');
 await demo.evaluate(()=>document.fonts.ready);
 const clip=await demo.evaluate(()=>{const a=document.querySelector('.month').getBoundingClientRect(),b=document.querySelector('#list').getBoundingClientRect();return {x:0,y:a.top-10,width:innerWidth,height:b.bottom-a.top+24}});
 const chunks=(await demo.screenshot({type:'jpeg',quality:92,clip})).toString('base64').match(/.{1,4000}/g);
 chunks.forEach((chunk,i)=>console.log('CALSHOT '+i+' '+chunk));
 await demo.click('[aria-current]');
 await demo.check('input[value="ライブ"]');
 await demo.fill('#venue','Hall');await demo.fill('#time','20:00');
 await demo.click('#set summary');await demo.click('#extra');
 await demo.locator('#songs input').nth(3).fill('Encore');
 await demo.click('#event button:not([type])');
 await demo.locator('summary .venue').filter({hasText:'Hall'}).waitFor();
 assert.equal(await demo.locator('article').filter({hasText:'Hall'}).locator('ol li').textContent(),'Encore');
 await demo.reload();await demo.waitForSelector('[aria-current]');
 assert.equal(await demo.locator('article').count(),2);
 const dates=await demo.locator('article').evaluateAll(nodes=>nodes.map(n=>n.dataset.date));
 assert.ok(dates[0]<dates[1]);
 const colors=await demo.evaluate(()=>['#calendar .gig','#list .gig','#calendar span:not(.gig)','#list .practice'].map(s=>getComputedStyle(document.querySelector(s)).color));
 assert.equal(colors[0],colors[1]);assert.equal(colors[2],colors[3]);assert.notEqual(colors[0],colors[2]);
 assert.ok(await demo.locator('article').evaluateAll(nodes=>nodes.every(n=>n.offsetHeight<=46)));
 await demo.click('#next');await demo.getByText('この月の予定はありません。').waitFor();
 await demo.click('#prev');await demo.locator('article summary').first().click();
 assert.ok(await demo.locator('article .body').first().isVisible());
 await demo.locator('article summary').first().click();
 assert.equal(await demo.locator('article details[open]').count(),0);
 const gig=demo.locator('article').filter({hasText:'ライブ'});
 await gig.locator('summary').click();
 await gig.getByText('変更').click();
 assert.equal(await demo.inputValue('#day'),await demo.locator('article').filter({hasText:'ライブ'}).getAttribute('data-date'));
 await demo.click('#reset');
 await demo.click('#studios');
 assert.equal(await demo.locator('#studioNames li').count(),2);
 await demo.fill('#name','スタジオX');await demo.click('#add button');
 await demo.getByText('スタジオ一覧（3）').waitFor();
 await demo.click('[aria-current]');await demo.check('input[value="練習"]');
 await demo.click('#editStudios');await demo.locator('#studioNames button').last().click();
 assert.equal(await demo.inputValue('#studio'),'スタジオX');
 await demo.click('#look');await demo.getByText('藤色').click();
 const photo=await demo.evaluate(()=>document.createElement('canvas').toDataURL());
 await demo.setInputFiles('#photo',{name:'sample.png',mimeType:'image/png',buffer:Buffer.from(photo.split(',')[1],'base64')});
 await demo.waitForSelector('body.hasPhoto');await demo.click('#saveLook');
 await demo.reload();await demo.waitForSelector('body.hasPhoto');
 assert.equal(await demo.locator('#palette [aria-pressed=true]').textContent(),'藤色');
 await demo.click('#look');await demo.click('#noPhoto');await demo.click('#saveLook');
 await demo.reload();await demo.waitForSelector('[aria-current]');
 assert.equal(await demo.locator('body.hasPhoto').count(),0);
 assert.ok(await demo.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }finally{await b.close()}
})()