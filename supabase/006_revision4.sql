-- Revision 4: Simplification & Accountability Engine. Weekly deterministic scoring (evaluated Saturday morning ET),
-- formal intervention flags, simplified milestones, part-time/full-time. Applied as migration "revision4_accountability_engine".

-- ---------- Agent profile ----------
alter table public.agents
  add column if not exists employment text not null default 'part_time' check (employment in ('part_time','full_time')),
  add column if not exists dialing_ready boolean not null default false;   -- has leads and is authorized to do business

-- ---------- Weekly evaluations (one per agent per reporting week) ----------
create table if not exists public.weekly_evaluations (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  week_start date not null,                      -- Monday of the evaluated week
  season text not null,
  employment text not null,
  color text not null check (color in ('green','yellow','red')),
  metrics jsonb not null default '[]',           -- [{key,label,color,detail}]
  raw jsonb not null default '{}',
  commit_missed boolean not null default false,
  commit_streak int not null default 0,          -- consecutive missed commitments ending this week
  red_streak int not null default 0,             -- consecutive RED weeks ending this week
  evaluated_at timestamptz not null default now(),
  original_color text,
  corrected_at timestamptz,
  corrected_by uuid references auth.users(id),
  correction_note text,
  unique (agent_id, week_start)
);
alter table public.weekly_evaluations enable row level security;
create policy "admin all" on public.weekly_evaluations for all using (public.is_admin()) with check (public.is_admin());
create policy "agent read" on public.weekly_evaluations for select using (agent_id = public.my_agent_id());

-- ---------- Formal intervention flags (one per agent per evaluated week, all triggers grouped) ----------
create table if not exists public.formal_interventions (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  week_start date not null,
  triggers text[] not null,
  status text not null default 'open' check (status in ('open','resolved')),
  warning_issued boolean not null default false,
  note text,
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (agent_id, week_start)
);
alter table public.formal_interventions enable row level security;
create policy "admin all" on public.formal_interventions for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.weekly_evaluations, public.formal_interventions to authenticated;

-- ---------- Week helpers ----------
-- Reporting window for the week starting Monday m: Saturday (m-2) through Friday (m+4).
-- Weekend work counts toward the week that follows, so no date is ever counted twice.
create or replace function public.llg_last_completed_monday() returns date language sql stable as $$
  select date_trunc('week', public.llg_today() - 5)::date $$;
create or replace function public.llg_current_monday() returns date language sql stable as $$
  select date_trunc('week', public.llg_today() + 2)::date $$;

-- Raw weekly numbers (no colors). Used for live progress and by the Saturday evaluation.
create or replace function public.week_metrics(p_agent_id uuid, p_monday date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a public.agents; s text; ws date := p_monday - 2; we date := p_monday + 4; j jsonb; dial boolean; tgt int;
begin
  if not (public.is_admin() or p_agent_id = public.my_agent_id() or auth.uid() is null) then raise exception 'not allowed'; end if;
  select * into a from public.agents where id = p_agent_id;
  s := public.agent_season_on(a.id, a.season, least(we, public.llg_today()));
  dial := s = 'training' and a.dialing_ready;
  tgt := case when a.employment = 'full_time' then 200 else 100 end;
  with r as (
    select dr.report_date d, dr.dials, dr.answers,
           coalesce((dr.answers->'work'->>'worked')::boolean, true) worked,
           coalesce((dr.answers->'environment'->>'macc_2hrs')::boolean, false) macc,
           coalesce((dr.answers->'dialing'->>'in_macc')::boolean, false) dial_macc
    from public.daily_reports dr where dr.agent_id = a.id and dr.report_date between ws and we
  )
  select jsonb_build_object(
    'week_start', p_monday, 'window_start', ws, 'window_end', we, 'season', s, 'employment', a.employment,
    'dialing_applicable', dial, 'daily_target', tgt, 'weekly_target', tgt * 5,
    'reports', (select count(distinct d) from r),
    'worked_days', (select count(*) from r where worked),
    'macc_days', (select count(*) from r where worked and macc),
    'calls', (select count(*) from r, jsonb_array_elements(coalesce(r.answers->'training'->'calls', '[]')) c
               where coalesce(c->>'name','') not ilike 'accountability%'),
    'accountability_calls', (select count(*) from r, jsonb_array_elements(coalesce(r.answers->'training'->'calls', '[]')) c
               where coalesce(c->>'name','') ilike 'accountability%'),
    'chapters', (select coalesce(sum(nullif(r.answers->'course'->>'chapters','')::int), 0) from r),
    'dials', (select coalesce(sum(dials), 0) from r),
    'dial_days', (select count(*) from r where dials > 0),
    'days_at_target', (select count(*) from r where dials >= tgt),
    'dial_macc_days', (select count(*) from r where dials > 0 and dial_macc),
    'commitment_applicable', a.start_date <= p_monday - 2,
    'commitment_exists', exists (select 1 from public.weekly_commitments w where w.agent_id = a.id and w.week_start = p_monday),
    'commitment_on_time', exists (select 1 from public.weekly_commitments w where w.agent_id = a.id and w.week_start = p_monday
                                    and w.submitted_at <= ((p_monday + time '09:00') at time zone 'America/New_York'))
  ) into j;
  return j;
end $$;
revoke execute on function public.week_metrics(uuid, date) from public, anon;
grant execute on function public.week_metrics(uuid, date) to authenticated;

-- ---------- Scoring (deterministic; provisional thresholds per COO Revision 4) ----------
create or replace function public.evaluate_agent_week(p_agent_id uuid, p_monday date, p_force boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare a public.agents; m jsonb; mets jsonb := '[]'; overall text; c text; prev public.weekly_evaluations;
        missed boolean := false; cstreak int := 0; rstreak int := 0; ctotal int; rtotal int; trig text[] := '{}';
        calls int; need int; w int; mc int; dd int; dm int; dials int; tgtw int; s text;
begin
  if not (public.is_admin() or auth.uid() is null) then raise exception 'not allowed'; end if;
  select * into a from public.agents where id = p_agent_id;
  if a.status <> 'active' or a.start_date > p_monday then return null; end if;   -- no partial first week
  if not p_force and exists (select 1 from public.weekly_evaluations where agent_id = a.id and week_start = p_monday and corrected_at is not null) then
    return (select color from public.weekly_evaluations where agent_id = a.id and week_start = p_monday);
  end if;
  m := public.week_metrics(a.id, p_monday);
  s := m->>'season';

  -- Daily Activity Tracker: 5+ distinct report dates
  c := case when (m->>'reports')::int >= 5 then 'green' else 'red' end;
  mets := mets || jsonb_build_object('key','tracker','label','Daily Activity Tracker','color',c,
          'detail', (m->>'reports') || ' of 5 daily reports');

  -- Weekly Commitment Form
  if (m->>'commitment_applicable')::boolean then
    missed := not (m->>'commitment_on_time')::boolean;
    select * into prev from public.weekly_evaluations where agent_id = a.id and week_start = p_monday - 7;
    cstreak := case when missed then coalesce(prev.commit_streak, 0) + 1 else 0 end;
    ctotal := (select count(*) from public.weekly_evaluations where agent_id = a.id and week_start < p_monday and commit_missed) + missed::int;
    c := case when not missed then 'green' when cstreak >= 2 or ctotal >= 4 then 'red' else 'yellow' end;
    mets := mets || jsonb_build_object('key','commitment','label','Weekly Commitment Form','color',c,
            'detail', case when not missed then 'Submitted on time'
                           when (m->>'commitment_exists')::boolean then 'Submitted after Monday 9 AM ET (counts as missed)'
                           else 'Not submitted' end
                      || case when missed then ' · missed ' || cstreak || ' in a row, ' || ctotal || ' total' else '' end);
  end if;

  -- Training calls (Accountability excluded)
  calls := (m->>'calls')::int; need := case when s = 'prelicensing' then 2 else 3 end;
  c := case when calls >= need then 'green' when s <> 'prelicensing' and calls = 2 then 'yellow' else 'red' end;
  mets := mets || jsonb_build_object('key','calls','label','Training calls','color',c,
          'detail', calls || ' of ' || need || ' required calls (Accountability not counted)');

  -- MACC Room
  w := (m->>'worked_days')::int; mc := (m->>'macc_days')::int; dd := (m->>'dial_days')::int; dm := (m->>'dial_macc_days')::int;
  c := case when w = 0 or mc = 0 then 'red'
            when (m->>'dialing_applicable')::boolean and dd > 0 and dm = 0 then 'red'
            when mc = w and (not (m->>'dialing_applicable')::boolean or dm = dd) then 'green'
            else 'yellow' end;
  mets := mets || jsonb_build_object('key','macc','label','MACC Room','color',c,
          'detail', mc || ' of ' || w || ' working days with 2+ hours'
                    || case when (m->>'dialing_applicable')::boolean then ' · dialed in the MACC Room ' || dm || ' of ' || dd || ' dialing days' else '' end);

  -- Dialing (Training agents with leads and authorization only)
  if (m->>'dialing_applicable')::boolean then
    dials := (m->>'dials')::int; tgtw := (m->>'weekly_target')::int;
    c := case when (m->>'dial_days')::int >= 5 then 'green' when (m->>'dial_days')::int = 4 then 'yellow' else 'red' end;
    mets := mets || jsonb_build_object('key','dial_days','label','Dialing days','color',c, 'detail', dd || ' of 5 dialing days');
    c := case when a.employment = 'full_time' then (case when dials >= 1000 then 'green' when dials >= 500 then 'yellow' else 'red' end)
              else (case when dials >= 500 then 'green' else 'red' end) end;
    if c = 'green' and dd >= 5 and (m->>'days_at_target')::int < 5 then c := 'yellow'; end if;
    mets := mets || jsonb_build_object('key','dials','label','Weekly dial volume','color',c,
            'detail', dials || ' of ' || tgtw || ' dials (' || replace(a.employment, '_', '-') || ') · ' || (m->>'days_at_target') || ' days at ' || (m->>'daily_target') || '+');
  end if;

  overall := case when exists (select 1 from jsonb_array_elements(mets) x where x->>'color' = 'red') then 'red'
                  when exists (select 1 from jsonb_array_elements(mets) x where x->>'color' = 'yellow') then 'yellow' else 'green' end;
  select * into prev from public.weekly_evaluations where agent_id = a.id and week_start = p_monday - 7;
  rstreak := case when overall = 'red' then coalesce(prev.red_streak, 0) + 1 else 0 end;

  insert into public.weekly_evaluations as e (agent_id, week_start, season, employment, color, metrics, raw, commit_missed, commit_streak, red_streak, evaluated_at)
  values (a.id, p_monday, s, a.employment, overall, mets, m, missed, cstreak, rstreak, now())
  on conflict (agent_id, week_start) do update set season = excluded.season, employment = excluded.employment, color = excluded.color,
    metrics = excluded.metrics, raw = excluded.raw, commit_missed = excluded.commit_missed, commit_streak = excluded.commit_streak,
    red_streak = excluded.red_streak, evaluated_at = now(), original_color = null, corrected_at = null, corrected_by = null, correction_note = null;

  -- Standing holds until the next Saturday: only the latest evaluated week sets the agent's color.
  if not exists (select 1 from public.weekly_evaluations where agent_id = a.id and week_start > p_monday) and a.color is distinct from overall then
    perform set_config('app.reason', 'Weekly evaluation, week of ' || to_char(p_monday, 'Mon DD'), true);
    update public.agents set color = overall where id = a.id;
  end if;

  -- Formal intervention triggers. Each fires once, when its count is first reached; triggers from one week are grouped.
  rtotal := (select count(*) from public.weekly_evaluations where agent_id = a.id and color = 'red' and week_start <= p_monday);
  ctotal := (select count(*) from public.weekly_evaluations where agent_id = a.id and commit_missed and week_start <= p_monday);
  if rstreak = 2 then trig := array_append(trig, 'Two consecutive RED weeks'); end if;
  if overall = 'red' and rtotal = 3 then trig := array_append(trig, 'Three RED weeks in the program'); end if;
  if missed and cstreak = 2 then trig := array_append(trig, 'Two consecutive missed Weekly Commitment Forms'); end if;
  if missed and ctotal = 4 then trig := array_append(trig, 'Four missed Weekly Commitment Forms'); end if;
  if array_length(trig, 1) > 0 then
    insert into public.formal_interventions (agent_id, week_start, triggers, note)
    values (a.id, p_monday, trig, 'Formal warning and mentorship conversation required. Live warning issuance is disabled until executive acceptance.')
    on conflict (agent_id, week_start) do update set triggers = excluded.triggers;
  else
    delete from public.formal_interventions where agent_id = a.id and week_start = p_monday and status = 'open';
  end if;
  return overall;
end $$;
revoke execute on function public.evaluate_agent_week(uuid, date, boolean) from public, anon;
grant execute on function public.evaluate_agent_week(uuid, date, boolean) to authenticated;

-- Saturday job: evaluate every active agent for the week that just ended.
create or replace function public.evaluate_week(p_monday date default null) returns int
language plpgsql security definer set search_path = public as $$
declare m date := coalesce(p_monday, public.llg_last_completed_monday()); n int := 0; r record;
begin
  if not (public.is_admin() or auth.uid() is null) then raise exception 'not allowed'; end if;
  for r in select id from public.agents where status = 'active' and start_date <= m order by start_date loop
    if public.evaluate_agent_week(r.id, m) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke execute on function public.evaluate_week(date) from public, anon;
grant execute on function public.evaluate_week(date) to authenticated;

-- Documented administrative correction / legitimate exception.
create or replace function public.admin_correct_evaluation(p_id uuid, p_color text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare e public.weekly_evaluations;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'A note is required for every correction.'; end if;
  select * into e from public.weekly_evaluations where id = p_id;
  update public.weekly_evaluations set original_color = coalesce(original_color, color), color = p_color,
         corrected_at = now(), corrected_by = auth.uid(), correction_note = p_note where id = p_id;
  if not exists (select 1 from public.weekly_evaluations where agent_id = e.agent_id and week_start > e.week_start) then
    perform set_config('app.reason', 'Admin correction (week of ' || to_char(e.week_start, 'Mon DD') || '): ' || p_note, true);
    update public.agents set color = p_color where id = e.agent_id;
  end if;
end $$;
revoke execute on function public.admin_correct_evaluation(uuid, text, text) from public, anon;
grant execute on function public.admin_correct_evaluation(uuid, text, text) to authenticated;

-- ---------- Milestones: simplify (history kept) ----------
do $$
declare warm uuid; leads uuid;
begin
  if exists (select 1 from public.requirements where title = 'Purchase First Set of Leads') then return; end if;
  update public.requirements set is_active = false where title in (
    'Save the Agency Phone Number: 540-340-6938', 'Submit a Professional Headshot', 'Attend an Agency Selection Call',
    'Attend a New Agent Masterclass', 'Pass State Exam', 'Get Fingerprinted', 'Apply for State License', 'Apply to Symmetry',
    'Complete Corporate Fast Start', 'Complete Launch Course', 'Prepare for Your Warm Market Appointments with Sara',
    'Sell to Your Warm Market Clients');
  update public.requirements set title = 'Acquire the Prelicensing Course', description = 'Immediately. Deadline is a provisional default (3 days).' where title = 'Get the Prelicensing Course';
  update public.requirements set prerequisite_id = null, deadline_from = 'enrollment', description = 'Checking this off moves you into Onboarding.' where title = 'Obtain State License';
  update public.requirements set title = 'Purchase Conference Ticket', season = 'enrollment', deadline_from = 'enrollment', due_day = 7, sort = 5,
         description = 'Required for all agents. Deadline is a provisional default (7 days).' where title = 'Buy Conference Ticket';
  update public.requirements set title = 'Observe LIVE Dialing', season = 'onboarding', is_active = true, prerequisite_id = null,
         deadline_from = 'season', due_day = 7, sort = 21, description = 'Watch LIVE dialers in the MACC Room. Deadline is a provisional default (7 days).'
   where title = 'Listen to LIVE DIALERS in the MACC Room';
  update public.requirements set title = 'Complete Dialing Role-Play with Sara', sort = 22,
         description = 'Email sara@larsenlifegroup.com. Deadline is a provisional default (7 days).' where title = 'Schedule a Dialing Role-Play Session with Sara';
  update public.requirements set title = 'Protect Two Warm Market Clients', description = 'Required before you purchase leads.' where title = 'Get Two Warm Market Clients' returning id into warm;
  update public.requirements set title = 'Purchase First Set of Leads', prerequisite_id = warm, auto_key = 'leads',
         description = 'Dialing standards begin once you have leads and are authorized to do business.' where title = 'Buy Leads' returning id into leads;
  update public.requirements set title = 'Dial with a Coach', prerequisite_id = leads, description = 'After you receive your leads.' where title = 'Set Up LIVE DIAL Time';

  -- Recurring calls stay as the schedule for forms; dashboard recurring tasks are replaced by weekly standards.
  update public.recurring_tasks set mandatory = false, seasons = null where is_call;
  update public.recurring_tasks set is_active = false where title in ('Daily Activity Tracker submission', 'Commit to Your Week',
    'Watch LIVE DIALERS in the MACC Room', 'Attend 3 Training Calls');
end $$;

-- Purchasing leads makes dialing standards applicable (admins can also set it on the agent record).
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
  elsif k = 'leads' then
    update public.agents set dialing_ready = true where id = new.agent_id;
  end if;
  return new;
end $$;

-- ---------- Demo reset: scenarios ----------
drop function if exists public.admin_reset_demo(uuid, boolean);
create or replace function public.admin_reset_demo(p_agent_id uuid, p_scenario text) returns void
language plpgsql security definer set search_path = public as $$
declare m date := public.llg_last_completed_monday(); lic boolean := p_scenario <> 'unlicensed';
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.agents where id = p_agent_id and email like '%@example.com') then
    raise exception 'Reset is only available for demo agents (@example.com).';
  end if;
  delete from public.daily_reports where agent_id = p_agent_id;
  delete from public.task_completions where agent_id = p_agent_id;
  delete from public.weekly_commitments where agent_id = p_agent_id;
  delete from public.agent_registrations where agent_id = p_agent_id;
  delete from public.weekly_evaluations where agent_id = p_agent_id;
  delete from public.formal_interventions where agent_id = p_agent_id;
  delete from public.standing_events where agent_id = p_agent_id;
  update public.agent_requirements set status = 'pending', submitted_at = null, verified_at = null, verified_by = null,
         agent_note = null, admin_note = null where agent_id = p_agent_id;
  perform set_config('app.reason', 'Demo reset', true);
  update public.agents set start_date = case when p_scenario in ('unlicensed','licensed') then public.llg_today() else m - 7 end,
         program_days = 100, status = 'active', color = 'green', warning = false, season_needs_review = false,
         season = case p_scenario when 'unlicensed' then 'prelicensing' when 'licensed' then 'onboarding' when 'prelicensing_green' then 'prelicensing' else 'training' end,
         employment = case when p_scenario = 'training_ft_yellow' then 'full_time' else 'part_time' end,
         dialing_ready = p_scenario like 'training%'
   where id = p_agent_id;
  update public.agents set season_started_on = start_date where id = p_agent_id;
  delete from public.standing_events where agent_id = p_agent_id and kind = 'season';
  insert into public.standing_events (agent_id, kind, to_value, reason, created_at)
    select id, 'season', season, 'Demo reset', (start_date::timestamp at time zone 'America/New_York') from public.agents where id = p_agent_id;
  if p_scenario not in ('unlicensed','licensed') then
    perform public.demo_seed_week(p_agent_id, p_scenario, m);
    perform public.evaluate_agent_week(p_agent_id, m, true);
  end if;
end $$;
revoke execute on function public.admin_reset_demo(uuid, text) from public, anon;
grant execute on function public.admin_reset_demo(uuid, text) to authenticated;

-- Sample week for demo/test agents (fictional data).
create or replace function public.demo_seed_week(p_agent_id uuid, p_scenario text, p_monday date) returns void
language plpgsql security definer set search_path = public as $$
declare d date; i int := 0; dials int; ans jsonb; calls jsonb;
begin
  if not exists (select 1 from public.agents where id = p_agent_id and email like '%@example.com') then raise exception 'demo agents only'; end if;
  if p_scenario <> 'training_red' then
    insert into public.weekly_commitments (agent_id, week_start, call_ids, answers, submitted_at)
    values (p_agent_id, p_monday, array(select id from public.recurring_tasks where is_call and title in ('Baseshop Collective','National Call','Master Collective')),
            jsonb_build_object('work_days', '["Mon","Tue","Wed","Thu","Fri"]'::jsonb, 'macc_plan', '9 AM to noon daily', 'sample', true),
            ((p_monday - 2 + time '10:00') at time zone 'America/New_York'));
  end if;
  for d in select generate_series(p_monday, p_monday + 4, interval '1 day')::date loop
    i := i + 1;
    if p_scenario = 'training_red' and i > 3 then continue; end if;   -- only 3 reports
    dials := case p_scenario when 'training_pt_green' then 110 when 'training_ft_yellow' then 160 when 'training_red' then 60 else 0 end;
    calls := case when i in (2, 3, 5) and p_scenario <> 'training_red' then
               jsonb_build_array(jsonb_build_object('name', case i when 2 then 'Baseshop Collective' when 3 then 'National Call' else 'Master Collective' end,
                                                    'speaker', 'Sample speaker', 'learned', 'Sample lesson'))
             when i = 1 then jsonb_build_array(jsonb_build_object('name','Accountability','speaker','Sara','learned','Sample'))
             else '[]'::jsonb end;
    ans := jsonb_build_object('work', jsonb_build_object('worked', true),
      'training', jsonb_build_object('attended', jsonb_array_length(calls) > 0, 'calls', calls),
      'environment', jsonb_build_object('macc_2hrs', not (p_scenario = 'training_red') or i = 1),
      'dialing', jsonb_build_object('dialed', dials > 0, 'dials', dials::text, 'in_macc', dials > 0 and p_scenario <> 'training_red', 'learned', 'Sample'),
      'course', jsonb_build_object('chapters', case when p_scenario = 'prelicensing_green' then '2' else '' end),
      'appointments', jsonb_build_object('ran', false), 'skills', jsonb_build_object('practiced', '[]'::jsonb),
      'reading', jsonb_build_object('reading', false), 'mentorship', jsonb_build_object('texted', true), 'sample', true);
    insert into public.daily_reports (agent_id, report_date, answers, dials, contacts, appointments_set)
    values (p_agent_id, d, ans, dials, dials / 10, case when dials > 0 then 1 else 0 end);
  end loop;
end $$;
revoke execute on function public.demo_seed_week(uuid, text, date) from public, anon, authenticated;

-- ---------- Saturday 6 AM ET (11:00 UTC; 7 AM during daylight time) ----------
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'llg-weekly-evaluation';
select cron.schedule('llg-weekly-evaluation', '0 11 * * 6', $$select public.evaluate_week()$$);
