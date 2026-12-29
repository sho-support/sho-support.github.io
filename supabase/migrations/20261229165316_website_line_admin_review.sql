alter table public.website_line_inbox
 add column recipient_id text,
 add column state text not null default 'new' check(state in ('new','review','done','sending','sent')),
 add column draft text not null default '' check (char_length(draft)<=1500),
 add column memo text not null default '' check (char_length(memo)<=1000),
 add column revision integer not null default 0,
 add column send_key uuid not null default gen_random_uuid(),
 add column send_started timestamptz,
 add column sent_at timestamptz;
create index website_inbox_state_no on public.website_line_inbox(state,inquiry_no desc);
