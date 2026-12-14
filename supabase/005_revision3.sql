-- Revision 3: "100 Days to Success". Seasons (Prelicensing -> Onboarding -> Training), season-scoped tasks,
-- weekly tasks (LIVE DIALERS x3, 3 training calls, Commit to Your Week), registration questionnaire,
-- weekly commitments, carrier contracts, demo reset. Applied as migration "revision3_100_days".

-- ---------- Agents: 100 days + season ----------
alter table public.agents alter column program_days set default 100;
update public.agents set program_days = 100 where status = 'active' and program_days = 90;
alter table public.agents
  add column if not exists season text not null default 'prelicensing' check (season in ('prelicensing','onboarding','training')),
  add column if not exists season_started_on date,
  add column if not exists season_needs_review boolean not null default false;
update public.agents set season_started_on = start_date where season_started_on is null;

create or replace function public.season_rank(s text) returns int language sql immutable as $$
  select case s when 'prelicensing' then 1 when 'onboarding' then 2 when 'training' then 3 else 0 end $$;

create or replace function public.agents_season_before() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.season_started_on := coalesce(new.season_started_on, new.start_date);
  elsif new.season is distinct from old.season then new.season_started_on := public.llg_today();
  end if;
  return new;
end $$;
drop trigger if exists agents_season_before on public.agents;
create trigger agents_season_before before insert or update of season on public.agents
  for each row execute function public.agents_season_before();

-- Season history lives in the existing audit trail (standing_events, kind 'season').
create or replace function public.agents_season_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := nullif(coalesce(current_setting('app.reason', true), ''), '');
begin
  if tg_op = 'INSERT' or new.season is distinct from old.season then
    insert into public.standing_events (agent_id, kind, from_value, to_value, reason)
    values (new.id, 'season', case when tg_op = 'UPDATE' then old.season end, new.season, r);
  end if;
  return new;
end $$;
drop trigger if exists agents_season_after on public.agents;
create trigger agents_season_after after insert or update of season on public.agents
  for each row execute function public.agents_season_after();
insert into public.standing_events (agent_id, kind, to_value, reason, created_at)
  select id, 'season', season, 'Season tracking started', (start_date::timestamp at time zone 'America/New_York')
  from public.agents a where not exists (select 1 from public.standing_events e where e.agent_id = a.id and e.kind = 'season');

-- Season an agent was in on a given date (from the audit trail).
create or replace function public.agent_season_on(p_agent uuid, p_current text, d date) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select to_value from public.standing_events where agent_id = p_agent and kind = 'season'
       and (created_at at time zone 'America/New_York')::date <= d order by created_at desc limit 1),
    (select to_value from public.standing_events where agent_id = p_agent and kind = 'season' order by created_at limit 1),
    p_current) $$;

-- ---------- Requirements: season scope + auto keys ----------
alter table public.requirements drop constraint if exists requirements_category_check;
alter table public.requirements add constraint requirements_category_check
  check (category in ('training','licensing','activity','compliance','milestone','contracting','fast_start'));
alter table public.requirements drop constraint if exists requirements_deadline_from_check;
alter table public.requirements add constraint requirements_deadline_from_check
  check (deadline_from in ('enrollment','prerequisite','season'));
alter table public.requirements
  add column if not exists season text not null default 'all' check (season in ('enrollment','prelicensing','onboarding','training','all')),
  add column if not exists auto_key text;   -- registration | license | contract

-- ---------- Recurring tasks: seasons, weekly targets, call catalog ----------
alter table public.recurring_tasks
  add column if not exists seasons text[],            -- mandatory only in these seasons; null = every season
  add column if not exists per_week int,              -- weekly task: done when this many are logged that week
  add column if not exists is_call boolean not null default false;

-- ---------- Registration questionnaire ----------
create table if not exists public.agent_registrations (
  agent_id uuid primary key references public.agents(id) on delete cascade,
  licensed boolean not null,
  answers jsonb not null default '{}',
  submitted_at timestamptz not null default now()
);
alter table public.agent_registrations enable row level security;
create policy "admin all" on public.agent_registrations for all using (public.is_admin()) with check (public.is_admin());
create policy "agent read" on public.agent_registrations for select using (agent_id = public.my_agent_id());

-- ---------- Weekly commitments ----------
create table if not exists public.weekly_commitments (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  week_start date not null,                -- Monday
  call_ids uuid[] not null default '{}',
  answers jsonb not null default '{}',     -- { chapters, dials, season }
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agent_id, week_start)
);
alter table public.weekly_commitments enable row level security;
create policy "admin all" on public.weekly_commitments for all using (public.is_admin()) with check (public.is_admin());
create policy "agent read" on public.weekly_commitments for select using (agent_id = public.my_agent_id());
create policy "agent insert" on public.weekly_commitments for insert with check (agent_id = public.my_agent_id());
create policy "agent update" on public.weekly_commitments for update using (agent_id = public.my_agent_id()) with check (agent_id = public.my_agent_id());
grant select, insert, update, delete on public.agent_registrations, public.weekly_commitments to authenticated;

-- ---------- Task list ----------
drop view if exists public.agent_overview;
drop function if exists public.agent_task_list(uuid);
create function public.agent_task_list(p_agent_id uuid)
returns table (task_key text, kind text, ref_id uuid, title text, description text, due_date date,
               mandatory boolean, link_url text, time_label text, auto_key text, done boolean, status text, note text)
language plpgsql stable security definer set search_path = public as $$
declare a public.agents; t date := public.llg_today(); cur_rank int;
begin
  if not (public.is_admin() or p_agent_id = public.my_agent_id()) then raise exception 'not allowed'; end if;
  select * into a from public.agents where id = p_agent_id;
  if not found or a.status <> 'active' then return; end if;
  cur_rank := public.season_rank(a.season);
  return query
    -- One-time tasks: universal + current season. Earlier-season prerequisites count as satisfied.
    with mine as (
      select ar.*, r.title r_title, r.description r_desc, r.due_day, r.prerequisite_id, r.deadline_from,
             r.mandatory r_mandatory, r.resource_url, r.season r_season, r.auto_key r_auto
      from public.agent_requirements ar join public.requirements r on r.id = ar.requirement_id
      where ar.agent_id = a.id and r.is_active
    )
    select 'req:' || m.id, 'requirement', m.id, m.r_title, m.r_desc,
           case when m.due_day is null then null
                when m.deadline_from = 'season' then a.season_started_on + m.due_day
                when m.deadline_from = 'prerequisite' and m.prerequisite_id is not null
                  then coalesce((p.completed_at at time zone 'America/New_York')::date, a.season_started_on) + m.due_day
                else a.start_date + m.due_day - 1 end,
           m.r_mandatory, m.resource_url, null::text, m.r_auto, m.status <> 'pending', m.status,
           case when m.r_auto = 'contract' and m.agent_note is not null then 'Carrier: ' || m.agent_note end
    from mine m left join mine p on p.requirement_id = m.prerequisite_id
    where (m.r_season in ('enrollment','all') or m.r_season = a.season)
      and (m.prerequisite_id is null or p.id is null or p.completed_at is not null
           or public.season_rank(p.r_season) between 1 and cur_rank - 1)
  union all
    -- Daily recurring: mandatory occurrences (by the season on that date), plus today's calls the agent committed to.
    select 'rec:' || x.id || ':' || x.d, 'recurring', x.id, x.title, x.description, x.d, x.mand,
           x.link_url, x.time_label, x.auto_key,
           case when x.auto_key = 'daily_report'
                then exists (select 1 from public.daily_reports dr where dr.agent_id = a.id and dr.report_date = x.d)
                else exists (select 1 from public.task_completions c where c.agent_id = a.id and c.recurring_task_id = x.id and c.task_date = x.d) end,
           null::text,
           case when not x.mand then 'You committed to this call' end
    from (
      select rt.*, d::date d,
             rt.mandatory and (rt.seasons is null or public.agent_season_on(a.id, a.season, d::date) = any(rt.seasons)) mand,
             exists (select 1 from public.weekly_commitments wc where wc.agent_id = a.id
                       and wc.week_start = d::date - (extract(isodow from d)::int - 1) and rt.id = any(wc.call_ids)) committed
      from public.recurring_tasks rt
      cross join generate_series(a.start_date, t, interval '1 day') d
      where rt.is_active and rt.per_week is null and extract(isodow from d)::int = any(rt.weekdays)
    ) x
    where x.mand or (x.d = t and x.committed)
  union all
    -- Weekly tasks (full weeks from enrollment): one per week, due on its weekday, done once the weekly count is met.
    select 'wk:' || y.id || ':' || y.w, 'weekly', y.id, y.title, y.description, y.due, true,
           y.link_url, y.time_label, y.auto_key, y.cnt >= y.per_week,
           case when y.logged_today then 'logged_today' end,
           case when y.per_week > 1 then y.cnt || ' of ' || y.per_week || ' this week' end
    from (
      select rt.*, w.w::date w, (w.w::date + (rt.weekdays[1] - 1)) due,
             case rt.auto_key
               when 'weekly_commitment' then (select count(*)::int from public.weekly_commitments wc where wc.agent_id = a.id and wc.week_start = w.w::date)
               when 'calls_per_week' then (select count(*)::int from public.task_completions c join public.recurring_tasks k on k.id = c.recurring_task_id and k.is_call
                                           where c.agent_id = a.id and c.task_date between w.w::date and w.w::date + 6)
               else (select count(*)::int from public.task_completions c where c.agent_id = a.id and c.recurring_task_id = rt.id and c.task_date between w.w::date and w.w::date + 6)
             end cnt,
             exists (select 1 from public.task_completions c where c.agent_id = a.id and c.recurring_task_id = rt.id and c.task_date = t) logged_today
      from public.recurring_tasks rt
      cross join generate_series(date_trunc('week', a.start_date::timestamp), date_trunc('week', t::timestamp), interval '7 days') w
      where rt.is_active and rt.per_week is not null and rt.mandatory and w.w::date >= a.start_date
        and (rt.seasons is null or public.agent_season_on(a.id, a.season, w.w::date) = any(rt.seasons))
    ) y;
end $$;
revoke execute on function public.agent_task_list(uuid) from public, anon;
grant execute on function public.agent_task_list(uuid) to authenticated;

-- ---------- Agent check-off (carrier name required for contracts) ----------
drop function if exists public.agent_set_requirement(uuid, boolean);
create function public.agent_set_requirement(p_id uuid, p_done boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  select r.auto_key into k from public.agent_requirements ar join public.requirements r on r.id = ar.requirement_id where ar.id = p_id;
  if p_done then
    if not exists (select 1 from public.agent_task_list(public.my_agent_id()) l where l.kind = 'requirement' and l.ref_id = p_id) then
      raise exception 'This task is locked until its prerequisite is complete.';
    end if;
    if k = 'contract' and coalesce(trim(p_note), '') = '' then raise exception 'Enter the insurance company name.'; end if;
    if k = 'registration' then raise exception 'Complete the questionnaire to finish this task.'; end if;
    update public.agent_requirements set status = 'submitted', submitted_at = now(),
           agent_note = coalesce(nullif(trim(p_note), ''), agent_note)
     where id = p_id and agent_id = public.my_agent_id() and status = 'pending';
  else
    update public.agent_requirements set status = 'pending', submitted_at = null
     where id = p_id and agent_id = public.my_agent_id() and status = 'submitted' and k is distinct from 'registration';
  end if;
end $$;
revoke execute on function public.agent_set_requirement(uuid, boolean, text) from public, anon;
grant execute on function public.agent_set_requirement(uuid, boolean, text) to authenticated;

-- ---------- Automatic season transitions ----------
create or replace function public.agent_requirements_season() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if new.status = 'pending' or old.status <> 'pending' then return new; end if;
  select auto_key into k from public.requirements where id = new.requirement_id;
  if k = 'license' then
    perform set_config('app.reason', 'Automatic: state license obtained', true);
    update public.agents set season = 'onboarding' where id = new.agent_id and season = 'prelicensing';
  elsif k = 'contract' and (select count(*) from public.agent_requirements ar join public.requirements r on r.id = ar.requirement_id
                             where ar.agent_id = new.agent_id and r.auto_key = 'contract' and r.is_active and ar.status <> 'pending') >= 3 then
    perform set_config('app.reason', 'Automatic: three insurance company contracts secured', true);
    update public.agents set season = 'training' where id = new.agent_id and season in ('prelicensing','onboarding');
  end if;
  return new;
end $$;
drop trigger if exists agent_requirements_season on public.agent_requirements;
create trigger agent_requirements_season after update of status on public.agent_requirements
  for each row execute function public.agent_requirements_season();
revoke execute on function public.agent_requirements_season(), public.agents_season_after(), public.agents_season_before() from public, anon, authenticated;

-- ---------- Registration submit ----------
create or replace function public.submit_registration(p_licensed boolean, p_answers jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare aid uuid := public.my_agent_id(); a public.agents;
begin
  if aid is null then raise exception 'not enrolled'; end if;
  select * into a from public.agents where id = aid;
  insert into public.agent_registrations (agent_id, licensed, answers) values (aid, p_licensed, coalesce(p_answers, '{}'))
  on conflict (agent_id) do update set licensed = excluded.licensed, answers = excluded.answers, submitted_at = now();
  update public.agent_requirements ar set status = 'submitted', submitted_at = now()
    from public.requirements r where r.id = ar.requirement_id and r.auto_key = 'registration' and ar.agent_id = aid and ar.status = 'pending';
  if p_licensed and a.season = 'prelicensing' then
    perform set_config('app.reason', 'Agent reported already licensed (awaiting admin confirmation)', true);
    update public.agents set season = 'onboarding', season_needs_review = true where id = aid;
  elsif p_licensed is distinct from (a.season <> 'prelicensing') then
    update public.agents set season_needs_review = true where id = aid;
  end if;
end $$;
revoke execute on function public.submit_registration(boolean, jsonb) from public, anon;
grant execute on function public.submit_registration(boolean, jsonb) to authenticated;

-- ---------- Demo reset (admins; test agents with @example.com emails only) ----------
create or replace function public.admin_reset_demo(p_agent_id uuid, p_licensed boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.agents where id = p_agent_id and email like '%@example.com') then
    raise exception 'Reset is only available for demo agents (@example.com).';
  end if;
  delete from public.daily_reports where agent_id = p_agent_id;
  delete from public.task_completions where agent_id = p_agent_id;
  delete from public.weekly_commitments where agent_id = p_agent_id;
  delete from public.agent_registrations where agent_id = p_agent_id;
  delete from public.standing_events where agent_id = p_agent_id;
  update public.agent_requirements set status = 'pending', submitted_at = null, verified_at = null, verified_by = null,
         agent_note = null, admin_note = null where agent_id = p_agent_id;
  perform set_config('app.reason', 'Demo reset', true);
  update public.agents set start_date = public.llg_today(), program_days = 100, status = 'active', color = 'green', warning = false,
         season = case when p_licensed then 'onboarding' else 'prelicensing' end, season_needs_review = false
   where id = p_agent_id;
  update public.agents set season_started_on = start_date where id = p_agent_id;
  insert into public.standing_events (agent_id, kind, to_value, reason)
    select id, 'season', season, 'Demo reset' from public.agents where id = p_agent_id
    and not exists (select 1 from public.standing_events where agent_id = p_agent_id and kind = 'season');
end $$;
revoke execute on function public.admin_reset_demo(uuid, boolean) from public, anon;
grant execute on function public.admin_reset_demo(uuid, boolean) to authenticated;

-- ---------- Overview ----------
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
  exists (select 1 from public.agent_registrations g where g.agent_id = a.id) as registered,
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

-- ---------- Program content (CEO-directed; provisional defaults marked in descriptions) ----------
do $$
declare sit uuid; pass uuid; apply_lic uuid; lic uuid; warm uuid; prep uuid; sell uuid; buy uuid; fs uuid;
begin
  if exists (select 1 from public.requirements where auto_key = 'registration') then return; end if;

  -- Retire placeholders and superseded rules (history kept; is_active=false hides them).
  update public.requirements set is_active = false
   where description like '%(placeholder)%' or title in ('Complete onboarding orientation', 'Submit Personal Application',
         'Listen to LIVE DIALERS in the MACC Room', 'Receive First Set of Leads', 'Attend four weekly team training calls', 'Submit first application');
  update public.requirements set prerequisite_id = null, deadline_from = 'enrollment'
   where title in ('Attend an Agency Selection Call', 'Buy Conference Ticket');

  -- Universal enrollment tasks
  insert into public.requirements (title, description, category, due_day, season, auto_key, sort) values
    ('Complete Registration Questionnaire', 'Tell Us About Yourself.', 'milestone', 1, 'enrollment', 'registration', 1);
  insert into public.requirements (title, description, category, due_day, season, sort) values
    ('Save the Agency Phone Number: 540-340-6938', 'Save 540-340-6938 in your phone as Larsen Life Group.', 'milestone', 1, 'enrollment', 2),
    ('Submit a Professional Headshot', 'Deadline is a provisional default (7 days).', 'milestone', 7, 'enrollment', 3),
    ('Attend a New Agent Masterclass', 'Wednesdays, 6 PM ET.', 'training', 14, 'enrollment', 5);
  update public.requirements set season = 'enrollment', due_day = 7, sort = 4, description = 'Mondays, 2 PM ET (2nd Interview Call).'
   where title = 'Attend an Agency Selection Call';

  -- Prelicensing
  insert into public.requirements (title, description, category, due_day, season, sort) values
    ('Get the Prelicensing Course', 'As soon as possible. Deadline is a provisional default (3 days).', 'licensing', 3, 'prelicensing', 10);
  update public.requirements set title = 'Sit for the State Exam', season = 'prelicensing', sort = 11,
         description = 'Within 21 days of enrollment.' where title = 'Take State Exam' returning id into sit;
  update public.requirements set season = 'prelicensing', sort = 12, description = 'Check this off once you receive a passing result.'
   where title = 'Pass State Exam' returning id into pass;
  insert into public.requirements (title, description, category, due_day, season, sort) values
    ('Get Fingerprinted', null, 'licensing', null, 'prelicensing', 13);
  insert into public.requirements (title, category, due_day, season, prerequisite_id, deadline_from, sort) values
    ('Apply for State License', 'licensing', null, 'prelicensing', pass, 'prerequisite', 14) returning id into apply_lic;
  insert into public.requirements (title, description, category, due_day, season, prerequisite_id, deadline_from, auto_key, sort) values
    ('Obtain State License', 'Checking this off moves you into Onboarding.', 'licensing', null, 'prelicensing', apply_lic, 'prerequisite', 'license', 15) returning id into lic;

  -- Onboarding
  insert into public.requirements (title, description, category, due_day, season, prerequisite_id, deadline_from, sort) values
    ('Apply to Symmetry', 'Deadline is a provisional default (7 days).', 'contracting', 7, 'onboarding', lic, 'prerequisite', 20);
  update public.requirements set title = 'Schedule a Dialing Role-Play Session with Sara', season = 'onboarding', prerequisite_id = null,
         deadline_from = 'season', due_day = 7, sort = 21, description = 'Email sara@larsenlifegroup.com. Deadline is a provisional default (7 days).'
   where title = 'Schedule a Role Play Session with Sara';
  update public.requirements set season = 'onboarding', deadline_from = 'season', due_day = 7, sort = 22,
         description = 'As soon as possible. Deadline is a provisional default (7 days).' where title = 'Buy Conference Ticket';
  insert into public.requirements (title, description, category, due_day, season, sort) values
    ('Complete Corporate Fast Start', 'Complete every required step, in order, with no skipping. Individual steps will be added as a checklist.', 'fast_start', null, 'onboarding', 23),
    ('Complete Launch Course', null, 'training', null, 'onboarding', 24);
  insert into public.requirements (title, description, category, due_day, season, auto_key, sort) values
    ('Insurance Company Contract 1 of 3', 'Enter the carrier name when you check this off.', 'contracting', null, 'onboarding', 'contract', 25),
    ('Insurance Company Contract 2 of 3', 'Enter the carrier name when you check this off.', 'contracting', null, 'onboarding', 'contract', 26),
    ('Insurance Company Contract 3 of 3', 'Securing your third contract moves you into Training.', 'contracting', null, 'onboarding', 'contract', 27);

  -- Training
  update public.requirements set title = 'Get Two Warm Market Clients', season = 'training', prerequisite_id = null, sort = 30, description = null
   where title = 'Find 2 Warm Market Clients' returning id into warm;
  insert into public.requirements (title, category, due_day, season, prerequisite_id, deadline_from, sort) values
    ('Prepare for Your Warm Market Appointments with Sara', 'training', null, 'training', warm, 'prerequisite', 31) returning id into prep;
  update public.requirements set title = 'Sell to Your Warm Market Clients', season = 'training', prerequisite_id = prep, sort = 32,
         description = 'Only while licensed and appointed with the carrier.' where title = 'Submit 2 Warm Market Applications' returning id into sell;
  update public.requirements set title = 'Buy Leads', season = 'training', prerequisite_id = sell, sort = 33,
         description = 'Available after you sell to your warm market clients.' where title = 'Purchase Leads' returning id into buy;
  update public.requirements set title = 'Set Up LIVE DIAL Time', season = 'training', prerequisite_id = buy, sort = 34, description = null
   where title = 'Sign Up for LIVE DIAL';

  -- Recurring calls: the full weekly schedule (optional unless noted), Eastern time.
  update public.recurring_tasks set mandatory_after_requirement_id = null, is_call = true, mandatory = false where auto_key is null;
  update public.recurring_tasks set title = 'Accountability', sort = 1 where title = 'Accountability Call';
  update public.recurring_tasks set mandatory = true, seasons = '{prelicensing}', sort = 3,
         description = 'Required every Tuesday during Prelicensing.' where title = 'Baseshop Collective';
  update public.recurring_tasks set title = '$40K Producer', sort = 4 where title = '40K Producer Call';
  update public.recurring_tasks set sort = 5 where title = 'National Call';
  update public.recurring_tasks set title = 'Master Collective', sort = 10 where title = 'Master Collective Call';
  insert into public.recurring_tasks (title, weekdays, time_label, mandatory, is_call, link_url, sort) values
    ('Agency Selection Call (2nd Interview Call)', '{1}', '2:00 PM ET', false, true, 'https://www.larsenlifegroup.com/callschedule', 2),
    ('New Agent Masterclass', '{3}', '6:00 PM ET', false, true, 'https://www.larsenlifegroup.com/callschedule', 6),
    ('Prospecting Call', '{3}', '7:00 PM ET', false, true, 'https://www.larsenlifegroup.com/callschedule', 7),
    ('Be a Better Builder', '{4}', '10:00 AM ET', false, true, 'https://www.larsenlifegroup.com/callschedule', 8),
    ('Getting Unstuck', '{4}', '12:00 PM ET', false, true, 'https://www.larsenlifegroup.com/callschedule', 9);

  -- Weekly tasks
  insert into public.recurring_tasks (title, description, weekdays, time_label, mandatory, per_week, seasons, auto_key, sort) values
    ('Commit to Your Week', 'Choose the training calls you will tune into this week.', '{1}', 'By 9:00 AM ET (provisional)', true, 1, null, 'weekly_commitment', 0),
    ('Watch LIVE DIALERS in the MACC Room', 'Three times this week. Log each one.', '{5}', '3 times this week', true, 3, '{onboarding}', null, 20),
    ('Attend 3 Training Calls', 'Counted from the calls you check off or report in your daily tracker.', '{5}', '3 calls this week', true, 3, '{training}', 'calls_per_week', 21);
end $$;
