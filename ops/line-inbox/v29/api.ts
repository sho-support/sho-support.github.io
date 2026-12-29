import {adminClient,linePush} from '../_shared/website.ts';
import {propose} from './rules.mjs';
const origin='https://sho-web-support-preview.zodiac-suu.workers.dev';
const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Cache-Control':'no-store'};
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers});
const fields='inquiry_no,site_id,order_code,site_name,display_name,received_at,notified_at,body,state,draft,memo,revision,sent_at';
function checked(r:any){if(r.error)throw Error('database');return r.data}
Deno.serve(async req=>{
 if(req.headers.get('origin')!==origin)return reply({},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({},405);
 try{
 const db=adminClient(),token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
 if(!token)return reply({},401);
 const {data:{user},error}=await db.auth.getUser(token);
 if(error||!user)return reply({},401);
 if(!checked(await db.from('website_admins').select('user_id').eq('user_id',user.id).maybeSingle()))return reply({},403);
 const b=await req.json(), inbox=()=>db.from('website_line_inbox');
 if(b.action==='list'){
   let q=inbox().select(fields).order('inquiry_no',{ascending:false}).limit(41);
   if(b.filter==='open')q=q.in('state',['new','review','sending']);
   if(b.filter==='done')q=q.in('state',['done','sent']);
   if(Number.isSafeInteger(b.before)&&b.before>0)q=q.lt('inquiry_no',b.before);
   const term=String(b.term||'').trim().replace(/[^\p{L}\p{N}ー-]/gu,'').slice(0,60);
   if(b.term&&!term)return reply({items:[]});
   if(term)q=q.or(['display_name','site_name','site_id','order_code','body'].map(k=>k+'.ilike.*'+term+'*').concat(/^\d{1,12}$/.test(term)?['inquiry_no.eq.'+term]:[]).join(','));
   const rows=checked(await q);
   return reply({more:rows.length>40,items:rows.slice(0,40).map((r:any)=>({...propose(r.body),suggestion:propose(r.body).draft,...r}))});
 }
 if(!Number.isSafeInteger(b.id)||b.id<1)return reply({},400);
 const m=checked(await inbox().select(fields+',recipient_id,sender_hash,send_started,send_key').eq('inquiry_no',b.id).maybeSingle());
 if(!m)return reply({},404);
 if(b.action==='detail'){
   const history=checked(await inbox().select('inquiry_no,received_at,body,state,draft').eq('sender_hash',m.sender_hash).lt('inquiry_no',b.id).order('inquiry_no',{ascending:false}).limit(5));
   const oquery=db.from('website_orders').select('order_code,site_id,plan,status,update_plan,selections');
   const o=m.order_code?checked(await oquery.eq('order_code',m.order_code).maybeSingle()):m.site_id?checked(await oquery.eq('site_id',m.site_id).maybeSingle()):null;
   const siteId=m.site_id||o?.site_id;
   const site=siteId?checked(await db.from('website_sites').select('site_id,site_name,status,update_free_until,adjustment_free_until,published_at').eq('site_id',siteId).maybeSingle()):null;
   const updates=site?checked(await db.from('website_update_requests').select('created_at,status,billing_category').eq('site_id',siteId).order('created_at',{ascending:false}).limit(5)):[];
   const quote=o?.selections?.commercial_quote;
   return reply({history,site,updates,order:o?{code:o.order_code,plan:o.plan,status:o.status,update:o.update_plan,consent:quote?.state,amount:quote?.snapshot?.initial_total_jpy}:null,canSend:!!m.recipient_id});
 }
 const conflict=()=>reply({error:'別の操作で変更されました。再読込してください。'});
 if(m.revision!==b.revision||m.state==='sent')return conflict();
 const draft=String(b.draft||'').trim(),memo=String(b.memo||'').trim();
 if(draft.length>1500||memo.length>1000)return reply({},400);
 async function write(patch:any){return checked(await inbox().update({...patch,revision:m.revision+1}).eq('inquiry_no',b.id).eq('revision',m.revision).select('inquiry_no').maybeSingle())}
 if(b.action==='save'&&['done','review'].includes(b.state)&&m.state!=='sending'){
   return (await write({state:b.state,draft,memo}))?reply({ok:true}):conflict();
 }
 if(b.action!=='send'||b.confirm!==true||!m.recipient_id||!draft||m.state==='done')return reply({},400);
 const retry=m.state==='sending';
 if(retry&&(m.draft!==draft||Date.now()-Date.parse(m.send_started)>23*3600000))return reply({error:'送信結果は公式LINEで確認してください。再送できません。'});
 if(!await write({state:'sending',draft,memo,send_started:m.send_started||new Date().toISOString()}))return conflict();
 const result=await linePush(m.recipient_id,draft,m.send_key).catch(()=>null);
 if(!result||!('ok' in result)||!result.ok)return reply({error:'送信を確認できません。再読込後に公式LINEで確認してください。'});
 checked(await inbox().update({state:'sent',sent_at:new Date().toISOString(),revision:m.revision+2}).eq('inquiry_no',b.id).eq('state','sending').select('inquiry_no').single());
 return reply({ok:true});
 }catch{return reply({error:'処理結果を確認できません。再読込してください。'})}
});