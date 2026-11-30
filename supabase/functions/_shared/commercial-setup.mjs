import {HOSTING_OFFER,HOSTING_RESTORATION} from './hosting-offer.mjs';
import {isTestBankMessage} from './bank-transfer.mjs';
export const DEFAULT_TERMS=Object.freeze({
 hosting:'SHO管理の標準URL・HTTPS・静的サイト配信・公開版保管と障害時復旧対応。契約期間中はサーバー変更を理由にURLを変更しません。永久利用権や完全無停止は保証しません。',
 cancellation:'振込前は、見積りに同意した後でも公式LINEで無料でキャンセルできます。公開・納品前のお客様都合の解約では、事前に合意した完了工程の対価と、事前に同意された取消不能な外部実費のみを、重複なく法令で許される範囲で精算します。着手前の制作料金は0円です。解約に伴う違約金や予定損害賠償額は、同種の消費者契約で生じる平均的な損害額を上限とします。内訳を示し、残額を返金します。返金の振込手数料は当方が負担します。お客様が最終承認した内容を公開または納品した後は、お客様都合による制作料金の返金は原則お受けしません。未提供の有料維持・更新の料金は別途精算します。仕様との不一致や当方の事情がある場合の修正、減額、解除・返金、損害賠償など、法令上の権利は妨げません。',
 handover:`継続の申込みと入金がない場合は、満了時に公開を停止します。継続しない旨のご連絡は任意です。完成ファイルと素材・利用権・設定説明を引き渡します。SHOドメイン所有権の移転は含みません。接続代行は別見積り。満了後${HOSTING_RESTORATION.handover_days}日間は引き渡し確認用に保管します。`,
 rights:'お客様提供素材の権利はお客様に帰属します。共通テンプレート・第三者素材は各利用権に従います。独占的著作権の一括移転やAI生成物への著作権発生は保証しません。',
 data:`制作・運営に必要な範囲で指定事業者へ処理を委託します。引き渡し確認は満了後${HOSTING_RESTORATION.handover_days}日間です。標準復元のために保管するのは最終公開版です。満了後${HOSTING_RESTORATION.request_days}日間、期限内の復元申込みがある場合は案内した支払期限まで保管します。不要な情報は順次削除し、取引記録とバックアップは所定の保管期間に従います。`,
 backup:'完成ファイルを世代保管し、DB・素材を暗号化して別保管します。復元確認を含む運用を行います。完全無停止・復旧時間・データ損失ゼロは保証しません。',
 support:'公式LINEで受け付け、2営業日以内の一次回答を目標とします。24時間有人対応・復旧時間保証は含みません。内容更新・大幅変更は別料金です。',
 update_billing:'初回の有料更新は公開日から1か月分で、期間内の通常更新は8回までです。未使用回数の繰越はありません。継続時は事前に別途申込みと入金を確認し、自動継続・自動課金しません。'});
const clean=(x,min,max,label)=>{if(typeof x!=='string'||x.trim().length<min||x.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(x)||/(?:__UNSET__|架空|テスト用|example\.com|XXXX)/i.test(x))throw Error(label+'を実際の情報で入力してください。');return x.trim();};
export function makeSalesSettings(body,actor,now=new Date()){
 const enabled=body.enable===true,s=body.seller||{},bank=String(body.bank_message||'').trim(),reference=String(body.backup_reference||'').trim();
 const bankIsTest=body.bank_is_test===true||isTestBankMessage(bank);
 if(enabled&&bankIsTest)throw Error('テスト用の振込先では販売条件を確定できません。本番の口座へ差し替えてください。');
 if(bank.length>800||reference.length>240)throw Error('入力文字数が上限を超えています。');
 const seller={};for(const[k,max]of Object.entries({legal_name:100,address:240,phone:40,contact:180}))seller[k]=String(s[k]||'').trim().slice(0,max);
 const terms={...DEFAULT_TERMS};
 for(const k of Object.keys(DEFAULT_TERMS))if(typeof body.terms?.[k]==='string')terms[k]=body.terms[k].trim();
 let provider='__UNSET__';
 if(enabled){
  clean(seller.legal_name,2,100,'事業者氏名');clean(seller.address,8,240,'所在地');clean(seller.phone,8,40,'電話番号');clean(seller.contact,5,180,'問い合わせ先');
  if(!/^[+\d()\-\s]{8,40}$/.test(seller.phone))throw Error('電話番号の形式を確認してください。');
  clean(bank,15,800,'振込先');clean(reference,8,240,'別保管・復元確認の記録');
  if(body.confirm_terms!==true||body.confirm_disclosure!==true||body.confirm_backup!==true)throw Error('販売条件・事業者情報の開示・バックアップの実施確認が必要です。');
  for(const[k,v]of Object.entries(terms))clean(v,12,450,k);
  provider='事業者：'+seller.legal_name+'／所在地：'+seller.address+'／電話：'+seller.phone+'／問い合わせ：'+seller.contact+'。請求時は契約判断前に遅滞なく開示します。';
 }
 return {seller,bank,bank_is_test:bankIsTest,backup:{reference,attested:enabled,attested_by:enabled?actor:null,attested_at:enabled?now.toISOString():null},policy:{schema:1,enabled,version:HOSTING_OFFER.version+'-'+now.getTime(),approved_by:enabled?actor:null,approved_at:enabled?now.toISOString():null,hosting:Object.fromEntries(Object.entries(HOSTING_OFFER).filter(([k])=>k!=='version')),restoration:{...HOSTING_RESTORATION},terms:{provider,...terms}}};
}
