-- "Let's Get You Started" onboarding checklist (optional per agent; separate from weekly scoring and interventions).
alter table public.agents add column if not exists onboarding_checklist boolean not null default true;

create table if not exists public.agent_onboarding (
  agent_id uuid not null references public.agents(id) on delete cascade,
  item_key text not null,
  completed_at timestamptz not null default now(),
  primary key (agent_id, item_key)
);
alter table public.agent_onboarding enable row level security;
create policy "admin all" on public.agent_onboarding for all using (public.is_admin()) with check (public.is_admin());
create policy "agent read" on public.agent_onboarding for select using (agent_id = public.my_agent_id());
create policy "agent insert" on public.agent_onboarding for insert with check (agent_id = public.my_agent_id());
create policy "agent delete" on public.agent_onboarding for delete using (agent_id = public.my_agent_id());
grant select, insert, delete on public.agent_onboarding to authenticated;

-- Admin-editable checklist links (Master Your Schedule URL). Applied with execute_sql.
insert into public.settings(key, value) values ('onboarding', '{"mastery_url":"https://www.larsenlifegroup.com/mastery"}'::jsonb) on conflict (key) do nothing;
create policy "signed-in read onboarding" on public.settings for select using (key = 'onboarding' and auth.uid() is not null);
