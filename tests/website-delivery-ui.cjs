const assert = require('node:assert/strict');
const {readFile, mkdir} = require('node:fs/promises');
const {join} = require('node:path');
const {chromium} = require('playwright');

const origin = 'https://delivery.example/';
const previewAPI = 'https://tyhymvgjkoebetyypspj.supabase.co/functions/v1/website-preview';
const previewKey = 'a'.repeat(40);
const types = {html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',webp:'image/webp'};
const widths = [320,360,390,430,768,1366];
const sites = {
  one:{title:'夕凪アコースティック',photo:1,pages:['index.html']},
  semi:{title:'北風セッション',photo:2,pages:['index.html']},
  full:{title:'宵の灯プロジェクト',photo:1,pages:['index.html','live.html']},
};

async function main() {
  const root = process.env.SHO_DELIVERY_FIXTURES_DIR;
  assert.ok(root,'Collect the files returned by the isolated customer Worker first.');
  const screenshots = process.env.QA_SCREENSHOTS_DIR;
  if (screenshots) await mkdir(screenshots,{recursive:true});
  const browser = await chromium.launch();
  let checks = 0;
  const check = (result,message) => {assert.ok(result,message);checks++;};
  try {
    for (const [plan, site] of Object.entries(sites)) {
      for (const width of widths) {
        const context = await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
        const page = await context.newPage();
        const errors = [];
        const embedRequests = [];
        page.on('pageerror',error=>errors.push(error.message));
        page.on('response',response=>{if(response.status()>=400)errors.push(response.status()+' '+response.url());});
        await context.route('**/*',async route=>{
          const url = new URL(route.request().url());
          if (url.origin==='https://www.youtube-nocookie.com' && url.pathname==='/embed/abcdefghijk') {
            embedRequests.push(url.href);
            return route.fulfill({contentType:'text/html',body:'<!doctype html><title>動画</title>'});
          }
          if (url.origin+url.pathname===previewAPI) {
            assert.equal(url.searchParams.get('id'),'8100');
            assert.equal(url.searchParams.get('key'),previewKey);
            const file=url.searchParams.get('path');
            assert.match(file,/^[A-Za-z0-9_./-]+$/);
            const bytes=await readFile(join(root,plan,file));
            const headers={'access-control-allow-origin':'*'};
            if(file.endsWith('.html'))return route.fulfill({json:{html:bytes.toString('utf8')},headers});
            return route.fulfill({contentType:types[file.split('.').at(-1)],body:bytes,headers});
          }
          assert.equal(url.origin,'https://delivery.example','Browser uses isolated delivery files');
          const file = url.pathname.slice(1);
          if (file==='favicon.ico') return route.fulfill({status:204});
          if(file==='website-preview.html')return route.fulfill({contentType:types.html,body:await readFile('website-preview.html')});
          assert.match(file,/^(one|semi|full)\/[A-Za-z0-9_./-]+$/);
          const bytes = await readFile(join(root,file));
          return route.fulfill({contentType:types[file.split('.').at(-1)],body:bytes});
        });
        const href = file => origin + plan + '/' + file;
        for (const file of site.pages) {
          await page.goto(href(file));
          const credit=page.locator('[data-sho-credit] a');
          check(await credit.count()===1 && await credit.isVisible(),'Single studio credit visible');
          check(await credit.getAttribute('href')==='https://sho-web-support-preview.zodiac-suu.workers.dev/','Approved studio destination');
          check(await credit.evaluate(a=>a.offsetHeight>=44 && a.scrollWidth<=a.clientWidth+1 && a.getBoundingClientRect().right<=innerWidth+1),'Readable credit fits viewport');
          if(width===360&&file==='index.html'&&process.env.QA_INLINE_SCREENSHOTS==='true'){
            const parts=(await page.locator('[data-sho-credit]').screenshot({type:'jpeg',quality:90})).toString('base64').match(/.{1,4000}/g);
            parts.forEach((data,i)=>console.log('SHO_UI_IMAGE credit-'+plan+' '+i+'/'+parts.length+' '+data));
          }
          check((await page.title()).includes(site.title),plan+' title on '+file);
          check(await page.locator('h1').count()===1,plan+' headings');
          check(await page.locator('html').getAttribute('lang')==='ja','Japanese document language');
          check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),plan+' overflow at '+width+' on '+file);
          const broken = await page.evaluate(() => Array.from(document.querySelectorAll('a[href^="#"]')).filter(a=>!document.getElementById(decodeURIComponent(a.hash.slice(1)))).map(a=>a.hash));
          check(broken.length===0,plan+' broken anchors '+broken.join(','));
          const images = page.locator('img');
          check(await images.count()===(file==='index.html'?site.photo:0),plan+' photo count');
          for (const img of await images.all()) {
            await img.scrollIntoViewIfNeeded();
            const result = await img.evaluate(async element=>{
              await element.decode();
              const box = element.getBoundingClientRect();
              return element.naturalWidth>0 && element.alt && box.width>0 && box.left>=-1 && box.right<=innerWidth+1;
            });
            check(result,plan+' photo visibility and alt text at '+width);
          }
        }
        await page.goto(href('index.html'));
        if (plan==='semi') {
          check(await page.getByText('北風に響く、音の夜。',{exact:true}).isVisible(),'Customer-supplied copy keeps its punctuation');
          const navigation = page.getByRole('navigation',{name:'メインナビゲーション'});
          check(await navigation.getByRole('link',{name:'CONTACT'}).isVisible(),'Contact stays reachable from the mobile header');
          const contrast = await page.locator('.hero-actions .btn').evaluate(button=>{
            const luminance = value => value.match(/\d+/g).map(Number).reduce((total,value,index)=>{
              const channel = value / 255;
              return total + [0.2126,0.7152,0.0722][index] * (channel <= 0.04045 ? channel / 12.92 : ((channel+0.055)/1.055)**2.4);
            },0);
            const css = getComputedStyle(button);
            const values = [luminance(css.color),luminance(css.backgroundColor)].sort((a,b)=>a-b);
            return (values[1]+0.05)/(values[0]+0.05);
          });
          check(contrast>=4.5,'Action label contrast at '+width);
          const link = page.getByRole('link',{name:'YouTubeで開く'});
          await link.scrollIntoViewIfNeeded();
          check(await link.getAttribute('href')==='https://youtu.be/abcdefghijk','External video fallback');
          check(await page.locator('iframe').getAttribute('referrerpolicy')==='strict-origin-when-cross-origin','Video embed has an origin referrer');
          await page.waitForFunction(()=>document.querySelector('iframe').getBoundingClientRect().width>0);
          await page.frameLocator('iframe').locator('html').waitFor({state:'attached'});
          check(embedRequests.length>0,'Browser requests the video embed');
          check(await page.getByRole('link',{name:'出演のお問い合わせ'}).getAttribute('href')==='mailto:stage@example.test','Only the public contact is linked');
          await page.getByRole('link',{name:'ライブ情報を見る'}).click();
          check(new URL(page.url()).hash==='#schedule','Live navigation goes to the correct section');
        } else if (plan==='full') {
          if (width<800) {
            const menu = page.getByRole('button',{name:'メニューを開閉'});
            check(await menu.getAttribute('aria-expanded')==='false','Collapsed mobile menu');
            await menu.click();
            check(await menu.getAttribute('aria-expanded')==='true','Expanded mobile menu');
          }
          await page.getByRole('navigation',{name:'メインナビゲーション'}).getByRole('link',{name:'公演情報'}).click();
          check(page.url()===href('live.html'),'Full plan navigation opens the live page');
          check(await page.locator('[data-past-events] [data-event-date="2020-10-24"]').count()===1,'Past shows stay in the archive');
          await page.getByRole('link',{name:'ホーム',exact:true}).first().click();
        } else {
          await page.getByRole('link',{name:'公演情報を見る'}).click();
          check(new URL(page.url()).hash==='#live','One-page navigation stays in the published document');
        }
        check(errors.length===0,plan+' browser errors '+errors.join(', '));
        if (screenshots && [390,1366].includes(width)) {
          await page.goto(href('index.html'));
          await page.locator('img').first().evaluate(image=>image.decode());
          await page.screenshot({path:join(screenshots,plan+'-delivery-'+width+'.png')});
        }
        const privatePreview=origin+'website-preview.html?id=8100&key='+previewKey;
        await page.goto(privatePreview,{waitUntil:'domcontentloaded'});
        const inside=page.frameLocator('#view');
        const anchor=plan==='full'?'本文へスキップ':plan==='semi'?'ライブ情報を見る':'公演情報を見る';
        const hash=plan==='full'?'#main':plan==='semi'?'#schedule':'#live';
        const jump=inside.getByRole('link',{name:anchor,exact:true});
        await jump.waitFor({state:'attached'});
        check(await jump.getAttribute('href')==='about:srcdoc'+hash,'Private preview keeps its internal anchor at '+width);
        const iframe=page.frames().find(frame=>frame.parentFrame()===page.mainFrame());
        await jump.evaluate(node=>node.click());
        await iframe.waitForURL('about:srcdoc'+hash,{timeout:3000});
        check(page.url()===privatePreview,'Internal link does not replace the private preview page');
        check(await inside.locator('h1').textContent()===site.title,'The site stays loaded after in-page navigation');
        check(!errors.length,plan+' private preview asset errors '+errors.join(', '));
        await context.close();
      }
    }
  } finally {await browser.close();}
  console.log('DELIVERY_BROWSER_PASS '+checks+' assertions / '+widths.length+' widths / '+Object.keys(sites).length+' plans');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
