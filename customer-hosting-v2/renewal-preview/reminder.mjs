import { HOSTING_OFFER } from '../../supabase/functions/_shared/hosting-offer.mjs';
const day=86400000;
const plans=new Map([
 ['monthly',{label:'月額更新プラン',fee:7000,days:[3]}],
 ['annual',{label:'サイト公開維持費',fee:HOSTING_OFFER.renewal_fee_jpy,days:[30,7]}],
]);
export function reminder({plan,chargeAt,acceptedAt,subscriptionId,status,fee,notified=[]},now){
 const rule=plans.get(plan);
 if(!rule||status!=='scheduled'||!subscriptionId||fee!==rule.fee||
    ![chargeAt,acceptedAt,now].every(Number.isSafeInteger)||acceptedAt>now||chargeAt<=now)return null;
 const days=rule.days.find(n=>now>=chargeAt-n*day && now<chargeAt-(n-1)*day);
 if(!days)return null;
 const key=[subscriptionId,plan,chargeAt,days].join(':');
 if(notified.includes(key))return null;
 const when=new Intl.DateTimeFormat('ja-JP',{dateStyle:'long',timeStyle:'short',timeZone:'Asia/Tokyo'}).format(chargeAt);
 return {key,days,text:'【自動通知】'+rule.label+'の更新\n'+when+'（日本時間）に、ご登録のカードで'+fee.toLocaleString('ja-JP')+'円（税込）を自動決済します。継続のお手続きは不要です。停止をご希望の場合は、決済予定時刻までに契約画面で「次回の自動請求を停止」を選んでください。'};
}
