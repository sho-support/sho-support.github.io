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
reset role;
update band_licenses set paid_at=now()-interval '2 years',hp_until=now()-interval '1 day' where site_id='a';
insert into band_roster(site_id,user_id) values ('b','00000000-0000-0000-0000-000000000002');
set role authenticated;
do $access$ begin
 assert not public.band_active('a');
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
