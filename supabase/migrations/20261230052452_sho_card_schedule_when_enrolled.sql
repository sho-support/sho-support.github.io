create extension if not exists pg_cron;
create table public.sho_card_scheduler(
 ticket uuid primary key default gen_random_uuid(),
 valid_until timestamptz not null default now()+interval '2 minutes',
 request_id bigint,
 created_at timestamptz not null default now()
);
alter table public.sho_card_scheduler enable row level security;
revoke all on public.sho_card_scheduler from public,anon,authenticated;
grant select,delete on public.sho_card_scheduler to service_role;
-- Trigger only for actual subscriptions or an unfinished Checkout attempt.
-- No card keys, bearer tokens, or customer details in cron.job or logs.
select cron.schedule('sho-card-refresh-v1','7,37 * * * *',$job$
do $work$
declare tok uuid; rid bigint;
begin
 delete from public.sho_card_scheduler where valid_until < now();
 if exists(select 1 from public.sho_card_contracts where session_id is not null and state in ('pending','active','stopping','failed')) then
   insert into public.sho_card_scheduler default values returning ticket into tok;
   select net.http_post(
     url:='https://tyhymvgjkoebetyypspj.supabase.co/functions/v1/website-recurring',
     headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||tok::text),
     body:='{"action":"sync"}'::jsonb,timeout_milliseconds:=60000) into rid;
   update public.sho_card_scheduler set request_id=rid where ticket=tok;
 end if;
end $work$;
$job$);