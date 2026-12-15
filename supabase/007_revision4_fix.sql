-- Revision 4 fix: access checks (security definer made current_user always the owner) + server-set commitment submission time.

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


create or replace function public.weekly_commitment_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Agents cannot set their own submission time; admins and internal jobs (demo seeding) can.
  if public.is_admin() or auth.uid() is null then
    new.submitted_at := coalesce(new.submitted_at, case when tg_op = 'UPDATE' then old.submitted_at end, now()); return new;
  end if;
  if tg_op = 'INSERT' then new.submitted_at := now();
  else new.submitted_at := old.submitted_at; new.week_start := old.week_start; new.agent_id := old.agent_id; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists weekly_commitment_stamp on public.weekly_commitments;
create trigger weekly_commitment_stamp before insert or update on public.weekly_commitments
  for each row execute function public.weekly_commitment_stamp();
