const key='calendar-session:'+site_id;
let ticket='';
try{ticket=sessionStorage.getItem(key)||''}catch{}
const tell=s=>$('#status').textContent=s;
function exitPin(message=''){
 try{sessionStorage.removeItem(key)}catch{}
 ticket='';clear();$('#names').replaceChildren();$('#pinBox').hidden=false;$('#pinLogin').hidden=false;$('#logout').hidden=$('#pick').hidden=true;tell(message)
}
async function api(action,payload={}){
 const {data,error}=await db.rpc('calendar_pin',{workspace:site_id,action,ticket,payload});
 if(error)throw error;
 if(!data){if(action!=='login')exitPin('もう一度番号を入力してください。');throw Error('denied')}
 return data
}
async function enter(info){
 if(info.ticket)ticket=info.ticket;
 $('#logout').hidden=false;
 if(!info.actor){
  $('#pinLogin').hidden=true;$('#pick').hidden=false;$('#names').replaceChildren();
  for(const person of info.people){
   const btn=add($('#names'),'button',person.nickname);
   btn.style.cssText='width:100%;margin-top:8px;overflow-wrap:anywhere';
   btn.onclick=async()=>{try{await enter(await api('choose',{id:person.user_id}))}catch{exitPin('再度お試しください。')}}
  }
  return
 }
 user=info.actor;$('#pinBox').hidden=true;
 try{sessionStorage.setItem(key,ticket)}catch{}
 await load(today)
}
$('#pinLogin').onsubmit=async e=>{
 e.preventDefault();const btn=e.target.querySelector('button');btn.disabled=true;tell('');
 const pin=$('#pin').value;$('#pin').value='';
 try{await enter(await api('login',{pin}))}
 catch(err){exitPin(err.message==='denied'?'番号を確認してください。5回間違えた場合は5分後にお試しください。':'接続できません。再度お試しください。')}
 finally{btn.disabled=false}
};
$('#logout').onclick=async()=>{const done=api('logout').catch(()=>{});exitPin();await done;location.reload()};
if(ticket){try{await enter(await api('resume'))}catch{exitPin('もう一度番号を入力してください。')}}else exitPin();
document.addEventListener('visibilitychange',async()=>{
 if(!document.hidden&&ticket&&user){try{await api('resume')}catch{exitPin('再度ログインしてください。')}}
});