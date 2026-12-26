alter table auth.users add column email text, add column email_confirmed_at timestamptz;
update auth.users set email=id::text||'@example.invalid', email_confirmed_at=now();
create table public.website_admins(user_id uuid primary key);
insert into public.website_admins values ('00000000-0000-0000-0000-000000000001');
insert into public.band_licenses(site_id,paid_yen,payment_ref) values('guns-n-loses',0,'internal:guns-n-loses');
do $owner$
begin
 if (select count(*) from public.website_admins)<>1 then raise exception 'Expected one owner';end if;
 insert into public.band_roster(site_id,user_id,can_edit,nickname)
 select 'guns-n-loses',user_id,true,'SHO' from public.website_admins;
end $owner$;
set role authenticated;
set test.uid='00000000-0000-0000-0000-000000000001';
insert into band_events(site_id,kind,place,starts_at) values('guns-n-loses','練習','Private',now());
set test.uid='00000000-0000-0000-0000-000000000002';
select guns_request_access();
do $$ begin
 assert not public.band_active('guns-n-loses');
 assert not exists(select from band_events where site_id='guns-n-loses');
 begin perform guns_manage();raise exception 'unexpected manager';exception when others then assert sqlerrm='Manager required';end;
end $$;
set test.uid='00000000-0000-0000-0000-000000000001';
do $$ declare x record;begin
 select * into strict x from guns_manage() where pending;
 perform guns_manage('approve',x.member_id,x.member_email);
end $$;
set test.uid='00000000-0000-0000-0000-000000000002';
do $$ begin
 assert public.band_active('guns-n-loses');
 assert (select count(*) from band_events where site_id='guns-n-loses')=1;
 assert not exists(select from band_roster where site_id='guns-n-loses' and can_edit);
end $$;
set test.uid='00000000-0000-0000-0000-000000000001';
select * from guns_manage('remove','00000000-0000-0000-0000-000000000002');
set test.uid='00000000-0000-0000-0000-000000000002';
do $$ begin assert not public.band_active('guns-n-loses');end $$;
reset role;
