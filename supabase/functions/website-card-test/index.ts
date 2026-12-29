import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {acceptedOrder, checkout, reconcile, specimen} from './core.mjs';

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
    const key=Deno.env.get('SHO_CHECKOUT_TEST_KEY')||'';
    if(!/^(rk|sk)_test_/.test(key))return reply('unconfigured');
    const b=await req.json();
    if(b.action==='ready')return reply('configured');
    if(!['create','check'].includes(b.action))return reply('invalid',{},400);
    let q;
    if(b.order){
      if(!/^[0-9]{1,20}$/.test(b.order))return reply('invalid');
      const {data,error}=await admin.from('website_orders').select('order_code,plan,site_id,status,selections').eq('order_code',b.order).maybeSingle();
      if(error||!data)return reply('invalid');
      q=acceptedOrder(data);
    }else q=specimen(b.plan,b.nonce);
    const create=b.action==='create';
    if(!create&&!/^cs_test_[a-zA-Z0-9]{8,180}$/.test(b.session))return reply('invalid');
    const path=create?'':'/'+b.session+'?expand[]=payment_intent.latest_charge';
    const result=await fetch('https://api.stripe.com/v1/checkout/sessions'+path,{
      method:create?'POST':'GET',signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+key,'Stripe-Version':'2026-12-16.endive',
        ...(create?{'Idempotency-Key':'sho-test-'+q.ref,'Content-Type':'application/x-www-form-urlencoded'}:{})},
      body:create?checkout(q,origin):undefined
    });
    if(!result.ok)return reply('stripe_error');
    const session=await result.json(),state=reconcile(q,session);
    if(state==='mismatch'||(!create&&session.id!==b.session))return reply('mismatch');
    if(!create)return reply(state,{amount:q.amount});
    if(state!=='unpaid'||new URL(session.url).origin!=='https://checkout.stripe.com')return reply('invalid');
    return reply('created',{session:session.id,url:session.url,amount:q.amount});
  }catch(e){
    return reply(e instanceof Error&&['amount','quote','expired','test'].includes(e.message)?'invalid':'unavailable');
  }
});
