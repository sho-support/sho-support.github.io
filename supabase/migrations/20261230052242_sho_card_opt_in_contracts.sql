create table public.sho_card_contracts(
 id uuid primary key default gen_random_uuid(),
 site_id text not null, owner_id uuid not null, plan text not null check(plan in ('annual','monthly')),
 amount integer not null check((plan='annual' and amount=6000) or (plan='monthly' and amount=7000)),
 live boolean not null, version text not null, accepted_at timestamptz not null default now(),
 first bigint not null check(first>=0), session_id text unique, sub_id text unique, customer_id text,
 state text not null default 'pending' check(state in ('pending','expired','active','stopping','ended','failed')),
 next_at bigint, paid_until bigint, invoice_id text, revision integer not null default 0
);
create unique index sho_one_card_contract on public.sho_card_contracts(site_id,plan,live) where state not in ('expired','ended');
create table public.sho_card_notices(
 contract uuid not null references public.sho_card_contracts(id),
 due bigint not null, kind text not null, retry_key uuid not null default gen_random_uuid(),
 created_at timestamptz not null default now(),accepted_at timestamptz,
 primary key(contract,due,kind)
);
alter table public.sho_card_contracts enable row level security;
alter table public.sho_card_notices enable row level security;
revoke all on public.sho_card_contracts,public.sho_card_notices from public,anon,authenticated;
grant select,insert,update on public.sho_card_contracts,public.sho_card_notices to service_role;
-- Apply once before enabling. Expired or changed quotes require manual review.
create table public.website_card_link_slots (
 id uuid primary key default gen_random_uuid(),
 order_code text unique not null,
 quote text not null check(quote ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default now(),
 session_id text unique check(session_id ~ '^cs_live_[a-zA-Z0-9]+$')
);
alter table public.website_card_link_slots enable row level security;
revoke all on public.website_card_link_slots from public, anon, authenticated;
grant select, insert, update on public.website_card_link_slots to service_role;
