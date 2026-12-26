-- One workspace per paid band. Standalone workspaces do not require a website.
-- Only the operator provisions a workspace after confirming the transfer.
create table public.band_licenses (
 site_id text primary key default gen_random_uuid()::text,
 hp_id text unique references public.website_sites(site_id) on delete restrict,
 paid_yen integer not null,
 paid_at timestamptz not null default now(),
 payment_ref text not null unique check (length(trim(payment_ref))>0),
 hp_until timestamptz,
 disabled_at timestamptz,
 check ((hp_id is null and paid_yen=4980 and hp_until is null) or
 (hp_id is not null and hp_id=site_id and paid_yen=1980 and hp_until is not null and hp_until>paid_at))
);
alter table public.band_licenses enable row level security;
revoke all on public.band_licenses from public,anon,authenticated;
-- Optional. Provision membership separately from website editing privileges.
create table public.band_roster (
 site_id text not null references public.band_licenses(site_id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 can_post boolean not null default true,
 can_edit boolean not null default false,
 primary key(site_id,user_id)
);
create table public.band_studios (
 site_id text not null references public.band_licenses(site_id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 80),
 primary key(site_id,name)
);
create table public.band_events (
 id uuid primary key default gen_random_uuid(),
 site_id text not null references public.band_licenses(site_id) on delete cascade,
 author uuid default auth.uid() references auth.users(id) on delete set null,
 room text not null default '' check(length(room)<=80),
 songs text[] not null default '{}',
 check((kind='ライブ' and room='') or (kind='練習' and cardinality(songs)=0)),
 starts_at timestamptz not null,
 kind text not null check(kind in ('練習','ライブ')),
 place text not null check(length(trim(place)) between 1 and 80),
 notes text not null default '' check(length(notes)<=1000),
 unique(site_id,starts_at,kind,place)
);
alter table public.band_roster enable row level security;
alter table public.band_events enable row level security;
alter table public.band_studios enable row level security;
revoke all on public.band_roster,public.band_events,public.band_studios from public,anon,authenticated;
grant select on public.band_roster to authenticated;
grant select,insert,update,delete on public.band_studios to authenticated;
grant select,delete,insert(site_id,kind,place,starts_at,notes,room,songs),update(kind,place,starts_at,notes,room,songs) on public.band_events to authenticated;
create function public.band_active(workspace text) returns boolean language sql stable security definer set search_path='' as $band$
 select exists(select 1 from public.band_licenses l where l.site_id=workspace and l.disabled_at is null and l.paid_at<=now() and (l.hp_id is null or l.hp_until>now()) and exists(select 1 from public.band_roster r where r.site_id=l.site_id and r.user_id=auth.uid()))
$band$;
revoke all on function public.band_active(text) from public,anon;
grant execute on function public.band_active(text) to authenticated;
create policy self on public.band_roster for select to authenticated using(user_id=(select auth.uid()) and public.band_active(site_id));
create policy members on public.band_events for select to authenticated using(site_id in (select site_id from public.band_roster));
create policy planners on public.band_events for all to authenticated using(site_id in (select site_id from public.band_roster where can_edit)) with check(site_id in (select site_id from public.band_roster where can_edit));
create policy members on public.band_studios for select to authenticated using(site_id in (select site_id from public.band_roster));
create policy planners on public.band_studios for all to authenticated using(site_id in (select site_id from public.band_roster where can_edit)) with check(site_id in (select site_id from public.band_roster where can_edit));

create policy own_events on public.band_events for all to authenticated
 using(author=(select auth.uid()) and site_id in (select site_id from public.band_roster where can_post))
 with check(author=(select auth.uid()) and site_id in (select site_id from public.band_roster where can_post));
create policy add_studio on public.band_studios for insert to authenticated
 with check(site_id in (select site_id from public.band_roster where can_post));

-- Operator-only, after reconciliation. No payment data is exposed to member clients.
create function public.activate_band_purchase(
  receipt text, amount_yen integer, manager_id uuid, website_id text default null,
  contract_end timestamptz default null
) returns text language plpgsql security invoker set search_path='' as $activate$
declare
  workspace text;
begin
  insert into public.band_licenses(site_id,hp_id,paid_yen,payment_ref,hp_until)
   values(coalesce(website_id,gen_random_uuid()::text),website_id,amount_yen,receipt,contract_end)
   returning site_id into workspace;
  insert into public.band_roster(site_id,user_id,can_edit) values(workspace,manager_id,true);
  return workspace;
end
$activate$;
revoke all on function public.activate_band_purchase(text,integer,uuid,text,timestamptz) from public,anon,authenticated;
-- Extending a paid HP contract never creates another calendar charge.
create function public.extend_band_contract(website_id text, contract_end timestamptz)
 returns void language plpgsql security invoker set search_path='' as $extend$
begin
 update public.band_licenses set hp_until=contract_end
 where hp_id=website_id and disabled_at is null and hp_until<contract_end;
end
$extend$;
revoke all on function public.extend_band_contract(text,timestamptz) from public,anon,authenticated;
