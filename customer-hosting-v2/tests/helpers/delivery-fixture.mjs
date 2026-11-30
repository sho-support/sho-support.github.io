import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const root = new URL('../../../', import.meta.url);
const treeSha = 'a'.repeat(40);
const commitSha = 'b'.repeat(40);

export const deliveryMaterials = {
  one: {name:'夕凪アコースティック', photos:['fixture.webp']},
  semi: {name:'北風セッション', photos:['fixture.webp','gallery.webp']},
  full: {name:'宵の灯プロジェクト', photos:['fixture.webp']},
};

export async function deliveryBoundaries() {
  const fixtures = new Map(await Promise.all([
    ['fixture.webp','images/hero-01.webp'],
    ['gallery.webp','images/gallery-002.webp'],
  ].map(async ([name,path]) => [name,await readFile(new URL(path,root))])));
  const template = await readFile(new URL('website-template-preview.html',root),'utf8');
  const repos = new Map();
  const ai = [];
  const jobDispatches = [];

  function storageFor(path) {
    return /^\d{4}\/secure-intake\/(?:top_photos|gallery_photos)\/[a-z]+\.webp$/.test(path)
      ? fixtures.get(path.split('/').at(-1)) : undefined;
  }
  const storage = {
    from(bucket) {
      assert.equal(bucket,'website-intake-files');
      return {
        async info(path) {
          const bytes = storageFor(path);
          return bytes ? {data:{size:bytes.length,contentType:'image/webp'},error:null} : {error:'missing'};
        },
        async download(path) {
          const bytes = storageFor(path);
          return bytes ? {data:new Blob([bytes]),error:null} : {error:'missing'};
        },
      };
    },
  };

  async function fetcher(input, init) {
    const url = new URL(input);
    if (url.hostname==='sho-web-support-preview.zodiac-suu.workers.dev') {
      assert.equal(url.pathname,'/website-template-preview.html');
      return new Response(template);
    }
    if (url.hostname==='fixtureproject.supabase.co') {
      assert.equal(url.pathname,'/functions/v1/website-worker');
      jobDispatches.push(JSON.parse(init.body).site_id);
      return Response.json({accepted:true},{status:202});
    }
    if (url.href==='https://api.openai.com/v1/responses') {
      assert.equal(init.headers.Authorization,'Bearer synthetic-qa-model');
      const body = JSON.parse(init.body);
      assert.equal(body.store,false);
      const result = modelOutput(body);
      ai.push(body.text.format.name);
      return Response.json({id:'resp_fixture_'+ai.length,model:body.model,status:'completed',
        output_text:JSON.stringify(result),usage:{input_tokens:1000,output_tokens:700}});
    }

    assert.equal(url.origin,'https://api.github.com','No actual network is used in delivery fixtures');
    if (url.pathname==='/user') return Response.json({login:'sho-support'});
    if (url.pathname==='/user/repos' && init.method==='POST') {
      const {name,private: privateRepo} = JSON.parse(init.body);
      assert.equal(privateRepo,true);
      const full = 'sho-support/'+name;
      repos.set(full,new Map());
      return Response.json({full_name:full,default_branch:'main',private:true,has_pages:false},{status:201});
    }
    const [,full,path] = /^\/repos\/(sho-support\/site-\d+)(.*)$/.exec(url.pathname) || [];
    const files = repos.get(full);
    assert.ok(files,'Fixture source is specific to the site');
    if (!path) return Response.json({full_name:full,default_branch:'main',private:true,has_pages:false});
    if (path==='/commits/main') return Response.json({sha:commitSha,commit:{tree:{sha:treeSha}}});
    if (path==='/git/trees/main' || path==='/git/trees/'+treeSha || path==='/git/trees/'+commitSha) {
      return Response.json({tree:[...files].map(([name,f])=>({path:name,type:'blob',mode:'100644',sha:f.sha,size:f.bytes.length})),truncated:false});
    }
    if (path.startsWith('/git/blobs/')) {
      const found = [...files.values()].find(f=>f.sha===path.split('/').at(-1));
      assert.ok(found);
      return new Response(found.bytes);
    }
    assert.ok(path.startsWith('/contents/'),'Unexpected source operation '+path);
    const name = path.slice('/contents/'.length);
    if (init.method==='PUT') {
      const bytes = Buffer.from(JSON.parse(init.body).content,'base64');
      const sha = createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
      files.set(name,{bytes,sha});
      return Response.json({content:{sha}});
    }
    const found = files.get(name);
    if (!found) return Response.json({message:'Fixture file not found'},{status:404});
    if (init.headers.Accept==='application/vnd.github.raw+json') return new Response(found.bytes);
    return Response.json({sha:found.sha,content:found.bytes.toString('base64')});
  }
  return {storage,fetcher,ai,jobDispatches,photoSize:fixtures.get('fixture.webp').length};
}

const fixtureCSS = `
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;color:#f8f5ed;background:#171917;font:16px/1.7 system-ui,sans-serif}
a{color:inherit;text-underline-offset:5px}img{display:block;width:100%;height:auto}.shell{width:min(calc(100% - 32px),1080px);margin-inline:auto}
.site-header,.site-footer{border-block-end:1px solid #5b5c50}.header-inner,.footer-inner,.site-nav,.footer-inner nav{display:flex;flex-wrap:wrap;align-items:center;gap:18px}
.header-inner,.footer-inner{justify-content:space-between;min-height:68px}.brand{font-weight:750;text-decoration:none}.site-nav a{padding:8px 0}
.site-nav a[aria-current=page]{color:#f1bb82}.menu-toggle{display:none;color:#f8f5ed;background:#272b25;border:1px solid #b28c63;padding:9px 12px;border-radius:4px}
.skip-link{position:absolute;top:-100px}.skip-link:focus{top:0;padding:12px;background:#171917}.section{padding:clamp(42px,8vw,92px) 0}
.split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:clamp(20px,6vw,68px);align-items:center}.eyebrow{font-weight:700;color:#f1bb82;letter-spacing:.16em}
h1,h2{line-height:1.25;margin:0 0 16px;overflow-wrap:anywhere}h1{font-size:clamp(2rem,6vw,4.2rem)}h2{font-size:clamp(1.5rem,4vw,3rem)}
.lead{max-width:36em;color:#ddd9cd}.photo{aspect-ratio:4/3;object-fit:cover}.button{display:inline-block;padding:11px 19px;color:#171917;background:#f1bb82;font-weight:700;text-decoration:none;margin-top:12px}
.event{border-top:1px solid #777666;padding-block:12px}.site-footer{background:#21251f;padding:16px 0}
:focus-visible{outline:3px solid #f1bb82;outline-offset:5px}@media(max-width:799px){.split{grid-template-columns:1fr}.menu-toggle{display:block}.site-nav{display:none;flex:1 0 100%;padding:0 0 12px}.site-nav.open{display:flex}}
`;
function hero(name, photo, href) {
  return `<section class="section hero"><div class="shell split"><div><p class="eyebrow">LIVE MUSIC</p><h1>${name}</h1>
<p class="lead">音の余韻を残すアコースティックライブ。出演スケジュールと公演のお知らせをお届けします。</p>
<a class="button" href="${href}">公演情報を見る</a></div><img class="photo" src="${photo}" alt="ステージで演奏するメンバー"></div></section>`;
}
const live =
  '<section class="section" id="live"><div class="shell"><h2>公演情報</h2><div data-upcoming-events><article class="event" data-event-date="2099-04-06"><time datetime="2099-04-06">4月6日</time><p>春のアコースティック公演</p></article></div><h3>過去の公演</h3><div data-past-events><article class="event" data-event-date="2020-10-24"><time datetime="2020-10-24">10月24日</time><p>秋のナイトセッション</p></article></div></div></section>';

function modelOutput(request) {
  const format = request.text.format;
  if (format.name==='website_files') {
    const brief = JSON.parse(request.input[1].content.split('\n')[1]);
    return {summary:'1ページの公演案内',files:[
      {path:'index.html',content:`<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${brief.site_name}</title><link rel="stylesheet" href="style.css"></head>
<body><header class="site-header"><div class="shell header-inner"><a class="brand" href="#top">${brief.site_name}</a><nav aria-label="メインナビゲーション"><a href="#live">公演情報</a></nav></div></header>
<main id="top">${hero(brief.site_name,brief.assets[0].path,'#live')}${live}</main>
<footer class="site-footer"><div class="shell">© ${brief.site_name}</div></footer></body></html>`},
      {path:'style.css',content:fixtureCSS}]};
  }
  assert.equal(format.name,'staged_full_step');
  const input = JSON.parse(request.input[1].content);
  if (format.schema.required.includes('pages')) return {
    description:'ライブプロジェクトの公演案内',art_direction:'暗いステージと琥珀色の照明',
    pages:[{path:'index.html',title:'ホーム',purpose:'活動紹介',sections:['写真','公演情報への案内']},
      {path:'live.html',title:'公演情報',purpose:'公演予定と過去の公演',sections:['予定','過去']}]};
  if (format.schema.required.includes('css')) return {css:fixtureCSS};
  return {html:input.currentPage.path==='index.html'
    ?hero(input.brief.site_name,input.brief.available_images[0].path,'live.html'):live,summary:'公演案内'};
}
