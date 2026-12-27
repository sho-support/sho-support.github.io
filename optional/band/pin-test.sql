set test.uid='00000000-0000-0000-0000-000000000001';
set role authenticated;
do $test$
declare w text:='guns-n-loses'; cfg jsonb; info jsonb; k text; a text; r jsonb; startdate jsonb:='{"start":"2027-02-01T00:00:00+09:00"}';id text;
begin
 assert not has_function_privilege('anon','public.calendar_admin(text,jsonb)','execute');
 assert not has_table_privilege('authenticated','public.calendar_access','select');
 begin perform calendar_admin(w,'{"mode":"shared","pin":"111","people":[{"name":"A"}]}');raise exception 'Short pin allowed';exception when others then assert sqlerrm='PIN required';end;
 cfg:=calendar_admin(w,'{"mode":"shared","pin":"0123","people":[{"name":"A"},{"name":"B"}]}');
 assert cfg::text not like '%secret%';
 assert calendar_pin(w,'login','','{"pin":"0124"}') is null;
 info:=calendar_pin(w,'login','','{"pin":"0123"}');
 k:=info->>'ticket'; a:=info#>>'{people,0,user_id}';assert k is not null;
 assert not calendar_pin(w,'month',k,startdate)?'events';
 assert calendar_pin(w,'choose',k,jsonb_build_object('id',a))->>'actor'=a;
 perform calendar_pin(w,'event',k,'{"kind":"練習","place":"Test","notes":"","room":"","starts_at":"2027-02-28T23:30:00+09:00","songs":[],"durations":[],"gaps":[],"live_name":"","cost":2000,"people":3}');
 r:=calendar_pin(w,'month',k,startdate);id:=r#>>'{events,0,id}';assert id is not null;
 perform calendar_pin(w,'vote',k,jsonb_build_object('event_id',id,'reply','参加'));
 cfg:=calendar_admin(w,jsonb_build_object('revision',cfg->>'revision','mode','individual','people',jsonb_build_array(jsonb_build_object('name','A','id',a,'pin','001234'),jsonb_build_object('name','B','pin','8888'))));
 assert calendar_pin(w,'resume',k) is null;
 info:=calendar_pin(w,'login','','{"pin":"001234"}');assert info->>'actor'=a;
 k:=info->>'ticket';
 assert calendar_pin(w,'month',k,startdate)#>>'{votes,0,reply}'='参加';
 perform calendar_pin(w,'remove',k,jsonb_build_object('id',id));
 assert jsonb_array_length(calendar_pin(w,'month',k,startdate)->'events')=0;
 assert calendar_pin(w,'logout',k)='true'::jsonb;
 assert calendar_pin(w,'resume',k) is null;
 for i in 1..5 loop perform calendar_pin(w,'login','','{"pin":"0000"}');end loop;
 assert calendar_pin(w,'login','','{"pin":"8888"}') is null;
end $test$;
set test.uid='00000000-0000-0000-0000-000000000002';
do $$begin
 begin perform calendar_admin('guns-n-loses');raise exception 'Unprivileged';exception when others then assert sqlerrm='Manager required';end;
end$$;
reset role;
