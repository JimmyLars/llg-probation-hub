-- Agent Portal Revision 1: recurring tasks, task check-offs, daily reports.
-- Production numbers are collected for mentorship only and never affect standing.

create table public.recurring_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  weekdays int[] not null,               -- ISO weekday numbers, 1 = Monday ... 7 = Sunday
  time_label text,                       -- e.g. '11:00 AM ET'
  mandatory boolean not null default true,
  link_url text,
  auto_key text,                         -- 'daily_report': completed automatically by submitting the daily report
  is_active boolean not null default true,
  sort int not null default 100,
  created_at timestamptz not null default now()
);

create table public.task_completions (
  agent_id uuid not null references public.agents(id) on delete cascade,
  recurring_task_id uuid not null references public.recurring_tasks(id) on delete cascade,
  task_date date not null,
  completed_at timestamptz not null default now(),
  primary key (agent_id, recurring_task_id, task_date)
);

create table public.daily_reports (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  report_date date not null,
  answers jsonb not null default '{}'::jsonb,
  dials int, contacts int, appointments_set int,   -- mentorship visibility only
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agent_id, report_date)
);
create index on public.daily_reports (report_date desc);

alter table public.recurring_tasks enable row level security;
alter table public.task_completions enable row level security;
alter table public.daily_reports enable row level security;
create policy "read" on public.recurring_tasks for select to authenticated using (true);
create policy "admin write" on public.recurring_tasks for all using (public.is_admin()) with check (public.is_admin());
create policy "admin all" on public.task_completions for all using (public.is_admin()) with check (public.is_admin());
create policy "agent read" on public.task_completions for select using (agent_id = public.my_agent_id());
create policy "agent insert" on public.task_completions for insert with check (agent_id = public.my_agent_id());
create policy "agent delete" on public.task_completions for delete using (agent_id = public.my_agent_id());
create policy "admin all" on public.daily_reports for all using (public.is_admin()) with check (public.is_admin());
create policy "agent read" on public.daily_reports for select using (agent_id = public.my_agent_id());
create policy "agent insert" on public.daily_reports for insert with check (agent_id = public.my_agent_id());
create policy "agent update" on public.daily_reports for update using (agent_id = public.my_agent_id()) with check (agent_id = public.my_agent_id());

insert into public.recurring_tasks (title, weekdays, time_label, mandatory, auto_key, sort, description) values
  ('Baseshop Collective', '{2}', '11:00 AM ET', true, null, 10, null),
  ('40K Producer Call', '{2}', '1:00 PM ET', true, null, 20, null),
  ('National Call', '{3}', '12:30 PM ET', true, null, 30, null),
  ('Master Collective Call', '{5}', '11:00 AM ET', true, null, 40, null),
  ('Accountability Call', '{1,2,3,4,5}', '9:00 AM ET', false, null, 5, 'Bonus. Optional, never affects standing.'),
  ('Daily Activity Tracker submission', '{1,2,3,4,5}', 'By end of day', true, 'daily_report', 90, 'Completed automatically when you submit "Tell Us About Your Day".');

create or replace function public.llg_today() returns date
language sql stable as $$ select (now() at time zone 'America/New_York')::date $$;

-- Every task due on or before today for one agent: one-time requirements and recurring occurrences.
create or replace function public.agent_task_list(p_agent_id uuid)
returns table (task_key text, kind text, ref_id uuid, title text, description text, due_date date,
               mandatory boolean, link_url text, time_label text, auto_key text, done boolean, status text)
language plpgsql stable security definer set search_path = public as $$
declare a public.agents; t date := public.llg_today();
begin
  if not (public.is_admin() or p_agent_id = public.my_agent_id()) then raise exception 'not allowed'; end if;
  select * into a from public.agents where id = p_agent_id;
  if not found or a.status <> 'active' then return; end if;
  return query
    select 'req:' || ar.id, 'requirement', ar.id, r.title, r.description, (a.start_date + r.due_day - 1),
           true, r.resource_url, null::text, null::text, ar.status <> 'pending', ar.status
    from public.agent_requirements ar join public.requirements r on r.id = ar.requirement_id
    where ar.agent_id = a.id and (a.start_date + r.due_day - 1) <= t
  union all
    select 'rec:' || rt.id || ':' || d::date, 'recurring', rt.id, rt.title, rt.description, d::date,
           rt.mandatory, rt.link_url, rt.time_label, rt.auto_key,
           case when rt.auto_key = 'daily_report'
                then exists (select 1 from public.daily_reports dr where dr.agent_id = a.id and dr.report_date = d::date)
                else exists (select 1 from public.task_completions c where c.agent_id = a.id and c.recurring_task_id = rt.id and c.task_date = d::date) end,
           null::text
    from public.recurring_tasks rt
    cross join generate_series(a.start_date, t, interval '1 day') d
    where rt.is_active and extract(isodow from d)::int = any(rt.weekdays);
end $$;
revoke execute on function public.agent_task_list(uuid) from public, anon;
grant execute on function public.agent_task_list(uuid) to authenticated;

-- Agent checks or unchecks a one-time requirement from the dashboard (admin still verifies).
create or replace function public.agent_set_requirement(p_id uuid, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_done then
    update public.agent_requirements set status = 'submitted', submitted_at = now()
     where id = p_id and agent_id = public.my_agent_id() and status = 'pending';
  else
    update public.agent_requirements set status = 'pending', submitted_at = null
     where id = p_id and agent_id = public.my_agent_id() and status = 'submitted';
  end if;
end $$;
revoke execute on function public.agent_set_requirement(uuid, boolean) from public, anon;
grant execute on function public.agent_set_requirement(uuid, boolean) to authenticated;

-- Overview: task counts replace production pace. Suggested color uses mandatory overdue tasks only
-- (placeholder thresholds; final scoring is still under discovery).
drop view if exists public.agent_overview;
create view public.agent_overview with (security_invoker = true) as
with req as (
  select ar.agent_id,
    count(*) filter (where ar.status <> 'waived') as total,
    count(*) filter (where ar.status = 'verified') as verified,
    count(*) filter (where ar.status = 'submitted') as submitted
  from public.agent_requirements ar group by ar.agent_id
)
select a.*,
  least(greatest(public.llg_today() - a.start_date + 1, 0), a.program_days) as day_number,
  coalesce(req.total,0) as req_total, coalesce(req.verified,0) as req_verified, coalesce(req.submitted,0) as req_submitted,
  coalesce(tk.due_total,0) as tasks_due_total, coalesce(tk.overdue,0) as tasks_overdue,
  coalesce(tk.due_today,0) as tasks_due_today, coalesce(tk.days_overdue,0) as days_overdue,
  coalesce(tk.overdue,0) as req_overdue,
  lr.last_report_date,
  case
    when a.status <> 'active' then null
    when coalesce(tk.days_overdue,0) > 7 then 'red'
    when coalesce(tk.overdue,0) > 0 then 'yellow'
    else 'green'
  end as suggested_color
from public.agents a
left join req on req.agent_id = a.id
left join lateral (
  select count(*) filter (where l.mandatory and not l.done) as due_total,
         count(*) filter (where l.mandatory and not l.done and l.due_date < public.llg_today()) as overdue,
         count(*) filter (where l.mandatory and not l.done and l.due_date = public.llg_today()) as due_today,
         max(public.llg_today() - l.due_date) filter (where l.mandatory and not l.done and l.due_date < public.llg_today()) as days_overdue
  from public.agent_task_list(a.id) l
) tk on true
left join lateral (select max(report_date) as last_report_date from public.daily_reports dr where dr.agent_id = a.id) lr on true;
