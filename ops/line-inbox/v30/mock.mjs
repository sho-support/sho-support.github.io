import {stripTypeScriptTypes} from 'node:module';
import {createHmac,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {propose} from './rules.mjs';globalThis.propose=propose;
let code=stripTypeScriptTypes(readFileSync('index.ts','utf8').replace(/^import .*$/gm,''));
const rows=new Map(), pushes=[], replies=[];
let links=[], orders=[],handler;
const db={from(t){let id,patch;
 return {select(){return this},eq(k,v){if(k==='message_id')id=v;return this},is(){return this},order(){return this},limit(){return {data:t==='website_orders'?orders:links}},
 maybeSingle(){if(patch&&id){if(rows.get(id).revision)return {data:null};Object.assign(rows.get(id),patch);return {data:rows.get(id)}}return {data:t==='website_settings'?{value:{user_id:'owner'}}:t==='website_sites'?{site_name:'青葉堂'}:orders[0]}},
 upsert(row){if(!rows.has(row.message_id))rows.set(row.message_id,{...row,inquiry_no:rows.size+1});return {}},
 update(value){patch=value;return this},then(f){if(id&&patch)Object.assign(rows.get(id),patch);f({})},
 single(){return {data:rows.get(id)}},insert(){return {}}}
}};
const fakeFetch=async (url,opts)=>{if(url.includes('reply'))replies.push(JSON.parse(opts.body).messages[0].text);return Response.json({displayName:'佐藤'})};
new Function('Deno','fetch','adminClient','getLineMessagingToken','linePush','json','isLineReceiptTestCode',code)({serve:f=>handler=f,env:{get:k=>k==='LINE_CHANNEL_SECRET'?'dummy':''}},fakeFetch,()=>db,()=>true,async(to,text)=>{assert.equal(to,'owner');pushes.push(text);return {ok:true}},v=>Response.json(v),()=>false);
async function send(id,text,userId='buyer',valid=true){
 const body=JSON.stringify({events:[{type:'message',message:{type:'text',text,id},source:{userId,type:'user'},replyToken:'fake'}]});
 const signature=createHmac('sha256','dummy').update(body).digest('base64');
 const r=await handler(new Request('https://example.invalid',{method:'POST',body,headers:{'x-line-signature':valid?signature:'bad'}}));assert.equal(r.status,valid?200:401);if(valid)assert((await r.json()).ok)
}
await send('0','aaa','buyer',false);
await send('1','カレンダーの相談');await send('1','カレンダーの相談');assert.equal(pushes.length,1);assert.match(pushes[0],/カレンダー相談.*佐藤/s);
await send('2','無視','owner');assert.equal(rows.size,1);
orders=[{order_code:'1234',status:'pending_payment',line_user_id:'buyer'}];
await send('3','変更希望');assert.match(pushes.at(-1),/注文 1234/);
await send('4','注文ID:1234 小さい変更');assert.equal(replies.length,0);
orders=[];links=[{site_id:'S123'}];await send('5','更新希望');assert.match(pushes.at(-1),/S123.*青葉堂.*佐藤/s);
links.push({site_id:'S234'});await send('6','どのサイト？');assert.equal(rows.get('6').site_id,null);assert.equal(replies.length,1);
let token='a'.repeat(40);
orders=[{order_code:'1234',status:'pending_line',line_link_token_hash:createHash('sha256').update(token).digest('hex'),plan:'one',amount_from:15000}];
await send('7','注文ID: 1234 連携コード: '+token);assert(!rows.get('7').body.includes(token));assert.equal(replies.length,2);assert.match(pushes.at(-1),/見積り依頼/);
console.log('OK',rows.size,pushes.length,replies.length);
links=[];orders=[];
await send('8','カレンダーはいくら？');
assert.equal(rows.get('8').state,'sent');assert.match(rows.get('8').draft,/2,980/);assert.equal(replies.length,3);
await send('8','カレンダーはいくら？');assert.equal(replies.length,3);
await send('9','ちょっとの変更なら無料にしてくれる？');assert.equal(replies.length,3);
for(const s of ['HPはいくら？','支払方法','維持費'.replace('維持費','公開維持費'),'更新料金は？'])assert(propose(s).auto);
for(const s of ['返金','キャンセル','HP料金は値引きできますか？','HP料金と返金','前と違う','明日までに更新'])assert(!propose(s).auto);
console.log('Fixed FAQ and manual exceptions passed');

for (const text of replies)assert.match(text,/^【自動返信】\n(?!【自動返信】)/);
assert.equal(rows.get('8').draft,replies[2]);
assert(pushes.every(s=>!s.startsWith('【自動返信】')));
assert(!propose('変更したい').draft.includes('【自動返信】'));
console.log('Labels OK');