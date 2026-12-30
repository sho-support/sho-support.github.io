begin;
create table public.website_sites(site_id text,update_free_until timestamptz,published_at timestamptz);
create table public.website_orders(site_id text,plan text,selections jsonb);
create table public.website_update_requests(id int,site_id text,billing_category text,status text,created_at timestamptz);
create role anon;
create role authenticated;
create role service_role;
\i supabase/migrations/20261230052242_sho_card_opt_in_contracts.sql
\i supabase/migrations/20261230052735_sho_verified_card_periods.sql
insert into public.website_sites values('fixture',null,now()-interval '2 years');
insert into public.sho_card_contracts(site_id,owner_id,plan,amount,live,version,first) values('fixture',gen_random_uuid(),'monthly',7000,false,'test',0);
update public.sho_card_contracts set invoice_id='in_fixture',paid_from=extract(epoch from now()-interval '1 day')::bigint,paid_until=extract(epoch from now()+interval '28 days')::bigint;
do $$begin
if (select count(*) from public.sho_card_receipts)<>1 then raise exception 'missing receipt'; end if;

if (public.website_hosting_update_allowance('fixture')->>'remaining')::integer is distinct from 0 then raise exception 'sandbox'; end if;
update public.sho_card_receipts set live=true;
if (public.website_hosting_update_allowance('fixture')->>'remaining')::integer is distinct from 8 then raise exception 'initial'; end if;
insert into public.website_update_requests select i,'fixture','free_monthly','completed',now() from generate_series(1,8) i;
if (public.website_hosting_update_allowance('fixture')->>'remaining')::integer is distinct from 0 then raise exception 'excess'; end if;
update public.website_update_requests set status='cancelled' where id=1;
if (public.website_hosting_update_allowance('fixture')->>'remaining')::integer is distinct from 1 then raise exception 'cancel'; end if;
update public.sho_card_receipts set period_end=now();
if (public.website_hosting_update_allowance('fixture')->>'remaining')::integer is distinct from 0 then raise exception 'expiry'; end if;
end$$;
select 'PASS' as allowance;
rollback;