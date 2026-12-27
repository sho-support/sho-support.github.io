import {readFileSync,writeFileSync} from 'node:fs';
export function buildPin(destination,guns){
 const read=name=>readFileSync('optional/band/'+name,'utf8');
 let page=read('index.html')
 .replace(/<header><h1>バンドの予定[\s\S]*?<\/p>/,()=>read('pin-header.html'))
 .replace(/^\$\('#logout'\).*$/m,'')
 .replace(/^db.auth.onAuthStateChange.*$/m,'')
 .replace(/^const saveSong=[\s\S]*?(?=function mode\()/m,`const saveSong=row=>api('song',row);
const answer=row=>api('vote',row);
`)
 .replace(/\$\('#rename'\).onclick=[\s\S]*?(?=const isDemo=false;)/,"")
 .replace("$('#rename').hidden=!useAttendance;","$('#rename').hidden=true;")
 .replace(/ const roster=await read\(db.from\('band_roster'\)[\s\S]*?manager=roster.can_edit;writer=manager\|\|roster.can_post;/,` const data=await api('month',{start});
 if(tick!==seq)return;
 const {rooms,events:rows}=data;
 members=data.people;answers=data.votes;library=data.songs;nextGig=data.gig;lastPeople=data.last||'';useAttendance=data.attendance;
 manager=false;writer=true;`)
 .replace('await read(q.select().single())',"await (q.remove?api('remove',{id:q.remove}):api('event',q))")
 .replace("await read(db.from('band_studios').insert({site_id,name}).select().single())","await api('studio',{name})")
 .replace(/^ save\(edit\?db.from.*$/m," save({...row,id:edit},day)")
 .replace(/try\{const s=await requireWebsiteSession\(\);[^\n]+/,()=>read('pin-access.js'));
 if(guns)page=page.replaceAll('バンドの予定','Guns N’ Loses ｜ 予定表').replace("site_id=new URLSearchParams(location.search).get('site')","site_id='guns-n-loses'");
 for(const term of ['function mode(','function render(','const saveSong=',"api('month'","api('studio'","api('vote'","id=\"pinLogin\"",'const isDemo=false','save({...row,id:edit}'])if(!page.includes(term))throw Error('Missing '+term);
 writeFileSync(destination,page);
}