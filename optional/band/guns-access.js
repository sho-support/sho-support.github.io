const notice=t=>$('#status').textContent=t;
let signup=false;
$('#switchMode').onclick=()=>{
 signup=!signup;
 $('#switchMode').textContent=signup?'ログインに戻る':'初めての方はアカウントを作成';
 $('#go').textContent=signup?'確認メールを送る':'ログイン';
 $('#pwd').autocomplete=signup?'new-password':'current-password';
 $('#pwd').minLength=signup?8:1;
 notice(signup?'8文字以上で設定し、メール確認後にここからログインしてください。':'SHOのアカウントでログインしてください。')
};
$('#loginBand').onsubmit=async e=>{
 e.preventDefault();$('#go').disabled=true;
 try{
 const credentials={email:$('#mail').value.trim(),password:$('#pwd').value};
 const {data,error}=signup?await db.auth.signUp({...credentials,options:{emailRedirectTo:location.origin+'/website-guns-schedule.html'}}):await db.auth.signInWithPassword(credentials);
 if(error)throw error;
 if(data.session){location.replace(location.pathname);return}
 $('#pwd').value='';if(signup)$('#switchMode').click();
 notice('届いたメールでアドレスを確認し、このページに戻ってログインしてください。登録済みの方はそのままログインできます。')
 }catch{notice('手続きに失敗しました。入力内容とメールの確認状況を確認してください。')}
 finally{$('#go').disabled=false}
};
$('#apply').onclick=async()=>{
 try{await read(db.rpc('guns_request_access'));$('#apply').disabled=true;$('#apply').textContent='申請済み';notice('承認待ちです。')}
 catch{notice('申請できません。メールアドレスの確認後に再度お試しください。')}
};
$('#copyUrl').onclick=async()=>{
 const link=location.origin+'/website-guns-schedule.html';
 try{await navigator.clipboard.writeText(link);notice('参加用URLをコピーしました。')}catch{notice(link)}
};
async function manage(operation='list',item){
 const panel=$('#requests');panel.replaceChildren();
 try{
 const rows=await read(db.rpc('guns_manage',{operation,target:item?.member_id||null,expected_email:item?.member_email||null}));
 if(!rows.length)add(panel,'p','申請・追加メンバーなし');
 for(const r of rows){
 const line=add(panel,'article','');
 add(line,'p',(r.pending?'申請中　':'参加中　')+r.member_email);
 for(const [key,title] of r.pending?[['approve','承認'],['deny','却下']]:[['remove','参加を解除']]){
 add(line,'button',title).onclick=()=>{if(confirm(r.member_email+' の'+title+'を実行しますか？'+(key==='remove'?' この人の出欠回答も削除されます。':'')))manage(key,r)}
 }
 }
 }catch{notice('メンバー一覧を再読込してください。')}
}
$('#refreshList').onclick=()=>manage();
$('#rosterPanel').ontoggle=()=>{if($('#rosterPanel').open)manage()};
try{
 const {data,error}=await db.auth.getSession();if(error)throw error;
 if(!data.session){$('#signin').hidden=false;notice('SHOのアカウントでログインしてください。')}
 else{
 user=data.session.user.id;$('#logout').hidden=false;
 if(await read(db.rpc('band_active',{workspace:site_id}))){
 await load(today);$('#rosterPanel').hidden=!manager
 }else{$('#join').hidden=false;notice('予定は承認済みのメンバーだけが見られます。')}
 }
}catch{failed()}