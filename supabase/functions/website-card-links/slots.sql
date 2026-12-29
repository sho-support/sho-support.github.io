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
