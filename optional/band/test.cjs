const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch();
 try{
 const {buildGuns}=await import('./build-guns.mjs');
 process.chdir('../..');buildGuns('/tmp/guns-test.html');process.chdir('optional/band');
 const guns=await b.newPage({viewport:{width:320,height:800}});
 guns.setDefaultTimeout(5000);
 await guns.route('**/*',r=>r.request().url().includes('website-client.js')?r.fulfill({contentType:'application/javascript',body:`
 export const requireWebsiteSession=()=>{};
 const guest=location.search.includes('guest');
 export const websiteSupabase={auth:{onAuthStateChange(){},getSession:async()=>({data:{session:guest?null:{user:{id:'test'}}}})},rpc:async(name)=>({data:name==='guns_request_access'})};
 `}):r.fulfill({contentType:'text/html',path:'/tmp/guns-test.html'}));
 await guns.goto('https://band.invalid/?guest');
 await guns.waitForSelector('#loginBand');await guns.click('#switchMode');
 assert.equal(await guns.innerText('#go'),'確認メールを送る');
 assert.ok(await guns.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await guns.goto('https://band.invalid/?site=other');await guns.click('#apply');
 await guns.getByText('申請済み').waitFor();
 assert.ok(await guns.isHidden('main')&&await guns.isHidden('#rosterPanel'));
 await guns.close();
 for(const manager of [false,true]){
 const member=await b.newPage({viewport:{width:360,height:820}});
 member.setDefaultTimeout(5000);
 await member.route('**/*',r=>r.request().url().includes('website-client.js')?r.fulfill({contentType:'application/javascript',body:`
 export const requireWebsiteSession=()=>{};
 export const websiteSupabase={auth:{onAuthStateChange(){},getSession:async()=>({data:{session:{user:{id:'test'}}}})},
 rpc:async(name,args)=>({data:name==='band_active'?args.workspace==='guns-n-loses':name==='guns_manage'?[{member_id:'sample',member_email:'member@example.invalid',pending:true}]:[]}),
 from(key){return {select(){return this},single(){return this},eq(){return this},gte(){return this},lt(){return this},order(){return this},not(){return this},limit(){return this},then(ok){ok({data:key==='band_roster'?{can_edit:${manager},can_post:true}:[]})}}}};
 `}):r.fulfill({contentType:'text/html',path:'/tmp/guns-test.html'}));
 await member.goto('https://band.invalid/?site=other');
 await member.waitForSelector('#calendar button');
 assert.equal(await member.isVisible('#rosterPanel'),manager);
 assert.ok(await member.isHidden('#join')&&await member.isHidden('#signin'));
 if(manager){
  await member.click('#rosterPanel summary');
  await member.getByText('承認',{exact:true}).waitFor();
  assert.match(await member.innerText('#requests'),/member@example.invalid/);
 }
 assert.ok(await member.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await member.close()
 }
 console.log('GUNS_MANAGER_AND_MEMBER_UI_OK');
 const {buildPin}=await import('./build-pin.mjs');
 process.chdir('../..');buildPin('/tmp/pin.html',true);process.chdir('optional/band');
 const pin=await b.newPage({viewport:{width:360,height:800}});
 pin.setDefaultTimeout(5000);
 pin.on('pageerror',e=>console.log('page error',e.message));
 await pin.route('**/*',r=>{
 const path=new URL(r.request().url()).pathname;
 if(path==='/website-client.js')return r.fulfill({contentType:'application/javascript',body:`
 export const requireWebsiteSession=async()=>({user:{id:'sho'}});
 const people=[{user_id:'a',nickname:'太郎'},{user_id:'b',nickname:'次郎'}];
 export const websiteSupabase={rpc:async(name,{action,workspace,payload,config})=>{
 if(name==='calendar_admin')return {data:!workspace?['guns-n-loses']:{mode:config?.mode||'off',attendance:true,people:config?people:[]}};
 if(workspace!=='guns-n-loses')return {error:true};
 if(action==='login')return {data:payload.pin==='1234'?{ticket:'test',people}:payload.pin==='5678'?{ticket:'test',people,actor:'a'}:null};
 if(action==='choose'||action==='resume')return {data:{actor:'a'}};
 if(action==='month')return {data:{people,rooms:[],events:[],songs:[],votes:[],attendance:true}};
 return {data:true}
 }};
 `});
 return r.fulfill({contentType:'text/html',path:path==='/settings'?'../../website-calendar-settings.html':'/tmp/pin.html'});
 });
 await pin.goto('https://test.invalid/settings');
 await pin.selectOption('#mode','shared');await pin.fill('#common input','1234');
 await pin.click('#add');await pin.fill('#rows input:first-child','太郎');await pin.click('#save');await pin.waitForSelector('#url');
 await pin.selectOption('#mode','individual');
 await pin.locator('#rows input[type=password]').first().fill('5678');
 await pin.locator('#rows input[type=password]').last().fill('9101');
 await pin.click('#save');await pin.waitForFunction(()=>document.querySelector('#rows input[type=password]').value==='');
 await pin.goto('https://test.invalid/calendar?site=other');
 await pin.fill('#pin','0000');await pin.click('#pinLogin button');await pin.getByText(/5分後/).waitFor();
 assert.ok(await pin.isHidden('main'));
 await pin.fill('#pin','1234');await pin.click('#pinLogin button');
 await pin.getByText('太郎',{exact:true}).click();await pin.waitForSelector('#calendar button');
 await pin.reload();await pin.waitForSelector('#calendar button');await pin.click('#logout');await pin.waitForSelector('#pin');
 await pin.fill('#pin','5678');await pin.click('#pinLogin button');await pin.waitForSelector('#calendar button');
 assert.ok(await pin.isHidden('#pick')&&await pin.isHidden('#rename'));
 assert.ok(await pin.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await pin.close();console.log('BROWSER_PIN_OK');
 const guest=await b.newPage();
 guest.setDefaultTimeout(8000);
 await guest.route('**/*',r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==='/website-client.js')return r.fulfill({contentType:'application/javascript',path:'../../website-client.js'});
  if(path==='/website-config.js')return r.fulfill({contentType:'application/javascript',body:"export const SUPABASE_URL='https://example.invalid',SUPABASE_PUBLISHABLE_KEY='test'"});
  if(path.includes('supabase-js'))return r.fulfill({contentType:'application/javascript',body:`
   export class FunctionsHttpError{} export class FunctionsFetchError{} export class FunctionsRelayError{}
   export const createClient=()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})}});`});
  if(path==='/website-login.html')return r.fulfill({contentType:'text/html',body:'Login'});
  return r.fulfill({contentType:'text/html',path:'index.html'});
 });
 const destination='https://band.invalid/calendar?site=a';
 await guest.goto(destination,{waitUntil:'commit'});
 await guest.waitForURL('**/website-login.html?**');
 assert.equal(new URL(guest.url()).searchParams.get('next'),destination);
 await guest.close();
 console.log('GUEST_REDIRECT_OK');
 const p=await b.newPage({viewport:{width:320,height:800}});
 await p.route('**/*',r=>r.request().url().includes('website-client.js')?r.fulfill({contentType:'application/javascript',body:`
 export const requireWebsiteSession=async()=>({user:{id:'self'}});
 const data={band_roster:{can_edit:false,can_post:!location.search.includes('reader')},band_studios:[{name:'A'}],band_events:JSON.parse(sessionStorage.rows||'[]')};
 export const websiteSupabase={auth:{onAuthStateChange(){}},rpc(){return Promise.resolve({data:[{user_id:'self',nickname:'test',hp:false}]})},from(key){return {in(){return this},not(){return this},limit(){return this},select(){return this},single(){return this},eq(){return this},gte(){return this},lt(){return this},order(){return this},insert(row){data[key].push({...row,id:crypto.randomUUID(),author:'self'});sessionStorage.rows=JSON.stringify(data.band_events);return this},then(ok){ok({data:data[key]||[]})}}}};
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
 assert.equal(await p.locator('#songs .songName').count(),3);
 await p.click('#extra');
 for(let i=0;i<4;i++)await p.locator('#songs .songName').nth(i).fill('曲'+(i+1));
 }
 await p.fill('#notes','<img>');await p.click('#event button:not([type])');
 await p.locator('article').filter({hasText:kind}).waitFor();
 assert.equal(await p.locator('article img').count(),0);
 }
 assert.equal(await p.locator('article').count(),2);
 assert.equal(await p.locator('article table.setTimes tbody td:first-child').count(),4);
 assert.equal(await p.locator('article table.setTimes tbody td:first-child').last().textContent(),'曲4');
 assert.equal(await p.locator('article details[open]').count(),0);
 await p.locator('article summary').first().click();
 assert.ok(await p.getByText('A ・ B室').isVisible());
 await p.locator('article summary').last().click();
 await p.locator('article').last().getByText('変更').click();
 assert.equal(await p.locator('#songs .songName').nth(3).inputValue(),'曲4');
 await p.goto(url+'&reader');await p.locator('article').first().waitFor();
 assert.equal(await p.locator('#editor').isVisible(),false);
 assert.equal(await p.locator('article button:not(.vote button)').count(),0);
 const demo=await b.newPage({viewport:{width:360,height:820}});
 demo.setDefaultTimeout(6000);
 await demo.route('**/*',r=>r.fulfill({contentType:'text/html',path:'demo.html'}));
 demo.on('pageerror',e=>console.error(e.message));
 await demo.clock.setFixedTime(new Date('2026-12-26T01:00:00Z'));
 await demo.goto('https://demo.invalid/');
 await demo.click('[aria-current]');
 await demo.check('input[value="ライブ"]');
 await demo.fill('#venue','Hall');await demo.fill('#time','20:00');
 await demo.click('#set summary');await demo.click('#extra');
 await demo.locator('#songs .songName').nth(3).fill('Encore');
 await demo.click('#event button:not([type])');
 await demo.locator('summary .venue').filter({hasText:'Hall'}).waitFor();
 assert.equal(await demo.locator('article').filter({hasText:'Hall'}).locator('table.setTimes tbody td:first-child').textContent(),'Encore');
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
 const sample=demo.locator('article').first();
 assert.match(await sample.innerText(),/5,400円 ÷ 3人　1人 1,800円/);
 assert.equal((await sample.innerText()).split('スタジオ青葉').length,2);
 assert.doesNotMatch(await sample.innerText(),/自分（自分）/);
 const height=await sample.evaluate(el=>el.offsetHeight);
 console.log('Expanded practice height',height);
 assert.ok(height<=265);
 await demo.click('#look');await demo.selectOption('#attendanceMode','off');await demo.click('#cancelLook');
 assert.ok(await sample.locator('.vote').isVisible());
 await demo.click('#look');await demo.selectOption('#attendanceMode','off');await demo.click('#saveLook');
 assert.equal(await demo.locator('.vote,.members').count(),0);
 assert.ok(await sample.locator('.split').isVisible());
 assert.ok(await demo.isHidden('#rename'));
 await demo.reload();await demo.waitForSelector('article summary');
 assert.equal(await demo.locator('.vote,.members').count(),0);
 await demo.locator('article summary').first().click();
 await demo.click('#look');await demo.selectOption('#attendanceMode','on');await demo.click('#saveLook');
 assert.ok(await sample.locator('.vote').isVisible());
 assert.match(await sample.innerText(),/リョウ/);
 assert.ok(await demo.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await demo.locator('article summary').first().click();
 assert.equal(await demo.locator('article details[open]').count(),0);
 const gig=demo.locator('article').filter({hasText:'ライブ'});
 await gig.locator('summary').click();
 const grid=gig.locator('.setTimes');
 assert.deepEqual(await grid.locator('tbody td:nth-child(2)').allTextContents(),['3分00秒','4分20秒','5分00秒']);
 assert.deepEqual(await grid.locator('tbody td:last-child').allTextContents(),['1分00秒','0分30秒','—']);
 assert.match(await gig.locator('.timing').innerText(),/合計 13分50秒 ／ 持ち時間 15分/);
 assert.match(await gig.locator('.under').innerText(),/−1分10秒の余裕/);
 assert.ok(await grid.evaluate(t=>[1,2].every(i=>new Set([...t.rows].map(r=>r.cells[i].getBoundingClientRect().right)).size===1)));
 assert.ok(await demo.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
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
 assert.match(await demo.innerText('#countdown'),/あと3日/);
 await demo.click('#countdown');
 await demo.getByText('HP更新を依頼する').click();
 assert.match(await demo.innerText('#publicText'),/ウィークエンドライブ/);
 assert.doesNotMatch(await demo.innerText('#publicText'),/楽屋|オープニング|新曲/);
 assert.equal(await demo.isVisible('#sendRequest'),false);
 await demo.click('#dismiss');
 await demo.locator('.vote:visible button').first().click();
 await demo.locator('.vote button[aria-pressed=true]').waitFor();
 await demo.click('#openLibrary');await demo.fill('#title','テスト曲');await demo.fill('#duration','4:30');await demo.click('#register button');
 await demo.getByText('登録しました',{exact:true}).waitFor();await demo.click('#closeLibrary');
 await demo.click('[aria-current]');await demo.check('input[value="ライブ"]');await demo.click('#set summary');
 await demo.selectOption('.track:first-child select','テスト曲');
 assert.equal(await demo.inputValue('.track:first-child .length'),'4:30');
 await demo.fill('.track:first-child .gap','1');
 await demo.fill('#slot','6');assert.match(await demo.innerText('#total .under'),/−30秒の余裕/);
 await demo.fill('#slot','5');assert.match(await demo.innerText('#total .over'),/＋30秒オーバー/);
 await demo.fill('#slot','6');await demo.fill('.track:first-child .gap','1:30');
 assert.match(await demo.innerText('#total'),/±0分/);
 await demo.check('input[value="練習"]');assert.equal(await demo.inputValue('#people'),'');await demo.fill('#cost','5000');await demo.fill('#people','3');
 assert.match(await demo.innerText('#share'),/1,667円 × 2人、1,666円 × 1人/);
 await demo.fill('#time','16:30');await demo.click('#event button:not([type])');
 await demo.waitForSelector('#entry',{state:'hidden'});
 await demo.click('[aria-current]');await demo.check('input[value="練習"]');
 assert.equal(await demo.inputValue('#people'),'3');
 await demo.fill('#people','5');await demo.fill('#time','17:30');await demo.click('#event button:not([type])');
 await demo.waitForSelector('#entry',{state:'hidden'});await demo.click('[aria-current]');await demo.check('input[value="練習"]');assert.equal(await demo.inputValue('#people'),'5');
 console.log('Calendar browser checks passed: access, mobile, attendance, timing and cost split');
 }finally{await b.close()}
})()