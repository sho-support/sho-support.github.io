-- Synthetic shared calendar in the throwaway test cluster only
set test.uid='00000000-0000-0000-0000-000000000001';
insert into band_roster(site_id,user_id) values('c','00000000-0000-0000-0000-000000000002');
set role authenticated;
insert into band_events(site_id,kind,place,starts_at,songs,durations,gaps,slot)
 values('c','ライブ','QA Hall',now(),array['A','B'],array[120,210],array[30,0],6);
insert into band_preferences values('c',true);
set test.uid='00000000-0000-0000-0000-000000000002';
insert into band_answers(site_id,event_id,reply) select site_id,id,'参加' from band_events where site_id='c';
do $$ begin
 assert (select count(*) from band_answers)=1;
 update band_events set place='unexpected' where site_id='c';assert not found;
end $$;
