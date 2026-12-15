import {CLOUDFLARE_SALES_ORIGIN,LEGACY_SALES_ORIGIN} from './sales-origin.ts';

export function hostedCustomerLink(page,siteId,key,production=false){
 const url=new URL(CLOUDFLARE_SALES_ORIGIN);
 url.pathname='/'+page;
 url.searchParams.set('id',siteId);
 url.searchParams.set('key',key);
 if(production)url.searchParams.set('prod','1');
 return url.href;
}

// Server jobs have no browser Origin header. Pick their management links from
// the selected hosting mode, preserving the older route until the cutover.
export function workerSalesLinks(cloudflare,siteId,style=''){
 if(typeof cloudflare!=='boolean')throw Error('Explicit hosting mode required');
 const frontend=cloudflare?CLOUDFLARE_SALES_ORIGIN:LEGACY_SALES_ORIGIN;
 return {
  template:frontend+'/website-template-preview.html?style='+encodeURIComponent(style),
  preview:frontend+'/website-preview.html?id='+encodeURIComponent(siteId),
  review:(cloudflare?CLOUDFLARE_SALES_ORIGIN:'https://sho-support.github.io')+'/admin/index.html?site='+encodeURIComponent(siteId)
 };
}

// Include the disclosure in the review copy and the exact files sent for publication.
export function withStudioCredit(files){
 const credit=`<div data-sho-credit="1" style="display:block;box-sizing:border-box;width:100%;padding:20px 12px;background:#111114;text-align:center"><a href="${CLOUDFLARE_SALES_ORIGIN}/" target="_blank" rel="sponsored noopener noreferrer" style="box-sizing:border-box;display:inline-flex;align-items:center;justify-content:space-between;gap:14px;width:100%;max-width:460px;padding:14px 18px;border:1px solid #756044;border-left:3px solid #e0b570;border-radius:6px;background:#1b1b1f;color:#fff9ef;text-decoration:none;text-align:left;font:600 16px/1.55 system-ui,sans-serif;white-space:normal;overflow-wrap:anywhere"><span style="min-width:0"><span style="display:block;margin-bottom:4px;color:#ebc385;font:700 12px/1.5 system-ui,sans-serif;letter-spacing:.09em">PR　SHO WEB SUPPORT</span>ホームページ制作のご相談はこちら</span><span aria-hidden="true" style="font:24px/1 system-ui;color:#ebc385">↗</span></a></div>`;
 return files.map(file=>{
  if(!/\.html?$/i.test(file.path))return file;
  const html=file.content;
  if(html.includes(credit))return file;
  const end=html.search(/<\/body\s*>\s*(?:<\/html\s*>)?\s*$/i);
  if(end<0)throw Error('制作元の案内を挿入できません。HTMLの末尾を確認してください。');
  return {...file,content:html.slice(0,end)+credit+html.slice(end)};
 });
}
