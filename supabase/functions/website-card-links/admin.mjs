// Mount after rendering the authenticated order list. Never send a message automatically.
export function mountPaymentLink(card,order,client){
 if(order.status!=='pending_payment'||order.contract_state!=='accepted'||order.quote_request?.band_monitor||!order.contract_fingerprint||card.querySelector('[data-card-link]'))return;
 const section=document.createElement('section');
 section.dataset.cardLink='true';
 section.innerHTML='<h3>カード決済</h3><p>振込との重複を避けるため、カード払いの希望と未入金を確認してください。</p><button class="btn" type="button">決済リンクを発行・再表示</button> <button class="btn" type="button">入金状況を確認</button><p role="status"></p><input aria-label="決済URL" readonly hidden style="width:100%">';
 const [create,check]=section.querySelectorAll('button'),status=section.querySelector('[role=status]'),input=section.querySelector('input');
 async function run(action){
   if(action==='create'&&!confirm('注文 '+order.order_code+' のカード決済リンクを発行します。振込がないことを確認しましたか？'))return;
   input.hidden=true;input.value='';create.disabled=check.disabled=true;
   status.textContent='確認中…';
   try{
    const {data,error}=await client.functions.invoke('website-card-links',{body:{action,order:String(order.order_code),fingerprint:order.contract_fingerprint}});
    if(error||!data)throw Error();
    const labels={paid:'Stripe入金済み。注文と金額を照合して受領を記録してください。',open:'未決済',disabled:'本番カード受付は停止中です。',expired:'期限切れです。Stripeで状況を確認してください。',absent:'リンク未発行です。'};
    status.textContent=(data.amount?data.amount.toLocaleString('ja-JP')+'円（税込） ':'')+(labels[data.state]||'Stripeで取引を確認してください。');
    if(action==='create'&&data.state==='open'&&new URL(data.url).origin==='https://checkout.stripe.com'){
      input.value=data.url;input.hidden=false;input.select();
    }
   }catch{status.textContent='確認できません。入金処理をせずStripeをご確認ください。'}
   finally{create.disabled=check.disabled=false;}
 }
 create.onclick=()=>run('create');check.onclick=()=>run('check');card.append(section);
}
