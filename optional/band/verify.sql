insert into band_licenses(site_id,hp_id,paid_yen,payment_ref,hp_until) values ('a','a',1980,'payment1',now()+interval '12 months'),('b',null,4980,'payment2',null);
insert into band_roster(site_id,user_id,can_edit) values ('a','00000000-0000-0000-0000-000000000001',true),('a','00000000-0000-0000-0000-000000000002',false);
set test.uid='00000000-0000-0000-0000-000000000001';
insert into band_events(site_id,starts_at,kind,place) values('b',now(),'ライブ','other');
set role authenticated;
set test.uid='00000000-0000-0000-0000-000000000001';
insert into band_events(site_id,starts_at,kind,place) values('a',now(),'練習','room');
insert into band_studios values('a','room');
do $$ begin
 assert (select count(*) from band_events)=1;
 assert not has_table_privilege('anon','public.band_events','select');
 begin update band_events set site_id='b'; raise exception 'cross-band edit'; exception when insufficient_privilege then null; end;
end $$;
set test.uid='00000000-0000-0000-0000-000000000002';
do $$ begin
 assert (select count(*) from band_events)=1;
 delete from band_events;
 assert not found;
 begin update band_roster set can_edit=true; raise exception 'role escalation'; exception when insufficient_privilege then null; end;
end $$;
insert into band_events(site_id,starts_at,kind,place,songs) values ('a',now(),'ライブ','hall',array['A','B','C','D']);
do $self$ begin
 update band_events set notes='edited' where kind='ライブ'; assert found;
 assert (select cardinality(songs) from band_events where kind='ライブ')=4;
 begin insert into band_events(site_id,starts_at,kind,place) values ('b',now(),'練習','other');raise exception 'cross-site write';exception when insufficient_privilege then null;end;
 delete from band_events where kind='ライブ'; assert found;
end $self$;
insert into band_repertoire values ('a','Sample',212);
insert into band_answers(site_id,event_id,reply) select site_id,id,'参加' from band_events where site_id='a';
update band_roster set nickname='Drums';
do $new$
begin
 assert (select count(*) from band_members('a'))=2;
 assert (select count(*) from band_members('b'))=0;
 assert (select count(*) from band_answers)=1;
 begin update band_answers set user_id='00000000-0000-0000-0000-000000000001';raise exception 'impersonation';exception when insufficient_privilege then null;end;
 begin insert into band_repertoire values ('b','private',60);raise exception 'wrong band';exception when insufficient_privilege then null;end;
end $new$;
set test.uid='00000000-0000-0000-0000-000000000001';
insert into band_preferences values ('a',false);
set test.uid='00000000-0000-0000-0000-000000000002';
do $$ begin
 assert (select count(*) from band_answers)=0;
 update band_preferences set attendance=true;assert not found;
 begin insert into band_answers(site_id,event_id,reply) select site_id,id,'未定' from band_events where site_id='a';raise exception 'disabled response';exception when insufficient_privilege then null;end;
end $$;
set test.uid='00000000-0000-0000-0000-000000000001';
insert into band_preferences values('a',true) on conflict(site_id) do update set attendance=excluded.attendance;
set test.uid='00000000-0000-0000-0000-000000000002';
do $$ begin assert (select count(*) from band_answers where reply='参加')=1;end $$;
reset role;
update band_licenses set paid_at=now()-interval '2 years',hp_until=now()-interval '1 day' where site_id='a';
insert into band_roster(site_id,user_id) values ('b','00000000-0000-0000-0000-000000000002');
set role authenticated;
do $access$ begin
 assert not public.band_active('a');
 assert (select count(*) from band_answers)=0;
 assert (select count(*) from band_repertoire)=0;
 assert public.band_active('b');
 assert not has_table_privilege('authenticated','public.band_licenses','update');
 assert (select count(*) from band_events where site_id='a')=0;
 assert (select count(*) from band_events where site_id='b')=1;
end $access$;
reset role;
delete from band_roster;
set role authenticated;
do $$ begin
 assert (select count(*) from band_events)=0;
 assert (select count(*) from band_studios)=0;
end $$;

reset role;
insert into website_sites values ('c');
do $sales$
declare
 manager_id uuid:='00000000-0000-0000-0000-000000000001';
 workspace text;
begin
 assert not has_function_privilege('authenticated','public.activate_band_purchase(text,integer,uuid,text,timestamptz)','execute');
 begin perform public.activate_band_purchase('wrong',1980,manager_id);raise exception 'discount without HP';exception when check_violation then null;end;
 workspace:=public.activate_band_purchase('paid',4980,manager_id);
 assert (select can_edit from band_roster where site_id=workspace and user_id=manager_id);
 begin perform public.activate_band_purchase('paid',4980,manager_id);raise exception 'duplicate receipt';exception when unique_violation then null;end;
 workspace:=public.activate_band_purchase('addon',1980,manager_id,'c',now()+interval '1 month');
 perform public.extend_band_contract('c',now()+interval '1 year');
 assert (select count(*) from band_licenses where hp_id='c' and hp_until>now()+interval '11 months')=1;
end $sales$;
