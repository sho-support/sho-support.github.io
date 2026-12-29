// Manual settlement only. Never mark paid from a browser redirect.
import {acceptedOrder} from '../website-card-test/core.mjs';
export function approved(order,fingerprint,now=Date.now()){
 const q=acceptedOrder(order,now);
 if(q.ref!==fingerprint||!/^\d{1,20}$/.test(order.order_code))throw Error('quote');
 return q;
}
export function form(q,code,origin){
 return new URLSearchParams({
  mode:'payment','allowed_payment_method_types[0]':'card',
  'line_items[0][quantity]':'1','line_items[0][price_data][currency]':'jpy',
  'line_items[0][price_data][unit_amount]':String(q.amount),
  'line_items[0][price_data][tax_behavior]':'inclusive',
  'line_items[0][price_data][product_data][name]':'SHO WEB SUPPORT '+q.label+'（税込） #'+code,
  client_reference_id:q.ref,'metadata[quote]':q.ref,'payment_intent_data[metadata][quote]':q.ref,
  'metadata[order_code]':code, 'payment_intent_data[metadata][order_code]':code,
  success_url:origin+'/website-payment.html#card-received',cancel_url:origin+'/website-payment.html#card-cancelled'
 });
}
export function inspect(q,s){
 if(s.livemode!==true||!/^cs_live_[a-zA-Z0-9]+$/.test(s.id)||s.mode!=='payment'||
 s.client_reference_id!==q.ref||s.metadata?.quote!==q.ref||s.amount_total!==q.amount||s.currency!=='jpy')return 'mismatch';
 if(s.status==='expired'&&s.payment_status==='unpaid')return 'expired';
 if(s.status==='open'&&s.payment_status==='unpaid'&&s.url&&new URL(s.url).origin==='https://checkout.stripe.com')return 'open';
 const p=s.payment_intent,c=p?.latest_charge;
 if(s.status!=='complete'||s.payment_status!=='paid'||!p?.livemode||p.status!=='succeeded'||p.metadata?.quote!==q.ref||
 p.currency!=='jpy'||p.amount_received!==q.amount||!c?.livemode||c.payment_intent!==p.id||c.paid!==true||
 c.currency!=='jpy'||c.amount_captured!==q.amount||c.disputed!==false||c.refunded!==false||c.amount_refunded!==0)return 'review';
 return 'paid';
}
