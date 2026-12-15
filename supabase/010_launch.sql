-- GH-001 Production Acceptance & Launch (2026-12-15)

-- 1. Remove the Demo Agent and the four fictional test agents with all their activity (child rows cascade).
delete from public.agents where email in ('demo.agent@example.com','test.prelicensing@example.com','test.parttime@example.com','test.fulltime@example.com','test.red@example.com');
delete from auth.users where email = 'demo.agent@example.com';

-- 2. Activate formal warnings. The weekly engine issues the warning when an intervention trigger fires.
--    Release stays a manual admin decision (Release button); nothing releases an agent automatically.
update public.settings set value = 'true'::jsonb where key = 'warnings_enabled';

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
    values (a.id, p_monday, trig, 'Formal warning issued. Mentorship conversation required. Release decisions remain with leadership.')
    on conflict (agent_id, week_start) do update set triggers = excluded.triggers;
    if coalesce((select value from public.settings where key = 'warnings_enabled'), 'false'::jsonb) = 'true'::jsonb then
      if not a.warning then
        perform set_config('app.reason', 'Formal intervention, week of ' || to_char(p_monday, 'Mon DD') || ': ' || array_to_string(trig, '; '), true);
        update public.agents set warning = true, warning_reason = array_to_string(trig, '; ') where id = a.id;
      end if;
      update public.formal_interventions set warning_issued = true where agent_id = a.id and week_start = p_monday;
    end if;
  else
    delete from public.formal_interventions where agent_id = a.id and week_start = p_monday and status = 'open';
  end if;
  return overall;
end $$;
