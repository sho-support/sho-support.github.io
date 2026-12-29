// Only a verified order returned by the server may supply amounts.
const plans = new Map([['one',['1ページ',15000]],['semi',['セミオーダー',22000]],['full',['フルオーダー',30000]]]);
export function acceptedOrder(order, now=Date.now()) {
  const c=order?.selections?.commercial_quote, q=c?.snapshot, plan=plans.get(order?.plan);
  if(!plan || order.status!=='pending_payment' || order.site_id || c?.state!=='accepted' ||
     !c.accepted_at || !/^[a-f0-9]{64}$/.test(c.fingerprint) || !q || q.schema!==1 ||
     q.order_code!==order.order_code || q.plan!==order.plan || q.request?.band_monitor ||
     q.offer_kind==='band_monitor') throw Error('quote');
  const deadline=Date.parse(q.payment_deadline+'T23:59:59+09:00');
  if(!Number.isFinite(deadline)||deadline<=now) throw Error('expired');
  const parts=[q.production_amount_jpy,q.hosting_initial_fee_jpy,q.update_initial_fee_jpy];
  if(parts.some(x=>!Number.isSafeInteger(x)||x<0)||parts[0]<plan[1]||
     parts.reduce((a,b)=>a+b,0)!==q.initial_total_jpy||q.initial_total_jpy>3000000||
     Number(order.selections.final_quote_amount)!==q.initial_total_jpy) throw Error('amount');
  return {amount:q.initial_total_jpy,label:plan[0],ref:c.fingerprint,deadline};
}
export function specimen(plan,nonce) {
  const item=plans.get(plan);
  if(!item||!/^[a-f0-9-]{36}$/.test(nonce)) throw Error('test');
  return {amount:item[1],label:item[0],ref:'sample-'+plan+'-'+nonce,deadline:Infinity};
}
export function checkout(q,origin,now=Date.now()){
  const expires=Math.floor(Math.min(Math.ceil(now/3600000)*3600000+3600000,q.deadline)/1000);
  if(expires-now/1000<1860) throw Error('expired');
  const back=origin+'/admin/readiness.html';
  return new URLSearchParams({
    mode:'payment','allowed_payment_method_types[0]':'card',
    'line_items[0][quantity]':'1','line_items[0][price_data][currency]':'jpy',
    'line_items[0][price_data][unit_amount]':String(q.amount),
    'line_items[0][price_data][tax_behavior]':'inclusive',
    'line_items[0][price_data][product_data][name]':'【テスト】HP制作・'+q.label+'（税込）',
    client_reference_id:q.ref,'metadata[quote]':q.ref,'payment_intent_data[metadata][quote]':q.ref,
    expires_at:String(expires),success_url:back+'#card-check',cancel_url:back+'#card-check'
  });
}
export function reconcile(q,s){
  if(s.livemode!==false||!s.id?.startsWith('cs_test_')||s.mode!=='payment'||s.client_reference_id!==q.ref||
     s.metadata?.quote!==q.ref||s.currency!=='jpy'||s.amount_total!==q.amount) return 'mismatch';
  if(s.status==='expired') return 'expired';
  const p=s.payment_intent;
  if(s.payment_status!=='paid'||s.status!=='complete')return p?.last_payment_error?'failed':'unpaid';
  if(!p||p.status!=='succeeded'||p.amount_received!==q.amount||p.currency!=='jpy'||p.livemode!==false||
    p.metadata?.quote!==q.ref)return 'mismatch';
  const c=p.latest_charge;
  if(!c||c.payment_intent!==p.id||c.livemode!==false||c.paid!==true||c.currency!=='jpy'||
     c.amount_captured!==q.amount||c.disputed!==false||!Number.isSafeInteger(c.amount_refunded))return 'review';
  if(c.refunded||c.amount_refunded>0)return c.amount_refunded===q.amount?'refunded':'review';
  return 'paid';
}
