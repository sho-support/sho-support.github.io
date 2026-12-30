import {adminClient,linePush} from '../_shared/website.ts';
import {planOf,offer,agree,checkout,readSession,inspect,notification} from './core.mjs';
const origin='https://sho-web-support-preview.zodiac-suu.workers.dev';
const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers});
const now=()=>Math.floor(Date.now()/1000);
function ok(result:any){if(result.error)throw Error('database');return result.data}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({},405);
 const bearer=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
 if(!bearer)return reply({},401);
 const env=(k:string)=>Deno.env.get(k)||'';
 const live=env('SHO_RECURRING_MODE')==='live',stage=env('SHO_RECURRING_MODE')==='sandbox';
 const key=env(live?'SHO_CHECKOUT_LIVE_KEY':'SHO_CHECKOUT_TEST_KEY');
 if(live&&(env('SHO_RECURRING_RELEASE')!== 'sho-card-20261230-v1'))return reply({error:'disabled'});
 if(!(live||stage)||!key.startsWith(live?'rk_live_':'rk_test_'))return reply({error:'disabled'});
 const db=adminClient(),table=()=>db.from('sho_card_contracts');
 async function stripe(path:string,data?:URLSearchParams,id?:string){
  const res=await fetch('https://api.stripe.com/v1/'+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+key,'Stripe-Version':'2026-12-16.endive',...(id?{'Idempotency-Key':id}:{})},body:data,signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw Error('stripe');
  return res.json();
 }
 async function write(row:any,patch:any){
  return ok(await table().update({...patch,revision:row.revision+1}).eq('id',row.id).eq('revision',row.revision).select('*').single());
 }
 async function sync(row:any){
  if(!row.session_id){
   if(Date.parse(row.accepted_at)<Date.now()-1650000)throw Error('review');
   const session=await stripe('checkout/sessions',checkout(row,origin),'sho-sub-'+row.id);
   if(!session.id?.startsWith(live?'cs_live_':'cs_test_'))throw Error('mode');
   row=await write(row,{session_id:session.id});
  }
  if(!row.sub_id){
   const result=readSession(row,await stripe('checkout/sessions/'+row.session_id));
   if(result.url)return {...row,url:result.url};
   row=await write(row,result);
   if(!row.sub_id)return row;
  }
  const state=inspect(row,await stripe('subscriptions/'+row.sub_id+'?expand[]=latest_invoice'));
  return Object.keys(state).some(k=>row[k]!==state[k])?await write(row,state):row;
 }
 async function notify(row:any){
  const n=notification(row,now());if(!n)return;
  const link=ok(await db.from('website_line_links').select('line_user_id').eq('site_id',row.site_id).single());
  const order=ok(await db.from('website_orders').select('line_user_id').eq('site_id',row.site_id).single());
  if(!link.line_user_id||link.line_user_id!==order.line_user_id)throw Error('line');
  const notes=()=>db.from('sho_card_notices');
  const match={contract:row.id,due:row.next_at,kind:n.kind};
  ok(await notes().upsert(match,{onConflict:'contract,due,kind',ignoreDuplicates:true}));
  const item=ok(await notes().select('*').match(match).single());
  if(item.accepted_at)return;
  if(Date.parse(item.created_at)<Date.now()-23*3600000)throw Error('delivery_review');
  const result=await linePush(link.line_user_id,n.text+'\nSITE ID '+row.site_id+'\n'+origin+'/website-recurring.html?site='+encodeURIComponent(row.site_id),item.retry_key);
  if(!('ok' in result)||!result.ok)throw Error('line');
  ok(await notes().update({accepted_at:new Date().toISOString()}).match(match));
 }
 try{
  const b=await req.json();
  if(b.action==='sync'){
   if(!/^[0-9a-f-]{36}$/.test(bearer)||!ok(await db.from('sho_card_scheduler').delete().eq('ticket',bearer).gt('valid_until',new Date().toISOString()).select('request_id').maybeSingle()))return reply({},403);
   const rows=ok(await table().select('*').eq('live',live).in('state',['active','pending','failed','stopping']).not('session_id','is',null).order('id').limit(101));
   let failed=0;
   // Ten at a time to avoid exhausting the worker on slow network responses.
   for(let i=0;i<Math.min(rows.length,100);i+=10){
    await Promise.all(rows.slice(i,i+10).map(async (row:any)=>{
      try{await notify(await sync(row))}catch{failed++}
    }));
   }
   return reply({failed,overflow:rows.length>100},failed||rows.length>100?503:200);
  }
  if(req.headers.get('origin')!==origin)return reply({},403);
  const {data:{user},error}=await db.auth.getUser(bearer);
  if(error||!user)return reply({},401);
  if(b.action==='available')return reply({available:true,live});
  const site=String(b.site||'');if(!/^[a-zA-Z0-9_-]{3,32}$/.test(site))return reply({},400);
  if(!ok(await db.from('website_site_users').select('site_id').eq('site_id',site).eq('user_id',user.id).eq('role','owner').maybeSingle()))return reply({},403);
  planOf(b.plan);
  let row=ok(await table().select('*').eq('site_id',site).eq('live',live).eq('plan',b.plan).not('state','in','(expired,ended)').maybeSingle());
  if(row){
   if(row.owner_id!==user.id)return reply({},403);
   row=await sync(row);
   if(b.action==='stop'){
    if(b.confirm!==true||row.id!==b.id||!row.sub_id||!['active','failed'].includes(row.state))return reply({error:'reconfirm'});
    const stop=await stripe('subscriptions/'+row.sub_id,new URLSearchParams({cancel_at_period_end:'true'}),'sho-stop-'+row.id);
    if(stop.id!==row.sub_id||!stop.cancel_at_period_end)throw Error('stop');
    row=await write(row,{state:'stopping'});
   }
  }else{
   if(!['view','enroll'].includes(b.action))return reply({},400);
   const data=ok(await db.from('website_sites').select('site_id,status,published_at,update_free_until').eq('site_id',site).single());
   const order=ok(await db.from('website_orders').select('plan,site_id,status,line_user_id,selections,update_free_until').eq('site_id',site).single());
   const link=ok(await db.from('website_line_links').select('line_user_id').eq('site_id',site).single());
   if(!link.line_user_id||order.line_user_id!==link.line_user_id)throw Error('line');
   if(ok(await table().select('id').eq('site_id',site).eq('live',live).eq('plan',b.plan).eq('state','ended').limit(1)).length)throw Error('review');
   const quote=offer(data,order,b.plan,now());
   if(b.action==='view')return reply({quote,live});
   agree(quote,b);
   const {site:site_id,...fields}=quote;
   row=await sync(ok(await table().insert({...fields,site_id,owner_id:user.id,live}).select('*').single()));
  }
  return reply({id:row.id,state:row.state,live,next:row.next_at,paid:row.paid_until,url:row.url});
 }catch(e){return reply({error:e instanceof Error&&['line','reconfirm','review','not_eligible'].includes(e.message)?e.message:'unavailable'})}
});