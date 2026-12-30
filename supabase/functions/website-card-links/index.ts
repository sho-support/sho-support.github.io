import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {approved, form, inspect} from './core.mjs';

const origin='https://sho-web-support-preview.zodiac-suu.workers.dev';
const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Cache-Control':'no-store'};
const reply=(state:string,details={},status=200)=>Response.json({state,...details},{headers,status});
Deno.serve(async req=>{
  if(req.headers.get('origin')!==origin)return reply('forbidden',{},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply('forbidden',{},405);
  try{
    const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
    const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if(!token)return reply('forbidden',{},401);
    const {data:{user},error}=await admin.auth.getUser(token);
    if(error||!user)return reply('forbidden',{},401);
    const access=await admin.from('website_admins').select('user_id').eq('user_id',user.id).maybeSingle();
    if(access.error||!access.data)return reply('forbidden',{},403);
    const key=Deno.env.get('SHO_CHECKOUT_LIVE_KEY')||'';
    if(Deno.env.get('SHO_CARD_LINKS_ENABLED')!=='true'||!key.startsWith('rk_live_'))return reply('disabled');
    const {order,fingerprint,action}=await req.json();
    if(action==='available')return reply('ready');
    if(!/^\d{1,20}$/.test(order)||!['create','check'].includes(action))return reply('invalid');
    async function current(){
      const r=await admin.from('website_orders').select('order_code,plan,site_id,status,selections').eq('order_code',order).single();
      if(r.error)throw Error('order');
      return approved(r.data,fingerprint);
    }
    const q=await current();
    const table='website_card_link_slots';
    if(action==='create'){
      const {error}=await admin.from(table).upsert({order_code:order,quote:q.ref},{onConflict:'order_code',ignoreDuplicates:true});
      if(error)throw Error('slot');
    }
    const {data:slot,error:readError}=await admin.from(table).select('*').eq('order_code',order).maybeSingle();
    if(readError||slot&&slot.quote!==q.ref)return reply('review');
    if(!slot)return reply('absent');
    const create=!slot.session_id;
    if(create&&action==='check')return reply('review');
    const expires=Math.floor(Math.min(Date.parse(slot.created_at)+23*3600000,q.deadline)/1000);
    // Never retry an ambiguous creation past Stripe's idempotency retention window.
    if(create&&(!Number.isFinite(expires)||expires-Date.now()/1000<1860))return reply('review');
    const body=form(q,order,origin);
    body.set('expires_at',String(expires));
    const path=create?'':'/'+encodeURIComponent(slot.session_id)+'?expand[]=payment_intent.latest_charge';
    const r=await fetch('https://api.stripe.com/v1/checkout/sessions'+path,{
      method:create?'POST':'GET',signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+key,'Stripe-Version':'2026-12-16.endive',
        ...(create?{'Idempotency-Key':'sho-live-'+slot.id,'Content-Type':'application/x-www-form-urlencoded'}:{})},
      body:create?body:undefined
    });
    if(!r.ok)return reply('review');
    const s=await r.json(),state=inspect(q,s);
    if(state==='mismatch'||(!create&&s.id!==slot.session_id))return reply('review');
    if(create){
      const {error}=await admin.from(table).update({session_id:s.id}).eq('id',slot.id).select('id').single();
      if(error)throw Error('save');
    }
    await current();
    return reply(state,{amount:q.amount,...(state==='open'&&action==='create'?{url:s.url}:{})});
  }catch{return reply('review')}
});
