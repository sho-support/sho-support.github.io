-- Private rehearsal calendar. No paid fan membership or website privileges.
create table public.guns_join_requests(
 applicant uuid primary key references auth.users(id) on delete cascade,
 requested_at timestamptz not null default now()
);
alter table public.guns_join_requests enable row level security;
revoke all on public.guns_join_requests from public,anon,authenticated;

create function public.guns_request_access() returns void language plpgsql security definer set search_path='' as $fn$
begin
 if not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null and email is not null) then raise exception 'Confirm email first';end if;
 if not public.band_active('guns-n-loses') then
  insert into public.guns_join_requests(applicant) values(auth.uid()) on conflict do nothing;
 end if;
end $fn$;
create function public.guns_manage(operation text default 'list',target uuid default null,expected_email text default null)
returns table(member_id uuid,member_email text,pending boolean)
language plpgsql security definer set search_path='' as $fn$
begin
 if not public.band_active('guns-n-loses') or not exists(select 1 from public.band_roster where site_id='guns-n-loses' and user_id=auth.uid() and can_edit) then raise exception 'Manager required';end if;
 if operation='approve' then
  delete from public.guns_join_requests where applicant=target and exists(select 1 from auth.users where id=target and email_confirmed_at is not null and email=expected_email);
  if not found then raise exception 'Check request';end if;
  insert into public.band_roster(site_id,user_id,can_edit,can_post) values('guns-n-loses',target,false,true);
 elsif operation='deny' then delete from public.guns_join_requests where applicant=target;
 elsif operation='remove' then delete from public.band_roster where site_id='guns-n-loses' and user_id=target and not can_edit;
 elsif operation<>'list' then raise exception 'Invalid operation';end if;
 return query
 select u.id,u.email::text,true from public.guns_join_requests q join auth.users u on u.id=q.applicant
 union all
 select u.id,u.email::text,false from public.band_roster r join auth.users u on u.id=r.user_id where r.site_id='guns-n-loses' and not r.can_edit;
end $fn$;
revoke all on function public.guns_request_access(),public.guns_manage(text,uuid,text) from public,anon,authenticated;
grant execute on function public.guns_request_access(),public.guns_manage(text,uuid,text) to authenticated;
