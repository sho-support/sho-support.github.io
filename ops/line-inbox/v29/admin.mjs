import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {propose} from './rules.mjs';
const source=stripTypeScriptTypes(readFileSync('api.ts','utf8').replace(/^import .*$/gm,''));
let role=false,requests=0,handler;
const msg={inquiry_no:1,body:'HP料金',state:'new',revision:0,recipient_id:'mock',send_key:'stable'};
const db={auth:{getUser:()=>({data:{user:{id:'mock'}}})},from(t){
 let patch,ok=true;
 return {select(){return this},eq(k,v){if(t!=='website_admins'&&msg[k]!==v)ok=false;return this},update(x){patch=x;return this},maybeSingle(){if(t==='website_admins')return {data:role?{}:null};if(patch&&ok)Object.assign(msg,patch);return {data:ok?{...msg}:null}},single(){return this.maybeSingle()}}
}};
new Function('Deno','adminClient','linePush','propose',source)({serve:f=>handler=f},()=>db,async(to,text,k)=>{assert.equal(to,'mock');assert.equal(text,'本文');assert.equal(k,'stable');requests++;return {ok:true}},propose);
async function call(body){return handler(new Request('https://example.invalid',{method:'POST',headers:{origin:'https://sho-web-support-preview.zodiac-suu.workers.dev',authorization:'Bearer dummy'},body:JSON.stringify({id:1,revision:0,draft:'本文',memo:'内密',...body})}))}
assert.equal((await call({action:'list'})).status,403);
role=true;
assert.equal((await call({action:'send'})).status,400);
assert.equal((await (await call({action:'save',state:'review'})).json()).ok,true);assert.equal(requests,0);
assert((await (await call({action:'send',confirm:true})).json()).error);
const send={action:'send',confirm:true,revision:1};
assert((await (await call(send)).json()).ok);assert.equal(msg.state,'sent');assert((await (await call(send)).json()).error);assert.equal(requests,1);
console.log('Admin authorization, draft, approval, revision and replay checks passed');