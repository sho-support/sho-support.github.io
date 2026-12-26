import {readFileSync,writeFileSync} from 'node:fs';
export function buildGuns(destination){
 const base='optional/band/';
 const read=name=>readFileSync(base+name,'utf8');
 const page=read('index.html')
 .replace('<title>バンドの予定</title>', '<title>Guns N’ Loses ｜ 予定表</title>')
 .replace(/<header><h1>バンドの予定[\s\S]*?<\/p>/,()=>read('guns-header.html'))
 .replace("site_id=new URLSearchParams(location.search).get('site')","site_id='guns-n-loses'")
 .replace("location.replace('/website-login.html')","location.replace(location.pathname)")
 .replace("if(event==='SIGNED_OUT')failed()","if(event==='SIGNED_OUT'){clear();location.replace(location.pathname)}")
 .replace(/try\{const s=await requireWebsiteSession\(\);[^\n]+/,()=>read('guns-access.js'));
 if(!page.includes("site_id='guns-n-loses'")||!page.includes('id="loginBand"')||!page.includes('guns_manage'))throw Error('Incomplete band template');
 writeFileSync(destination,page)
}