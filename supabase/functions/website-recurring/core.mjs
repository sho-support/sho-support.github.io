export const version='sho-card-20261230-v1';
export const plans=Object.freeze({
  monthly:{fee:7000,label:'通常更新（月8回まで）',interval:'month',days:[3]},
  annual:{fee:6000,label:'サイト公開維持費',interval:'year',days:[30,7]}
});
export const day=86400;
export function planOf(name){
 if(!Object.hasOwn(plans,name))throw Error('invalid_plan');
 return plans[name];
}
export function afterMonths(iso,months){
 const d=new Date(iso),date=d.getUTCDate();
 d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months);
 d.setUTCDate(Math.min(date,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()));
 return Math.ceil(d.getTime()/1000);
}
export function offer(site,order,name,now){
 const p=planOf(name);
 if(site.status!=='live'||!site.published_at||site.site_id!==order.site_id||order.status!=='site_created'||!order.line_user_id)throw Error('not_eligible');
 const prepaid=order.plan==='one'&&order.selections?.commercial_quote?.snapshot?.update_initial_fee_jpy===7000;
 const months=name==='annual'?12:prepaid?1:['full','semi'].includes(order.plan)?3:0;
 const until=name==='monthly'?Math.ceil(Date.parse(site.update_free_until||order.update_free_until||'1970-01-01')/1000):0;
 const end=Math.max(afterMonths(site.published_at,months),until);
 if(!Number.isSafeInteger(end)||end<1)throw Error('invalid_period');
 // First-term migration only. Never guess whether an existing customer has paid for another term.
 if(name==='annual'&&end<=now)throw Error('review');
 if(end>now&&end-now<=(Math.min(...p.days)+1)*day)throw Error('review');
 return {site:site.site_id,plan:name,amount:p.fee,first:end>now?end:0,version};
}
export function agree(expected,submitted){
 if(submitted.accept!==true||!['site','plan','first','amount','version'].every(k=>submitted[k]===expected[k]))throw Error('reconfirm');
}
export function checkout(row,origin){
 const p=planOf(row.plan),ref=row.id;
 if(row.version!==version||row.amount!==p.fee||!row.accepted_at)throw Error('consent');
 const back=origin+'/website-recurring.html?site='+encodeURIComponent(row.site_id);
 const data=new URLSearchParams({mode:'subscription','allowed_payment_method_types[0]':'card',
  'line_items[0][quantity]':'1','line_items[0][price_data][currency]':'jpy',
  'line_items[0][price_data][unit_amount]':String(p.fee),
  'line_items[0][price_data][tax_behavior]':'inclusive',
  'line_items[0][price_data][product_data][name]':(row.live?'':'【テスト】')+'SHO '+p.label+'（税込）',
  'line_items[0][price_data][recurring][interval]':p.interval,
  'subscription_data[metadata][sho_contract]':ref,'metadata[sho_contract]':ref,
  client_reference_id:ref,success_url:back+'&return=success',cancel_url:back+'&return=cancel',
  expires_at:String(Math.floor(Date.parse(row.accepted_at)/1000)+3600)});
 if(row.first)data.set('subscription_data[trial_end]',String(row.first));
 return data;
}
export function readSession(r,s){
 if(s.id!==r.session_id||s.livemode!==r.live||s.mode!=='subscription'||s.client_reference_id!==r.id||s.metadata?.sho_contract!==r.id)throw Error('session');
 if(s.status==='expired')return {state:'expired'};
 if(s.status==='open'&&new URL(s.url).origin==='https://checkout.stripe.com')return {state:'pending',url:s.url};
 if(s.status!=='complete'||!/^sub_[a-zA-Z0-9]+$/.test(s.subscription)||!/^cus_[a-zA-Z0-9]+$/.test(s.customer))throw Error('incomplete');
 return {sub_id:s.subscription,customer_id:s.customer};
}
export function inspect(r,s){
 const p=planOf(r.plan),it=s.items?.data?.[0],price=it?.price;
 if(s.livemode!==r.live||s.id!==r.sub_id||s.customer!==r.customer_id||s.metadata?.sho_contract!==r.id||
    s.collection_method!=='charge_automatically'||s.currency!=='jpy'||s.items?.data?.length!==1||s.items.has_more||
    it.quantity!==1||price?.unit_amount!==p.fee||price.currency!=='jpy'||price.tax_behavior!=='inclusive'||
    price.recurring?.interval!==p.interval||price.recurring.interval_count!==1||s.discounts?.length||
    !Number.isSafeInteger(it.current_period_end)||r.amount!==p.fee)throw Error('subscription');
 const next=it.current_period_end;
 if(s.status==='canceled')return {state:'ended',next_at:null};
 if(['past_due','unpaid','incomplete','incomplete_expired'].includes(s.status))return {state:'failed',next_at:next};
 if(!['trialing','active'].includes(s.status)||s.pause_collection)throw Error('review');
 if(s.status==='trialing'&&(!r.first||r.first!==s.trial_end||next!==s.trial_end))throw Error('trial');
 if(s.status==='active'){
  const i=s.latest_invoice;
  if(i?.status!=='paid'||i.livemode!==r.live||i.customer!==s.customer||i.currency!=='jpy'||i.total!==p.fee||
    i.amount_paid!==p.fee||i.amount_due!==p.fee||i.amount_remaining!==0||
    i.parent?.subscription_details?.subscription!==s.id||i.lines?.data?.length!==1||
    !Number.isSafeInteger(it.current_period_start)||it.current_period_start>=next||!/^in_[A-Za-z0-9]+$/.test(i.id)||
    i.lines.data[0].period?.start!==it.current_period_start||i.lines.data[0].period?.end!==next||i.lines.data[0].amount!==p.fee)throw Error('invoice');
 }
 return {state:s.cancel_at_period_end||s.cancel_at?'stopping':'active',next_at:next,
   ...(s.status==='active'?{paid_from:it.current_period_start,paid_until:next,invoice_id:s.latest_invoice.id}:{})};
}
export function notification(row,now){
 const p=planOf(row.plan);
 if(!row.live||!row.sub_id||!row.next_at)return null;
 const fee=p.fee.toLocaleString('ja-JP')+'円（税込）';
 if(row.state==='failed')return {kind:'failed',text:'【自動通知】'+p.label+'の決済を確認できませんでした。カードの状況をご確認のうえ、公式LINEにご相談ください。'};
 if(row.state!=='active'||now>=row.next_at)return null;
 const n=p.days.find(d=>row.next_at-now<=d*day&&row.next_at-now>(d-1)*day);
 if(!n)return null;
 const when=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',dateStyle:'long',timeStyle:'short'}).format(row.next_at*1000);
 return {kind:'before_'+n,text:'【自動通知】'+p.label+'\n'+when+'（日本時間）に'+fee+'をカードで自動決済します。継続の操作は不要です。停止する場合は決済前に契約画面からお手続きください。'};
}