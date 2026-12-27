-- PIN identities have no Auth account and no privileges on website tables.
create table public.calendar_access(
 site_id text primary key references public.band_licenses on delete cascade,
 mode text not null check(mode in ('off','shared','individual')),
 secret text, roster jsonb not null default '[]', failures int not null default 0,
 retry_at timestamptz, revision uuid not null default gen_random_uuid()
);
create table public.calendar_sessions(
 token_hash bytea primary key,site_id text references public.calendar_access on delete cascade,
 person uuid, expires_at timestamptz not null
);
create index calendar_sessions_site on public.calendar_sessions(site_id);
create table public.calendar_replies(
 event_id uuid references public.band_events on delete cascade,person uuid,
 reply text not null check(reply in ('参加','未定','欠席')),primary key(event_id,person)
);
alter table public.band_events add column calendar_author uuid;
alter table public.calendar_access enable row level security;
alter table public.calendar_sessions enable row level security;
alter table public.calendar_replies enable row level security;
revoke all on public.calendar_access,public.calendar_sessions,public.calendar_replies from public,anon,authenticated;

create function public.calendar_admin(workspace text default null, config jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare sites text[]; c public.calendar_access; item jsonb; ent jsonb; people jsonb:='[]'; m text; pw text; dig text; shared text; ident uuid; nm text;
begin
 select array_agg(l.site_id) into sites from public.band_licenses l
 where l.disabled_at is null and l.paid_at<=now() and (l.hp_id is null or l.hp_until>now()) and (
 (l.site_id='guns-n-loses' and exists(select from public.website_admins where user_id=auth.uid()) and exists(select from public.band_roster where site_id=l.site_id and user_id=auth.uid() and can_edit))
 or (l.hp_id is not null and exists(select from public.website_site_users where site_id=l.hp_id and user_id=auth.uid() and role in ('owner','editor')))
 or (l.site_id<>'guns-n-loses' and l.hp_id is null and exists(select from public.band_roster where site_id=l.site_id and user_id=auth.uid() and can_edit)));
 if workspace is null then return coalesce(to_jsonb(sites),'[]');end if;
 if not coalesce(workspace=any(sites),false) then raise exception 'Manager required';end if;
 perform pg_advisory_xact_lock(hashtext(workspace));
 select * into c from public.calendar_access where site_id=workspace for update;
 if config is not null then
  if coalesce(c.revision::text,'')<>coalesce(config->>'revision','') then raise exception 'Refresh settings';end if;
  m:=config->>'mode';
  if m is null or m not in ('shared','individual','off') or jsonb_typeof(config->'people') is distinct from 'array' or jsonb_array_length(config->'people') not between 0 and 30 then raise exception 'Invalid input';end if;
  if m='shared' then
   pw:=coalesce(config->>'pin','');
   if pw='' and c.mode='shared' then shared:=c.secret;
   elsif pw ~ '^[0-9]{4,16}$' then shared:=extensions.crypt(pw,extensions.gen_salt('bf',10));
   else raise exception 'PIN required';end if;
  end if;
  for item in select value from jsonb_array_elements(config->'people') loop
   nm:=trim(coalesce(item->>'name',''));
   if length(nm) not between 1 and 32 or exists(select from jsonb_array_elements(people) z where z->>'nickname'=nm) then raise exception 'Check names';end if;
   select value into ent from jsonb_array_elements(c.roster) where value->>'user_id'=item->>'id';
   ident:=coalesce((ent->>'user_id')::uuid,gen_random_uuid());
   if exists(select from jsonb_array_elements(people) z where z->>'user_id'=ident::text) then raise exception 'Duplicate member';end if;
   dig:=null;
   if m='individual' then
    pw:=coalesce(item->>'pin','');
    if pw='' and ent->>'secret' is not null then dig:=ent->>'secret';
    elsif pw ~ '^[0-9]{4,16}$' then dig:=extensions.crypt(pw,extensions.gen_salt('bf',8));
    else raise exception 'PIN required';end if;
    if (pw<>'' and (select count(*) from jsonb_array_elements(config->'people') z where z->>'pin'=pw)>1) or (pw='' and exists(select from jsonb_array_elements(config->'people') z where coalesce(z->>'pin','')<>'' and extensions.crypt(left(z->>'pin',16),dig)=dig)) then raise exception 'Duplicate PIN';end if;
   end if;
   people:=people||jsonb_build_array(jsonb_build_object('user_id',ident,'nickname',nm,'secret',dig));
  end loop;
  if m<>'off' and people='[]' then raise exception 'Check names';end if;
  insert into public.calendar_access(site_id,mode,secret,roster) values(workspace,m,shared,people)
  on conflict(site_id) do update set mode=m,secret=shared,roster=people,failures=0,retry_at=null,revision=gen_random_uuid() returning * into c;
  update public.calendar_sessions set expires_at=now() where site_id=workspace and expires_at>now();
  if config?'attendance' then
   insert into public.band_preferences(site_id,attendance) values(workspace,(config->>'attendance')::boolean)
   on conflict(site_id) do update set attendance=excluded.attendance;
  end if;
 end if;
 return jsonb_build_object('attendance',coalesce((select attendance from public.band_preferences where site_id=workspace),true),'mode',coalesce(c.mode,'off'),'revision',c.revision,'people',coalesce((select jsonb_agg(value-'secret') from jsonb_array_elements(c.roster)),'[]'));
end $body$;
revoke all on function public.calendar_admin(text,jsonb) from public,anon;
grant execute on function public.calendar_admin(text,jsonb) to authenticated;

alter table public.band_events add column archived_at timestamptz;
create unique index band_events_active_place on public.band_events(site_id,starts_at,kind,place) where archived_at is null;
alter table public.band_events drop constraint band_events_site_id_starts_at_kind_place_key;
create policy visible_calendar_events on public.band_events as restrictive for all to authenticated using(archived_at is null);

create function public.calendar_pin(workspace text, action text, ticket text default '', payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $body$
declare c public.calendar_access; actor uuid; code text; tok text; people jsonb; enabled boolean; evt public.band_events; eid uuid; d timestamptz; stop_at timestamptz;
begin
 if not exists(select from public.band_licenses l where site_id=workspace and disabled_at is null and paid_at<=now() and (hp_id is null or hp_until>now())) then return null;end if;
 select * into c from public.calendar_access where site_id=workspace and mode<>'off' for update;
 if not found then return null;end if;
 select jsonb_agg(value-'secret') into people from jsonb_array_elements(c.roster);
 if action='login' then
  if c.retry_at>now() then return null;end if;
  code:=coalesce(payload->>'pin','');
  if code !~ '^[0-9]{4,16}$' then return null;end if;
  if c.mode='individual' then
   select (value->>'user_id')::uuid into actor from jsonb_array_elements(c.roster) where extensions.crypt(code,value->>'secret')=value->>'secret' limit 1;
  end if;
  if actor is null and not (c.mode='shared' and coalesce(extensions.crypt(code,c.secret)=c.secret,false)) then
   update public.calendar_access set failures=case when failures>=4 then 0 else failures+1 end,
    retry_at=case when failures>=4 then now()+interval '5 minutes' end where site_id=workspace;
   return null;
  end if;
  tok:=encode(extensions.gen_random_bytes(32),'hex');
  -- Reuse an expired slot when possible.
  update public.calendar_sessions set token_hash=sha256(convert_to(tok,'UTF8')),person=actor,expires_at=now()+interval '7 days'
   where token_hash=(select token_hash from public.calendar_sessions where site_id=workspace and expires_at<=now() limit 1);
  if not found then
  insert into public.calendar_sessions values(sha256(convert_to(tok,'UTF8')),workspace,actor,now()+interval '7 days'); end if;
  return jsonb_build_object('ticket',tok,'actor',actor,'people',people);
 end if;
 select person into actor from public.calendar_sessions where site_id=workspace and token_hash=sha256(convert_to(ticket,'UTF8')) and expires_at>now();
 if not found then return null;end if;
 if action='logout' then update public.calendar_sessions set expires_at=now() where token_hash=sha256(convert_to(ticket,'UTF8'));return 'true';end if;
 if actor is null then
  if action='choose' and c.mode='shared' and exists(select from jsonb_array_elements(people) where value->>'user_id'=payload->>'id') then
   actor:=(payload->>'id')::uuid;
   update public.calendar_sessions set person=actor where token_hash=sha256(convert_to(ticket,'UTF8'));
  else return jsonb_build_object('people',people);end if;
 end if;
 if action in ('choose','resume') then return jsonb_build_object('actor',actor);end if;
 select coalesce((select attendance from public.band_preferences where site_id=workspace),true) into enabled;
 if action='month' then
  d:=(payload->>'start')::timestamptz; stop_at:=((d at time zone 'Asia/Tokyo')+interval '1 month') at time zone 'Asia/Tokyo';
  return jsonb_build_object('people',people,'attendance',enabled,
   'events',coalesce((select jsonb_agg((to_jsonb(e)-'author'-'calendar_author')||jsonb_build_object('author',calendar_author) order by starts_at) from public.band_events e where site_id=workspace and archived_at is null and starts_at>=d and starts_at<stop_at),'[]'),
   'votes',case when enabled then coalesce((select jsonb_agg(jsonb_build_object('event_id',r.event_id,'user_id',r.person,'reply',r.reply)) from public.calendar_replies r join public.band_events e on r.event_id=e.id where e.site_id=workspace and archived_at is null and starts_at>=d and starts_at<stop_at and exists(select from jsonb_array_elements(c.roster) where value->>'user_id'=r.person::text)),'[]') else '[]'::jsonb end,
   'rooms',coalesce((select jsonb_agg(jsonb_build_object('name',name) order by name) from public.band_studios where site_id=workspace),'[]'),
   'songs',coalesce((select jsonb_agg(jsonb_build_object('title',title,'seconds',seconds) order by title) from public.band_repertoire where site_id=workspace),'[]'),
   'last',(select people_count.people from public.band_events people_count where site_id=workspace and archived_at is null and kind='練習' and people_count.people is not null order by changed_at desc limit 1),
   'gig',(select jsonb_build_object('id',id,'starts_at',starts_at,'live_name',live_name,'place',place) from public.band_events where site_id=workspace and archived_at is null and kind='ライブ' and starts_at>=now() order by starts_at limit 1));
 end if;
 if action='vote' and enabled then
  insert into public.calendar_replies select id,actor,payload->>'reply' from public.band_events where archived_at is null and id=(payload->>'event_id')::uuid and site_id=workspace
  on conflict(event_id,person) do update set reply=excluded.reply;
 elsif action='studio' then insert into public.band_studios values(workspace,payload->>'name');
 elsif action='song' then insert into public.band_repertoire values(workspace,payload->>'title',(payload->>'seconds')::int)
  on conflict(site_id,title) do update set seconds=excluded.seconds;
 elsif action='remove' then update public.band_events set archived_at=now() where site_id=workspace and archived_at is null and calendar_author=actor and id=(payload->>'id')::uuid;
 elsif action='event' then
  select * into evt from jsonb_populate_record(null::public.band_events,payload);
  if cardinality(evt.songs)>60 or cardinality(evt.songs)<>cardinality(evt.durations) or cardinality(evt.songs)<>cardinality(evt.gaps) or exists(select from unnest(evt.songs) v where length(v)>120) then raise exception 'Invalid set';end if;
  if evt.id is null then
   insert into public.band_events(site_id,author,calendar_author,kind,place,starts_at,notes,room,songs,live_name,durations,gaps,slot,cost,people)
    values(workspace,null,actor,evt.kind,evt.place,evt.starts_at,evt.notes,evt.room,evt.songs,evt.live_name,evt.durations,evt.gaps,evt.slot,evt.cost,evt.people);
  else
   update public.band_events set kind=evt.kind,place=evt.place,starts_at=evt.starts_at,notes=evt.notes,room=evt.room,songs=evt.songs,live_name=evt.live_name,durations=evt.durations,gaps=evt.gaps,slot=evt.slot,cost=evt.cost,people=evt.people where site_id=workspace and archived_at is null and calendar_author=actor and id=evt.id;
  end if;
 else raise exception 'Operation unavailable';end if;
 if not found then raise exception 'Event unavailable';end if;
 return 'true';
end $body$;
revoke all on function public.calendar_pin(text,text,text,jsonb) from public;
grant execute on function public.calendar_pin(text,text,text,jsonb) to anon,authenticated;
