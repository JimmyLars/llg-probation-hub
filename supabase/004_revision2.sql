-- Agent Portal Revision 2: deadline-based tasks with simple prerequisites, exam-gated training calls,
-- Upcoming tasks with countdowns, featured resources. Applied as migration "agent_portal_revision2".

-- 1. Requirements: optional prerequisite, deadline anchor, optional deadline, mandatory/optional.
alter table public.requirements
  add column if not exists prerequisite_id uuid references public.requirements(id) on delete set null,
  add column if not exists deadline_from text not null default 'enrollment' check (deadline_from in ('enrollment','prerequisite')),
  add column if not exists mandatory boolean not null default true;
alter table public.requirements alter column due_day drop not null;   -- null = no deadline
alter table public.requirements alter column due_day drop default;
comment on column public.requirements.due_day is 'Days allowed. From enrollment: due on program day N. From prerequisite: due N days after the prerequisite is completed. Null = no deadline.';

-- When an agent (or admin) completes a requirement. Starts the countdown of tasks that depend on it.
alter table public.agent_requirements add column if not exists completed_at timestamptz;
update public.agent_requirements set completed_at = coalesce(verified_at, submitted_at, now()) where status <> 'pending' and completed_at is null;

create or replace function public.agent_requirements_completed() returns trigger
language plpgsql as $$
begin
  if new.status = 'pending' then new.completed_at := null;
  elsif new.completed_at is null then new.completed_at := now();
  end if;
  return new;
end $$;
drop trigger if exists agent_requirements_completed on public.agent_requirements;
create trigger agent_requirements_completed before insert or update of status on public.agent_requirements
  for each row execute function public.agent_requirements_completed();
revoke execute on function public.agent_requirements_completed() from public, anon, authenticated;

-- 2. Recurring tasks: optional until the agent completes a given requirement (e.g. Pass State Exam).
alter table public.recurring_tasks
  add column if not exists mandatory_after_requirement_id uuid references public.requirements(id) on delete set null;

-- 3. Resources: featured (shown prominently at the top of the agent's Resources page).
alter table public.resources add column if not exists featured boolean not null default false;

-- 4. Task list: unlocked requirements (any due date, done or not) + recurring occurrences up to today.
drop view if exists public.agent_overview;
drop function if exists public.agent_task_list(uuid);
create function public.agent_task_list(p_agent_id uuid)
returns table (task_key text, kind text, ref_id uuid, title text, description text, due_date date,
               mandatory boolean, link_url text, time_label text, auto_key text, done boolean, status text, note text)
language plpgsql stable security definer set search_path = public as $$
declare a public.agents; t date := public.llg_today();
begin
  if not (public.is_admin() or p_agent_id = public.my_agent_id()) then raise exception 'not allowed'; end if;
  select * into a from public.agents where id = p_agent_id;
  if not found or a.status <> 'active' then return; end if;
  return query
    with mine as (
      select ar.*, r.title r_title, r.description r_desc, r.due_day, r.prerequisite_id, r.deadline_from,
             r.mandatory r_mandatory, r.resource_url
      from public.agent_requirements ar join public.requirements r on r.id = ar.requirement_id
      where ar.agent_id = a.id and r.is_active
    )
    select 'req:' || m.id, 'requirement', m.id, m.r_title, m.r_desc,
           case when m.due_day is null then null
                when m.prerequisite_id is not null and m.deadline_from = 'prerequisite'
                  then (p.completed_at at time zone 'America/New_York')::date + m.due_day
                else a.start_date + m.due_day - 1 end,
           m.r_mandatory, m.resource_url, null::text, null::text, m.status <> 'pending', m.status, null::text
    from mine m left join mine p on p.requirement_id = m.prerequisite_id
    where m.prerequisite_id is null or p.id is null or p.completed_at is not null   -- locked tasks stay hidden
  union all
    select 'rec:' || rt.id || ':' || d::date, 'recurring', rt.id, rt.title, rt.description, d::date,
           rt.mandatory and (rt.mandatory_after_requirement_id is null
                             or (g.completed_at is not null and d::date >= (g.completed_at at time zone 'America/New_York')::date)),
           rt.link_url, rt.time_label, rt.auto_key,
           case when rt.auto_key = 'daily_report'
                then exists (select 1 from public.daily_reports dr where dr.agent_id = a.id and dr.report_date = d::date)
                else exists (select 1 from public.task_completions c where c.agent_id = a.id and c.recurring_task_id = rt.id and c.task_date = d::date) end,
           null::text,
           case when rt.mandatory and rt.mandatory_after_requirement_id is not null
                 and (g.completed_at is null or d::date < (g.completed_at at time zone 'America/New_York')::date)
                then 'Optional until: ' || coalesce(gr.title, 'prerequisite') end
    from public.recurring_tasks rt
    cross join generate_series(a.start_date, t, interval '1 day') d
    left join public.requirements gr on gr.id = rt.mandatory_after_requirement_id
    left join public.agent_requirements g on g.agent_id = a.id and g.requirement_id = rt.mandatory_after_requirement_id
    where rt.is_active and extract(isodow from d)::int = any(rt.weekdays);
end $$;
revoke execute on function public.agent_task_list(uuid) from public, anon;
grant execute on function public.agent_task_list(uuid) to authenticated;

-- Agents may check off only tasks that are unlocked for them.
create or replace function public.agent_set_requirement(p_id uuid, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_done then
    if not exists (select 1 from public.agent_task_list(public.my_agent_id()) l where l.kind = 'requirement' and l.ref_id = p_id) then
      raise exception 'This task is locked until its prerequisite is complete.';
    end if;
    update public.agent_requirements set status = 'submitted', submitted_at = now()
     where id = p_id and agent_id = public.my_agent_id() and status = 'pending';
  else
    update public.agent_requirements set status = 'pending', submitted_at = null
     where id = p_id and agent_id = public.my_agent_id() and status = 'submitted';
  end if;
end $$;

-- Overview: only tasks due today or earlier count. Upcoming, locked and optional tasks never count.
create view public.agent_overview with (security_invoker = true) as
with req as (
  select ar.agent_id,
    count(*) filter (where ar.status <> 'waived') as total,
    count(*) filter (where ar.status = 'verified') as verified,
    count(*) filter (where ar.status = 'submitted') as submitted
  from public.agent_requirements ar join public.requirements r on r.id = ar.requirement_id and r.is_active
  group by ar.agent_id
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
  select count(*) filter (where l.mandatory and not l.done and l.due_date <= public.llg_today()) as due_total,
         count(*) filter (where l.mandatory and not l.done and l.due_date < public.llg_today()) as overdue,
         count(*) filter (where l.mandatory and not l.done and l.due_date = public.llg_today()) as due_today,
         max(public.llg_today() - l.due_date) filter (where l.mandatory and not l.done and l.due_date < public.llg_today()) as days_overdue
  from public.agent_task_list(a.id) l
) tk on true
left join lateral (select max(report_date) as last_report_date from public.daily_reports dr where dr.agent_id = a.id) lr on true;
grant select on public.agent_overview to authenticated;

-- 5. Seed: deadline-based and post-exam tasks (CEO-directed, Revision 2). New requirements are
-- assigned to every active agent by the requirements_after_insert trigger.
do $$
declare take uuid; pass uuid; warm uuid; buy uuid; recv uuid;
begin
  if exists (select 1 from public.requirements where title = 'Take State Exam') then return; end if;
  insert into public.requirements (title, description, category, due_day, sort) values
    ('Take State Exam', 'Sit for your state licensing exam within 21 days of enrollment.', 'licensing', 21, 1) returning id into take;
  insert into public.requirements (title, description, category, due_day, prerequisite_id, deadline_from, sort) values
    ('Pass State Exam', 'Check this off once you receive a passing result. Training calls become mandatory from that day.', 'licensing', null, take, 'prerequisite', 2) returning id into pass;
  insert into public.requirements (title, description, category, due_day, sort) values
    ('Buy Conference Ticket', null, 'milestone', 7, 3),
    ('Attend an Agency Selection Call', null, 'training', 7, 4);
  insert into public.requirements (title, description, category, due_day, prerequisite_id, deadline_from, sort) values
    ('Listen to LIVE DIALERS in the MACC Room', null, 'training', 7, pass, 'prerequisite', 6),
    ('Schedule a Role Play Session with Sara', 'Email sara@larsenlifegroup.com to book it.', 'training', 7, pass, 'prerequisite', 7),
    ('Submit Personal Application', null, 'milestone', null, pass, 'prerequisite', 9);
  insert into public.requirements (title, description, category, due_day, prerequisite_id, deadline_from, sort) values
    ('Find 2 Warm Market Clients', 'Required before you purchase leads.', 'activity', null, pass, 'prerequisite', 8) returning id into warm;
  insert into public.requirements (title, description, category, due_day, prerequisite_id, deadline_from, sort) values
    ('Submit 2 Warm Market Applications', 'Only once licensed and appointed to solicit.', 'milestone', null, warm, 'prerequisite', 10);
  insert into public.requirements (title, description, category, due_day, prerequisite_id, deadline_from, sort, mandatory) values
    ('Purchase Leads', 'Available after you find 2 warm market clients.', 'activity', null, warm, 'prerequisite', 11, true) returning id into buy;
  insert into public.requirements (title, description, category, due_day, prerequisite_id, deadline_from, sort) values
    ('Receive First Set of Leads', null, 'activity', null, buy, 'prerequisite', 12) returning id into recv;
  insert into public.requirements (title, description, category, due_day, prerequisite_id, deadline_from, sort) values
    ('Sign Up for LIVE DIAL', null, 'activity', null, recv, 'prerequisite', 13);

  -- Training calls are optional until the agent passes the state exam (no retroactive penalty).
  update public.recurring_tasks set mandatory_after_requirement_id = pass
   where title in ('Baseshop Collective', '40K Producer Call', 'National Call', 'Master Collective Call');
  update public.recurring_tasks set link_url = 'https://www.larsenlifegroup.com/callschedule'
   where auto_key is null and link_url is null;

  -- Placeholders that contradict Revision 2 (calls optional before the exam; applications only after licensing).
  update public.requirements set is_active = false
   where title in ('Attend four weekly team training calls', 'Submit first application');

  insert into public.resources (title, url, category, description, sort, featured)
  values ('Training Call Schedule & Zoom Links', 'https://www.larsenlifegroup.com/callschedule', 'Training calls',
          'Every LLG training call with its Zoom link.', 0, true);
end $$;
