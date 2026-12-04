import { CLOUDFLARE_SALES_ORIGIN, SALES_ORIGINS } from '../_shared/sales-origin.ts';
import {HOSTING_OFFER} from '../_shared/hosting-offer.mjs';
import {cloudflareHostingEnabled} from '../_shared/hosting-mode.ts';
import { adminClient, json, notifyOwner } from '../_shared/website.ts';

const allowedOrigins = SALES_ORIGINS;

async function requestHash(req:Request){
  const ip=req.headers.get('cf-connecting-ip')||req.headers.get('x-forwarded-for')||'';
  if(!ip.trim())return '';
  const ua=req.headers.get('user-agent')||'';
  const raw=(ip.split(',')[0].trim()+'|'+ua.slice(0,160));
  const bytes=new TextEncoder().encode(raw);
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return [...hash].map(b=>b.toString(16).padStart(2,'0')).join('');
}

function validBody(body:any){
  const plan=String(body?.plan||'');
  if(!['one','semi','full'].includes(plan)) return null;
  if(body?.hosting_offer_version!==HOSTING_OFFER.version||body?.hosting_offer_acknowledged!==true)return null;
  const templateStyle=String(body?.template_style||'').slice(0,32);
  if(plan==='semi'&&!['rock','cafe','cute','minimal','premium','pop','vintage','cyber','organic','editorial'].includes(templateStyle)) return null;
  const requestId=String(body?.client_request_id||'').trim().toLowerCase();
  const clientToken=String(body?.client_link_token||'').trim().toLowerCase();
  if(Boolean(requestId)!==Boolean(clientToken))return null;
  if(requestId&&(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId)||!/^[0-9a-f]{40}$/.test(clientToken)))return null;
  const updatePlan=String(body?.update_plan||'none');
  if(!['none','live','standard','unlimited','free3'].includes(updatePlan)) return null;
  return {
    plan,
    template_style: plan==='semi'?templateStyle:null,
    update_plan: plan==='semi'||plan==='full'?'free3':updatePlan,
    custom_domain:Boolean(body?.custom_domain),
    custom_domain_note:String(body?.custom_domain_note||'').slice(0,300),
    extra_request:String(body?.extra_request||'').trim().slice(0,1500),
    client_request_id:requestId,client_link_token:clientToken,
  };
}

async function code(admin: ReturnType<typeof adminClient>){
  const { data, error } = await admin.rpc('next_website_order_number');
  if(error) throw error;
  const number=Number(data);
  if(!Number.isSafeInteger(number)||number<1||number>=9000000000)throw new Error('Invalid order sequence');
  return String(number).padStart(4,'0');
}

Deno.serve(async(req)=>{
  const origin=req.headers.get('origin')||'';
  const allowedOrigin=allowedOrigins.has(origin)?origin:'https://sho-support.github.io';
  if(origin&&!allowedOrigins.has(origin))return json({error:'Forbidden'},403);
  if(req.method==='OPTIONS') return new Response('ok',{headers:{
    'Access-Control-Allow-Origin':allowedOrigin,
    'Access-Control-Allow-Headers':'authorization, content-type, apikey, x-client-info',
    'Access-Control-Allow-Methods':'POST, OPTIONS',
  }});
  if(req.method!=='POST') return json({error:'Method not allowed'},405);
  const raw=await req.text();
  if(raw.length>12000) return json({error:'Request too large'},413);
  let body:any; try{body=JSON.parse(raw)}catch{return json({error:'Invalid request'},400)}
  if(String(body?.website||'')) return json({ok:true},200);

  const checked=validBody(body);
  if(!checked) return json({error:'注文内容と公開維持費への確認を見直し、画面を再読み込みしてください。'},400);
  const hosted=cloudflareHostingEnabled();
  const intake=Deno.env.get('WEBSITE_ORDER_INTAKE_OPEN');
  // Moving the delivery backend must not open public intake before verification.
  if(intake==='false'||(hosted?intake!=='true':origin===CLOUDFLARE_SALES_ORIGIN)){
    return json({error:'現在、受付開始に向けた最終確認中です。',code:'sales_release_pending'},409);
  }
  const v=checked;

  const amount=v.plan==='one'?15000:v.plan==='semi'?22000:30000;
  const admin=adminClient();
  // A browser retry reuses its original request ID and LINE pairing token.
  // Fetch the already-created order BEFORE rate limiting or creating a new ID.
  const expectedHash=v.client_link_token
    ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v.client_link_token))),b=>b.toString(16).padStart(2,'0')).join('')
    : '';
  async function previouslyCreated(){
    if(!v.client_request_id)return null;
    const {data:existing,error:lookupError}=await admin.from('website_orders')
      .select('order_code,status,plan,template_style,update_plan,custom_domain,amount_from,created_at,line_link_token_hash,selections')
      .contains('selections',{client_request_id:v.client_request_id}).maybeSingle();
    if(lookupError)throw lookupError;
    if(!existing)return null;
    if(existing.line_link_token_hash!==expectedHash||existing.plan!==v.plan||
      (existing.template_style||null)!==(v.template_style||null)||existing.amount_from!==amount||
      existing.update_plan!==v.update_plan||
      Boolean(existing.custom_domain)!==v.custom_domain||
      String(existing.selections?.custom_domain_note||'')!==v.custom_domain_note||
      String(existing.selections?.extra_request||'')!==v.extra_request)
      return {mismatch:true};
    const {line_link_token_hash,selections,...publicOrder}=existing;
    return {ok:true,order:{...publicOrder,link_token:v.client_link_token}};
  }
  const prev=await previouslyCreated();
  if(prev?.mismatch)return json({error:'既存の申込み内容と再送データが一致しません。申込みページからやり直してください。'},409);
  if(prev)return new Response(JSON.stringify({...prev,reused:true}),{status:200,headers:{
    'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':allowedOrigin
  }});
  const reqHash=await requestHash(req);
  const since=new Date(Date.now()-60*60*1000).toISOString();
  if(reqHash){
    const {count:recentCount,error:limitError}=await admin.from('website_orders')
      .select('id',{count:'exact',head:true})
      .eq('request_hash',reqHash)
      .gte('created_at',since);
    if(limitError)throw limitError;
    if((recentCount||0)>=5)return json({error:'短時間に注文操作が繰り返されています。時間を置いてお試しください。'},429);
  }
  const orderCode=await code(admin);
  const linkToken=v.client_link_token||Array.from(crypto.getRandomValues(new Uint8Array(20)),b=>b.toString(16).padStart(2,'0')).join('');
  const linkHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(linkToken))),b=>b.toString(16).padStart(2,'0')).join('');
  const selections={
    plan:v.plan,
    template_style:v.template_style,
    update_plan:v.update_plan,
    custom_domain:v.custom_domain,
    custom_domain_note:v.custom_domain_note,
    extra_request:v.extra_request,
    source:'website-order',
    hosting_offer:{...HOSTING_OFFER,acknowledged:true,acknowledged_at:new Date().toISOString()},
    ...(v.client_request_id?{client_request_id:v.client_request_id}:{}),
  };

  const {data,error}=await admin.from('website_orders').insert({
    order_code:orderCode,
    line_link_token_hash:linkHash,
    status:'pending_line',
    plan:v.plan,
    template_style:v.template_style,
    update_plan:v.update_plan,
    custom_domain:v.custom_domain,
    custom_domain_note:v.custom_domain_note||null,
    extra_request:v.extra_request||null,
    amount_from:amount,
    request_hash:reqHash,
    selections,
  }).select('order_code,status,plan,template_style,update_plan,custom_domain,amount_from,created_at').single();
  if(error){
    if(String(error.code)==='23505'&&v.client_request_id){
      const already=await previouslyCreated();
      if(already&&!already.mismatch)return new Response(JSON.stringify({...already,reused:true}),{status:200,headers:{
        'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':allowedOrigin
      }});
    }
    throw error;
  }

  // Nonessential notifications must never turn a successfully persisted order into
  // a 500 response. The admin order list remains the source of truth.
  try{await notifyOwner(`【新規仮注文】\n${orderCode}\nプラン: ${v.plan}\n金額: ¥${amount.toLocaleString()}〜\nLINE送信待ち`)}catch(error){console.error('Order saved, owner notification failed',error)}
  return new Response(JSON.stringify({ok:true,order:{...data,link_token:linkToken}}),{status:201,headers:{
    'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':allowedOrigin
  }});
});
