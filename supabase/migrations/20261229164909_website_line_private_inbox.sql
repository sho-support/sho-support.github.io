create table public.website_line_inbox (
  inquiry_no bigint generated always as identity primary key,
  message_id text not null unique,
  sender_hash text not null,
  display_name text not null,
  order_code text,
  site_id text,
  site_name text,
  body text not null,
  received_at timestamptz not null default now(),
  retry_key uuid not null default gen_random_uuid(),
  notified_at timestamptz
);
alter table public.website_line_inbox enable row level security;
revoke all on table public.website_line_inbox from public, anon, authenticated;
revoke all on sequence public.website_line_inbox_inquiry_no_seq from public, anon, authenticated;
grant select, insert, update, delete on table public.website_line_inbox to service_role;
grant usage on sequence public.website_line_inbox_inquiry_no_seq to service_role;
create index website_line_by_sender on public.website_line_inbox(sender_hash,received_at desc);
create index website_line_by_order on public.website_line_inbox(order_code,received_at desc);
create index website_line_by_site on public.website_line_inbox(site_id,received_at desc);
