set test.uid='00000000-0000-0000-0000-000000000001';
set role authenticated;
do $$ begin
 assert (select count(*) from band_members('c'))=2;
 assert (select count(*) from band_events e join band_answers a on e.id=a.event_id
 where e.site_id='c' and place='QA Hall' and songs=array['A','B'] and durations=array[120,210]
 and gaps=array[30,0] and slot=6 and a.reply='参加' and a.user_id<>auth.uid())=1;
 assert (select attendance from band_preferences where site_id='c');
end $$;
set test.uid='00000000-0000-0000-0000-000000000002';
do $$ begin
 assert (select count(*) from band_events)=1;
 update band_answers set reply='未定';assert found;
 update band_preferences set attendance=false;assert not found;
end $$;
set test.uid='00000000-0000-0000-0000-000000000001';
do $$ begin assert (select count(*) from band_answers where reply='未定')=1;end $$;
set test.uid='00000000-0000-0000-0000-000000000003';
do $$ begin
 assert (select count(*) from band_events)=0;
 assert (select count(*) from band_answers)=0;
end $$;
