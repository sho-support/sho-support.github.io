const assert = require('node:assert/strict');
const {readFile, mkdir} = require('node:fs/promises');
const {join} = require('node:path');
const {chromium} = require('playwright');

const origin = 'https://delivery.example/';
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
        const context = await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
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
          assert.equal(url.origin,'https://delivery.example','Browser uses isolated delivery files');
          const file = url.pathname.slice(1);
          if (file==='favicon.ico') return route.fulfill({status:204});
          assert.match(file,/^(one|semi|full)\/[A-Za-z0-9_./-]+$/);
          const bytes = await readFile(join(root,file));
          return route.fulfill({contentType:types[file.split('.').at(-1)],body:bytes});
        });
        const href = file => origin + plan + '/' + file;
        for (const file of site.pages) {
          await page.goto(href(file));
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
        await context.close();
      }
    }
  } finally {await browser.close();}
  console.log('DELIVERY_BROWSER_PASS '+checks+' assertions / '+widths.length+' widths / '+Object.keys(sites).length+' plans');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
