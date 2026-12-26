-- Optional. Provision membership separately from website editing privileges.
create table public.band_roster (
 site_id text not null references public.website_sites(site_id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 can_edit boolean not null default false,
 primary key(site_id,user_id)
);
create table public.band_studios (
 site_id text not null references public.website_sites(site_id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 80),
 primary key(site_id,name)
);
create table public.band_events (
 id uuid primary key default gen_random_uuid(),
 site_id text not null references public.website_sites(site_id) on delete cascade,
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
grant select,insert,update,delete on public.band_events,public.band_studios to authenticated;
create policy self on public.band_roster for select to authenticated using(user_id=(select auth.uid()));
create policy members on public.band_events for select to authenticated using(site_id in (select site_id from public.band_roster));
create policy planners on public.band_events for all to authenticated using(site_id in (select site_id from public.band_roster where can_edit)) with check(site_id in (select site_id from public.band_roster where can_edit));
create policy members on public.band_studios for select to authenticated using(site_id in (select site_id from public.band_roster));
create policy planners on public.band_studios for all to authenticated using(site_id in (select site_id from public.band_roster where can_edit)) with check(site_id in (select site_id from public.band_roster where can_edit));
