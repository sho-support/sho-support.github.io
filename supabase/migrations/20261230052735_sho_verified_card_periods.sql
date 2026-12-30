alter table public.sho_card_contracts add column paid_from bigint;
alter table public.sho_card_contracts add constraint sho_paid_period check (
 (paid_from is null and paid_until is null and invoice_id is null) or
 (paid_from is not null and paid_until is not null and paid_from<paid_until and invoice_id is not null and invoice_id ~ '^in_[A-Za-z0-9]+$')
);
create table public.sho_card_receipts(
 invoice_id text primary key, contract_id uuid not null references public.sho_card_contracts(id),
 site_id text not null, plan text not null, live boolean not null, amount integer not null,
 period_start timestamptz not null, period_end timestamptz not null, recorded_at timestamptz not null default now(),
 unique(contract_id,period_start)
);
alter table public.sho_card_receipts enable row level security;
revoke all on public.sho_card_receipts from public,anon,authenticated;
grant select,insert on public.sho_card_receipts to service_role;
create function public.sho_store_card_receipt() returns trigger language plpgsql set search_path='' as $$
begin
 if new.invoice_id is not null and new.invoice_id is distinct from old.invoice_id then
  if old.paid_until is not null and new.paid_from<old.paid_until then raise exception 'overlap'; end if;
  insert into public.sho_card_receipts(invoice_id,contract_id,site_id,plan,live,amount,period_start,period_end)
   values(new.invoice_id,new.id,new.site_id,new.plan,new.live,new.amount,to_timestamp(new.paid_from),to_timestamp(new.paid_until));
 end if;
 return new;
end $$;
revoke all on function public.sho_store_card_receipt() from public,anon,authenticated;
create trigger sho_card_receipt after update of invoice_id on public.sho_card_contracts for each row execute function public.sho_store_card_receipt();
CREATE OR REPLACE FUNCTION public.website_hosting_update_allowance(p_site text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare s public.website_sites%rowtype; t public.website_update_requests%rowtype; v_paid boolean;
  v_month timestamp; v_start timestamptz; v_end timestamptz; v_used integer;
begin
  select * into strict s from public.website_sites where site_id=p_site;
  select * into t from public.website_update_requests where site_id=p_site order by created_at desc,id desc limit 1;
  select period_start,period_end into v_start,v_end from public.sho_card_receipts
    where site_id=p_site and live and plan='monthly' and amount=7000 and period_start<=now() and period_end>now()
    order by period_start desc limit 1;
  if found then
    select count(*) into v_used from public.website_update_requests
      where site_id=p_site and billing_category='free_monthly' and status<>'cancelled' and created_at>=v_start and created_at<v_end;
    return jsonb_build_object('remaining',greatest(0,8-v_used),'limit',8,
      'period','paid_recurring','period_end',v_end,
      'latest',case when t.id is not null then jsonb_build_object('id',t.id,'status',t.status,'received_at',t.created_at) end);
  end if;
  if s.update_free_until is null or s.update_free_until<=now() then
    return jsonb_build_object('remaining',0,'period',null,'latest',
      case when t.id is not null then jsonb_build_object('id',t.id,'status',t.status,'received_at',t.created_at) end);
  end if;
  select coalesce(plan='one' and selections->'commercial_quote'->'snapshot'->>'update_initial_fee_jpy'='7000',false)
    into v_paid from public.website_orders where site_id=p_site;
  v_month=date_trunc('month',now() at time zone 'Asia/Tokyo');
  v_start=case when v_paid then s.published_at else v_month at time zone 'Asia/Tokyo' end;
  v_end=case when v_paid then s.update_free_until
    else least(s.update_free_until,(v_month+interval '1 month') at time zone 'Asia/Tokyo') end;
  select count(*) into v_used from public.website_update_requests
    where site_id=p_site and billing_category='free_monthly' and status<>'cancelled' and created_at>=v_start;
  return jsonb_build_object('remaining',greatest(0,8-v_used),'limit',8,
    'period',case when v_paid then 'paid_first_month' else 'calendar_month' end,'period_end',v_end,
    'latest',case when t.id is not null then jsonb_build_object('id',t.id,'status',t.status,'received_at',t.created_at) end);
end $function$;
