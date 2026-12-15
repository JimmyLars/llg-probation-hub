import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAgentData, setTaskDone } from './data.js'
import { Reasons, isAccountability } from './Commitment.jsx'
import { GetStartedCard } from './GetStarted.jsx'
import { Card, StatusBadge, WarningBadge, Progress, ErrorText, StandingBanner, PageHeader, SeasonTrack } from '../ui.jsx'
import { supabase, fmtDate, dueDate, dayNumber, cap, today, addDays, currentMonday, shortDay, dialStandard } from '../lib.js'

const COLOR_COPY = {
  green: 'You met every standard. Keep it up.',
  yellow: 'You fell short of at least one standard. See the reasons below.',
  red: 'You missed at least one minimum standard. See the reasons below and talk with your mentor.',
}
const nextSaturday = (m) => addDays(m, 5)

export default function AgentHome() {
  const d = useAgentData()
  const [x, setX] = useState(null)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const week = currentMonday()
  const t = today()

  useEffect(() => {
    if (!d.agent) return
    const id = d.agent.id
    Promise.all([
      supabase.from('agents').select('employment, dialing_ready').eq('id', id).maybeSingle(),
      supabase.from('weekly_evaluations').select('*').eq('agent_id', id).order('week_start', { ascending: false }).limit(1).maybeSingle(),
      supabase.rpc('week_metrics', { p_agent_id: id, p_monday: week }),
      supabase.from('weekly_commitments').select('*').eq('agent_id', id).eq('week_start', week).maybeSingle(),
      supabase.from('recurring_tasks').select('id, title, weekdays, time_label').eq('is_call', true),
      supabase.from('daily_reports').select('id').eq('agent_id', id).eq('report_date', t).maybeSingle(),
    ]).then(([a, ev, wm, c, calls, rep]) => setX({ ...a.data, evaluation: ev.data, metrics: wm.data, commitment: c.data, calls: calls.data ?? [], reportedToday: !!rep.data }))
  }, [d.agent, week, t])

  if (d.loading || (d.agent && !x)) return <p className="muted">Loading…</p>
  if (d.error) return <ErrorText error={d.error} />
  const { agent, tasks } = d
  const day = dayNumber(agent)
  const milestones = tasks.filter((k) => k.kind === 'requirement' && k.mandatory && (!k.done || (k.status === 'submitted' && k.auto_key !== 'registration')))
    .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))
  const ev = x.evaluation

  async function toggle(task) {
    let note
    if (!task.done && task.auto_key === 'contract') {
      note = window.prompt('Which insurance company is this contract with?')
      if (!note) return
    }
    setBusy(task.task_key); setErr(null)
    const { error } = await setTaskDone(task, agent.id, !task.done, note)
    if (error) setErr(error)
    await d.reload(); setBusy(null)
  }

  return (
    <>
      <PageHeader eyebrow="My Dashboard" title={`Welcome, ${agent.full_name.split(' ')[0]}`} />
      {agent.status !== 'active' ? (
        <Card className="hero"><StatusBadge status={agent.status} /><p>Your 100 Days to Success program is {agent.status === 'graduated' ? 'complete. Congratulations!' : 'closed.'}</p></Card>
      ) : (
        <>
          <SeasonTrack season={agent.season} />
          <StandingBanner color={agent.color} aside={<div className="daybox"><div className="v">Day {day}</div><div className="l">of {agent.program_days}</div></div>}>
            {ev ? (
              <>
                <p className="sb-copy">Week of {fmtDate(ev.week_start)}: {COLOR_COPY[ev.color]}{ev.corrected_at ? ' (adjusted by an administrator)' : ''}</p>
                <Reasons evaluation={ev} />
              </>
            ) : (
              <p className="sb-copy">Your first weekly evaluation is Saturday, {fmtDate(nextSaturday(agent.start_date > week ? addDays(week, 7) : week))}. Your standing holds until then.</p>
            )}
            {agent.warning && <p className="sb-warn"><WarningBadge on /> {agent.warning_reason}</p>}
            <Progress value={day} max={agent.program_days} label={`Started ${fmtDate(agent.start_date)} · ends ${fmtDate(dueDate(agent, agent.program_days))}`} />
          </StandingBanner>

          <div className="quick-actions">
            <Link className={'quick' + (x.reportedToday ? ' done' : ' due')} to={`/activity?date=${t}`}>
              <span className="qa-title">Daily Activity Tracker</span>
              <span className="qa-sub">{x.reportedToday ? 'Today’s report is in ✓ (view or edit)' : 'Report today’s activity'}</span>
            </Link>
            <Link className={'quick' + (x.commitment ? ' done' : ' due')} to={`/commit?week=${week}`}>
              <span className="qa-title">Weekly Commitment Form</span>
              <span className="qa-sub">{x.commitment ? `Week of ${fmtDate(week)} submitted ✓` : `Due Monday ${fmtDate(week)}, 9:00 AM ET`}</span>
            </Link>
          </div>
          <ErrorText error={err} />
          <GetStartedCard />

          <WeekProgress m={x.metrics} employment={x.employment} season={agent.season} week={week} />
          <TodayPlan c={x.commitment} calls={x.calls} dialing={x.metrics?.dialing_applicable} week={week} />
        </>
      )}

      <Card title="Foundational milestones" className="tasks">
        {!milestones.length ? <p className="muted empty">No open milestones right now. New milestones appear as you complete the steps before them.</p> : (
          <ul className="task-list">
            {milestones.map((k) => {
              const overdue = k.due_date && k.due_date < t
              const reg = k.auto_key === 'registration'
              return (
                <li key={k.task_key}>
                  {reg ? <span className="check auto" aria-hidden /> : (
                    <input type="checkbox" className="check" checked={k.done} disabled={busy === k.task_key || (k.done && k.status !== 'submitted')}
                      onChange={() => toggle(k)} aria-label={`Mark ${k.title} complete`} />)}
                  <div className="task-body">
                    <div className="task-title">{k.title}{k.status === 'submitted' && <span className="tag">Sent for review</span>}</div>
                    <div className="task-meta">
                      {k.due_date ? <span className={overdue ? 'overdue-text' : ''}>{overdue ? `Past due since ${fmtDate(k.due_date)}` : `Due ${fmtDate(k.due_date)}`}</span> : <span>No deadline</span>}
                      {k.description && <span>{k.description}</span>}
                    </div>
                  </div>
                  <div className="task-actions">
                    {reg ? <Link className="button sm primary" to="/register">Start questionnaire</Link>
                      : k.link_url ? <a className="button sm" href={k.link_url} target="_blank" rel="noreferrer">Open</a> : null}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </>
  )
}

// This week's progress toward the standards. Neutral on purpose: colors are only assigned at Saturday's evaluation.
function WeekProgress({ m, employment, season, week }) {
  if (!m) return null
  const calls = season === 'prelicensing' ? 2 : 3
  const rows = [
    ['Daily Activity Tracker', `${m.reports} of 5 days reported`, m.reports, 5],
    ['Training calls', `${m.calls} of ${calls}+ attended`, m.calls, calls],
    ['MACC Room (2+ hours)', `${m.macc_days} of ${m.worked_days} working days`, m.macc_days, Math.max(m.worked_days, 1)],
  ]
  if (season === 'prelicensing') rows.push(['Course chapters', `${m.chapters} completed`, null, null])
  if (m.dialing_applicable) {
    const std = dialStandard(employment)
    rows.push(['Dials', `${m.dials} of ${std.weekly}+`, m.dials, std.weekly])
    rows.push(['Dialing days at target', `${m.days_at_target} of 5 days at ${std.daily}+`, m.days_at_target, 5])
  }
  return (
    <Card title="This week so far" actions={<span className="small muted">{shortDay(m.window_start)} to {shortDay(m.window_end)}</span>}>
      <div className="week-progress">
        {rows.map(([label, text, v, max]) => (
          <div key={label} className="wp-row">
            <div className="wp-label">{label}</div>
            <div className="wp-text">{text}</div>
            {max ? <Progress value={v} max={max} label="" /> : <div />}
          </div>
        ))}
      </div>
      <p className="small muted">Weekly Commitment Form: {m.commitment_exists ? (m.commitment_on_time ? 'submitted on time' : 'submitted late') : 'not submitted'}. Standing is evaluated Saturday, {fmtDate(nextSaturday(week))}, from reports through Friday.</p>
    </Card>
  )
}

function TodayPlan({ c, calls, dialing, week }) {
  const t = today()
  if (!c) return (
    <Card title="Today's plan"><p className="muted empty">Submit your <Link to={`/commit?week=${week}`}>Weekly Commitment Form</Link> to see your plan for each day here.</p></Card>
  )
  const a = c.answers ?? {}
  const wd = new Date(t + 'T12:00:00').getDay()
  const todays = (c.call_ids ?? []).map((id) => calls.find((k) => k.id === id)).filter((k) => k && !isAccountability(k) && k.weekdays?.includes(wd))
  const working = (a.work_days ?? []).includes(t)
  const items = []
  if (!working) items.push('Not a planned working day.')
  todays.forEach((k) => items.push(`${k.time_label ?? ''} ${k.title}`))
  if ((a.accountability_days ?? []).includes(t)) items.push('Accountability Call (optional)')
  if (working && a.macc_plan) items.push(`MACC Room: ${a.macc_plan}`)
  if (dialing && (a.dial_days ?? []).includes(t)) items.push(`Dialing${a.dial_time ? `: ${a.dial_time}` : ''}`)
  return (
    <Card title="Today's plan" actions={<Link className="button sm" to={`/commit?week=${week}`}>Edit plan</Link>}>
      <ul className="plan-list">{items.map((s) => <li key={s}>{s}</li>)}</ul>
    </Card>
  )
}

export function describe(e) {
  switch (e.kind) {
    case 'enrolled': return 'Enrolled in 100 Days to Success'
    case 'season': return `Season: ${e.from_value ? cap(e.from_value) + ' to ' : ''}${cap(e.to_value)}${e.reason ? ` (${e.reason})` : ''}`
    case 'color': return `Standing changed from ${cap(e.from_value)} to ${cap(e.to_value)}${e.reason ? ` (${e.reason})` : ''}`
    case 'warning_issued': return `Formal warning issued${e.reason ? `: ${e.reason}` : ''}`
    case 'warning_cleared': return `Formal warning cleared${e.reason ? ` (${e.reason})` : ''}`
    case 'status': return `Status changed to ${cap(e.to_value)}${e.reason ? ` (${e.reason})` : ''}`
    default: return e.kind
  }
}
