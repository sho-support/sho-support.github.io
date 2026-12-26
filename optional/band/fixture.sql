-- Disposable database only
create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select current_setting('test.uid')::uuid $$;
grant usage on schema auth to authenticated;
create table public.website_sites(site_id text primary key);
insert into public.website_sites values('a'),('b');
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
