-- AskJimLarsen AI Mentor (HELP page). Knowledge and usage live server-side; only the mentor edge function reads the knowledge.
create extension if not exists pg_net;
create table if not exists public.mentor_chunks (
  id bigserial primary key,
  source text not null,
  content text not null,
  tsv tsvector generated always as (to_tsvector('english', source || ' ' || content)) stored
);
create index if not exists mentor_chunks_tsv on public.mentor_chunks using gin (tsv);
alter table public.mentor_chunks enable row level security;      -- no policies: not readable by agents or the browser
revoke all on public.mentor_chunks from anon, authenticated;

create table if not exists public.mentor_usage (
  id bigserial primary key,
  user_id uuid not null,
  agent_id uuid references public.agents(id) on delete set null,
  created_at timestamptz not null default now(),
  usage_date date not null default public.llg_today(),
  model text,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_usd numeric(10,6) not null default 0,
  status text not null default 'ok'   -- ok | error
);
create index if not exists mentor_usage_user_day on public.mentor_usage (user_id, usage_date);
alter table public.mentor_usage enable row level security;
create policy "admin read" on public.mentor_usage for select using (public.is_admin());
grant select on public.mentor_usage to authenticated;

-- Per-agent daily limit override (null = program default in settings.mentor).
alter table public.agents add column if not exists mentor_daily_limit int;

insert into public.settings (key, value) values
  ('mentor', '{"enabled": true, "daily_limit": 20, "model": "gpt-5.4-mini", "price_in_per_m": 0.75, "price_out_per_m": 4.50}'::jsonb)
on conflict (key) do nothing;

-- Keyword retrieval (any-word match, ranked). Service role only.
create or replace function public.mentor_search(p_query text, p_limit int default 4)
returns table (source text, content text, rank real)
language sql stable security definer set search_path = public as $$
  with q as (select nullif(replace(plainto_tsquery('english', p_query)::text, ' & ', ' | '), '')::tsquery as tq)
  select c.source, c.content, ts_rank_cd(c.tsv, q.tq, 1) as rank
  from public.mentor_chunks c, q
  where q.tq is not null and c.tsv @@ q.tq
  order by rank desc limit greatest(1, least(p_limit, 8));
$$;
revoke execute on function public.mentor_search(text, int) from public, anon, authenticated;
grant execute on function public.mentor_search(text, int) to service_role;

-- What the signed-in user has left today.
create or replace function public.mentor_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled', coalesce((s.value->>'enabled')::boolean, false),
    'limit', coalesce(a.mentor_daily_limit, (s.value->>'daily_limit')::int, 20),
    'used', (select count(*) from public.mentor_usage u where u.user_id = auth.uid() and u.usage_date = public.llg_today() and u.status = 'ok'))
  from public.settings s left join public.agents a on a.user_id = auth.uid()
  where s.key = 'mentor';
$$;
revoke execute on function public.mentor_status() from public, anon;
grant execute on function public.mentor_status() to authenticated;

-- Admin cost summary by agent and day.
create or replace view public.mentor_usage_summary with (security_invoker = true) as
select u.usage_date, u.user_id, a.full_name, count(*) filter (where u.status = 'ok') as messages,
       sum(u.input_tokens) as input_tokens, sum(u.output_tokens) as output_tokens, sum(u.cost_usd) as cost_usd
from public.mentor_usage u left join public.agents a on a.id = u.agent_id
group by u.usage_date, u.user_id, a.full_name;
grant select on public.mentor_usage_summary to authenticated;
