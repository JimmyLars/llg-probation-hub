-- LLG 90-Day Probationary Hub: schema, rules, security
-- The app is the source of truth for probation standing. GHL only receives tags.

create extension if not exists pgcrypto;

-- ---------- Core tables ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'none' check (role in ('admin','agent','none')),
  created_at timestamptz not null default now()
);

create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  full_name text not null,
  email text not null unique,
  phone text,
  start_date date not null default current_date,
  program_days int not null default 90,
  status text not null default 'active' check (status in ('active','graduated','released')),
  color text not null default 'green' check (color in ('green','yellow','red')),
  warning boolean not null default false,
  warning_reason text,
  warning_issued_at timestamptz,
  ghl_contact_id text,
  last_synced_at timestamptz,
  last_sync_error text,
  upline text,
  notes text,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.agents (status, color);

create table public.requirements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  category text not null default 'training' check (category in ('training','licensing','activity','compliance','milestone')),
  due_day int not null default 30 check (due_day between 1 and 365),
  is_active boolean not null default true,
  sort int not null default 100,
  resource_url text,
  created_at timestamptz not null default now()
);

create table public.agent_requirements (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  requirement_id uuid not null references public.requirements(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','submitted','verified','waived')),
  agent_note text,
  admin_note text,
  submitted_at timestamptz,
  verified_at timestamptz,
  verified_by uuid references auth.users(id),
  unique (agent_id, requirement_id)
);

create table public.activity_types (
  key text primary key,
  label text not null,
  weekly_target numeric not null default 0,
  sort int not null default 100
);

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  activity_date date not null default current_date,
  activity_type text not null references public.activity_types(key),
  quantity numeric not null check (quantity >= 0),
  note text,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.activity_logs (agent_id, activity_date);

create table public.standing_events (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  kind text not null, -- enrolled | color | warning_issued | warning_cleared | status
  from_value text,
  to_value text,
  reason text,
  actor_id uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.standing_events (agent_id, created_at desc);

create table public.resources (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  url text,
  category text not null default 'Onboarding', -- Onboarding | Training calls | Scheduling | Branding | Documentation
  description text,
  sort int not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Outbox for GoHighLevel. The app writes rows here; the ghl-sync edge function sends them
-- only when live sync is enabled. Until then rows stay 'pending' (or 'dry_run').
create table public.ghl_sync_queue (
  id bigint generated always as identity primary key,
  agent_id uuid not null references public.agents(id) on delete cascade,
  reason text not null,
  desired_tags text[] not null,
  add_tags text[] not null,
  remove_tags text[] not null,
  status text not null default 'pending' check (status in ('pending','dry_run','sent','failed','superseded')),
  attempts int not null default 0,
  last_error text,
  response jsonb,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index on public.ghl_sync_queue (status, created_at);

-- ---------- Helpers ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.my_agent_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.agents where user_id = auth.uid();
$$;

-- The tag contract (mirrors GH-001 plan doc).
create or replace function public.ghl_all_tags() returns text[]
language sql immutable as $$
  select array['Probation - Active','Probation - Green','Probation - Yellow','Probation - Red',
               'Probation - Warning','Probation - Graduated','Probation - Released'];
$$;

create or replace function public.ghl_desired_tags(a public.agents) returns text[]
language plpgsql immutable as $$
declare t text[] := '{}';
begin
  if a.status = 'active' then
    t := t || 'Probation - Active'::text || ('Probation - ' || initcap(a.color));
    if a.warning then t := t || 'Probation - Warning'::text; end if;
  elsif a.status = 'graduated' then
    t := t || 'Probation - Graduated'::text;
  elsif a.status = 'released' then
    t := t || 'Probation - Released'::text;
  end if;
  return t;
end $$;

create or replace function public.enqueue_ghl_sync(p_agent_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.agents; d text[];
begin
  select * into a from public.agents where id = p_agent_id;
  if not found then return; end if;
  d := public.ghl_desired_tags(a);
  update public.ghl_sync_queue set status = 'superseded', processed_at = now()
   where agent_id = p_agent_id and status in ('pending','dry_run','failed');
  insert into public.ghl_sync_queue (agent_id, reason, desired_tags, add_tags, remove_tags)
  values (p_agent_id, p_reason, d, d,
          array(select x from unnest(public.ghl_all_tags()) x where x <> all(d)));
end $$;

-- ---------- Triggers ----------
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger agents_touch before update on public.agents for each row execute function public.touch_updated_at();

-- Normalize + guard standing transitions
create or replace function public.agents_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.email := lower(trim(new.email));
  if tg_op = 'UPDATE' then
    if new.warning and not old.warning then new.warning_issued_at := now(); end if;
    if not new.warning then new.warning_reason := null; new.warning_issued_at := null; end if;
    if new.status <> 'active' and old.status = 'active' then new.closed_at := now(); end if;
    if new.status = 'active' then new.closed_at := null; end if;
  end if;
  if new.user_id is null then
    select id into new.user_id from auth.users where lower(email) = new.email limit 1;
  end if;
  return new;
end $$;
create trigger agents_before_write before insert or update on public.agents
  for each row execute function public.agents_before_write();

-- Audit trail, requirement assignment and GHL outbox
create or replace function public.agents_after_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := coalesce(current_setting('app.reason', true), '');
begin
  if tg_op = 'INSERT' then
    insert into public.standing_events (agent_id, kind, to_value, reason) values (new.id, 'enrolled', new.color, nullif(r,''));
    insert into public.agent_requirements (agent_id, requirement_id)
      select new.id, id from public.requirements where is_active on conflict do nothing;
    if new.user_id is not null then
      update public.profiles set role = 'agent' where id = new.user_id and role = 'none';
    end if;
    perform public.enqueue_ghl_sync(new.id, 'enrolled');
    return new;
  end if;
  if new.color is distinct from old.color then
    insert into public.standing_events (agent_id, kind, from_value, to_value, reason) values (new.id, 'color', old.color, new.color, nullif(r,''));
  end if;
  if new.warning and not old.warning then
    insert into public.standing_events (agent_id, kind, to_value, reason) values (new.id, 'warning_issued', 'warning', coalesce(nullif(r,''), new.warning_reason));
  elsif old.warning and not new.warning then
    insert into public.standing_events (agent_id, kind, from_value, reason) values (new.id, 'warning_cleared', 'warning', nullif(r,''));
  end if;
  if new.status is distinct from old.status then
    insert into public.standing_events (agent_id, kind, from_value, to_value, reason) values (new.id, 'status', old.status, new.status, nullif(r,''));
  end if;
  if new.user_id is not null and old.user_id is distinct from new.user_id then
    update public.profiles set role = 'agent' where id = new.user_id and role = 'none';
  end if;
  if (new.color, new.warning, new.status) is distinct from (old.color, old.warning, old.status) then
    perform public.enqueue_ghl_sync(new.id, 'standing changed');
  end if;
  return new;
end $$;
create trigger agents_after_write after insert or update on public.agents
  for each row execute function public.agents_after_write();

-- New requirement templates are assigned to all active agents
create or replace function public.requirements_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_active then
    insert into public.agent_requirements (agent_id, requirement_id)
      select id, new.id from public.agents where status = 'active' on conflict do nothing;
  end if;
  return new;
end $$;
create trigger requirements_after_insert after insert on public.requirements
  for each row execute function public.requirements_after_insert();

-- New auth user -> profile, linked to an enrollment if the email matches
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role text := 'none'; admins jsonb;
begin
  select value into admins from public.settings where key = 'admin_emails';
  if admins is not null and admins ? lower(new.email) then v_role := 'admin'; end if;
  update public.agents set user_id = new.id where lower(email) = lower(new.email) and user_id is null;
  if found and v_role = 'none' then v_role := 'agent'; end if;
  insert into public.profiles (id, email, full_name, role)
  values (new.id, lower(new.email), new.raw_user_meta_data->>'full_name', v_role)
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- RPCs ----------
-- Admin: change standing with a reason recorded in the audit trail
create or replace function public.set_standing(p_agent_id uuid, p_color text default null, p_warning boolean default null,
  p_status text default null, p_reason text default null) returns public.agents
language plpgsql security definer set search_path = public as $$
declare a public.agents;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  perform set_config('app.reason', coalesce(p_reason,''), true);
  update public.agents set
    color = coalesce(p_color, color),
    warning = coalesce(p_warning, warning),
    warning_reason = case when p_warning then coalesce(p_reason, warning_reason) else warning_reason end,
    status = coalesce(p_status, status)
  where id = p_agent_id returning * into a;
  return a;
end $$;

-- Agent: mark own requirement as submitted
create or replace function public.submit_requirement(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.agent_requirements set status = 'submitted', agent_note = p_note, submitted_at = now()
   where id = p_id and agent_id = public.my_agent_id() and status in ('pending','submitted');
  if not found then raise exception 'not allowed'; end if;
end $$;

-- Admin: requeue every active agent (nightly reconcile / manual)
create or replace function public.ghl_reconcile_all() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'admins only'; end if;
  for r in select id from public.agents loop
    perform public.enqueue_ghl_sync(r.id, 'reconcile'); n := n + 1;
  end loop;
  return n;
end $$;

-- Dashboard view: one row per agent with progress and a suggested color
create or replace view public.agent_overview with (security_invoker = true) as
with req as (
  select ar.agent_id,
    count(*) filter (where ar.status <> 'waived') as total,
    count(*) filter (where ar.status = 'verified') as verified,
    count(*) filter (where ar.status = 'submitted') as submitted,
    count(*) filter (where ar.status in ('pending','submitted') and r.due_day < (current_date - a.start_date + 1)) as overdue,
    count(*) filter (where ar.status in ('pending','submitted') and r.due_day + 7 < (current_date - a.start_date + 1)) as overdue_7
  from public.agent_requirements ar
  join public.requirements r on r.id = ar.requirement_id
  join public.agents a on a.id = ar.agent_id
  group by ar.agent_id
), act as (
  select l.agent_id, sum(l.quantity / nullif(t.weekly_target,0)) / nullif((select count(*) from public.activity_types where weekly_target > 0),0) as week_pace
  from public.activity_logs l join public.activity_types t on t.key = l.activity_type
  where l.activity_date > current_date - 7
  group by l.agent_id
)
select a.*,
  least(greatest(current_date - a.start_date + 1, 0), a.program_days) as day_number,
  coalesce(req.total,0) as req_total, coalesce(req.verified,0) as req_verified,
  coalesce(req.submitted,0) as req_submitted, coalesce(req.overdue,0) as req_overdue,
  round(coalesce(act.week_pace,0)*100) as activity_pace_pct,
  case
    when a.status <> 'active' then null
    when coalesce(req.overdue_7,0) > 0 or (current_date - a.start_date >= 7 and coalesce(act.week_pace,0) < 0.5) then 'red'
    when coalesce(req.overdue,0) > 0 or (current_date - a.start_date >= 7 and coalesce(act.week_pace,0) < 0.8) then 'yellow'
    else 'green'
  end as suggested_color
from public.agents a
left join req on req.agent_id = a.id
left join act on act.agent_id = a.id;

-- ---------- Row level security ----------
alter table public.profiles enable row level security;
alter table public.settings enable row level security;
alter table public.agents enable row level security;
alter table public.requirements enable row level security;
alter table public.agent_requirements enable row level security;
alter table public.activity_types enable row level security;
alter table public.activity_logs enable row level security;
alter table public.standing_events enable row level security;
alter table public.resources enable row level security;
alter table public.ghl_sync_queue enable row level security;

create policy "self read" on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy "admin write" on public.profiles for update using (public.is_admin());

create policy "admin all" on public.settings for all using (public.is_admin()) with check (public.is_admin());

create policy "admin all" on public.agents for all using (public.is_admin()) with check (public.is_admin());
create policy "agent self" on public.agents for select using (user_id = auth.uid());

create policy "read" on public.requirements for select to authenticated using (true);
create policy "admin write" on public.requirements for all using (public.is_admin()) with check (public.is_admin());

create policy "admin all" on public.agent_requirements for all using (public.is_admin()) with check (public.is_admin());
create policy "agent self" on public.agent_requirements for select using (agent_id = public.my_agent_id());

create policy "read" on public.activity_types for select to authenticated using (true);
create policy "admin write" on public.activity_types for all using (public.is_admin()) with check (public.is_admin());

create policy "admin all" on public.activity_logs for all using (public.is_admin()) with check (public.is_admin());
create policy "agent read" on public.activity_logs for select using (agent_id = public.my_agent_id());
create policy "agent insert" on public.activity_logs for insert with check (agent_id = public.my_agent_id());
create policy "agent delete own recent" on public.activity_logs for delete
  using (agent_id = public.my_agent_id() and created_at > now() - interval '2 days');

create policy "admin all" on public.standing_events for all using (public.is_admin()) with check (public.is_admin());
create policy "agent self" on public.standing_events for select using (agent_id = public.my_agent_id());

create policy "read" on public.resources for select to authenticated using (is_active or public.is_admin());
create policy "admin write" on public.resources for all using (public.is_admin()) with check (public.is_admin());

create policy "admin all" on public.ghl_sync_queue for all using (public.is_admin()) with check (public.is_admin());

revoke execute on function public.ghl_reconcile_all() from public, anon;
revoke execute on function public.set_standing(uuid,text,boolean,text,text) from public, anon;
revoke execute on function public.submit_requirement(uuid,text) from public, anon;
revoke execute on function public.enqueue_ghl_sync(uuid,text) from public, anon, authenticated;
grant execute on function public.ghl_reconcile_all() to authenticated, service_role;
grant execute on function public.set_standing(uuid,text,boolean,text,text) to authenticated;
grant execute on function public.submit_requirement(uuid,text) to authenticated;
grant execute on function public.enqueue_ghl_sync(uuid,text) to service_role;

-- (migration: tighten_function_grants)
revoke execute on function public.agents_after_write(), public.agents_before_write(), public.handle_new_user(), public.requirements_after_insert(), public.touch_updated_at() from public, anon, authenticated;
revoke execute on function public.is_admin(), public.my_agent_id() from public, anon;
grant execute on function public.is_admin(), public.my_agent_id() to authenticated, service_role;

-- (migration: invite_only_and_warnings_off) see Supabase migration history for the full text:
-- handle_new_user refuses self sign-up unless the email is an enrolled agent, a listed admin, or app_metadata.invited is set;
-- set_standing refuses p_warning=true unless settings.warnings_enabled = true.
