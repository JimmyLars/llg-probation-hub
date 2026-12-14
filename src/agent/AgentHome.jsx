import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAgentData, splitTasks, setTaskDone } from './data.js'
import { Card, StatusBadge, WarningBadge, Progress, Stat, ErrorText, StandingBanner, PageHeader, SeasonTrack } from '../ui.jsx'
import { fmtDate, dueDate, dayNumber, cap, today, daysBetween, mondayOf } from '../lib.js'

const COLOR_COPY = {
  green: 'You are on track. Keep it up.',
  yellow: 'A few tasks need your attention. Start with your past due list below.',
  red: 'Several tasks are past due. Clear the list below and reach out to your mentor today.',
}

export default function AgentHome() {
  const d = useAgentData()
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  if (d.loading) return <p className="muted">Loading…</p>
  if (d.error) return <ErrorText error={d.error} />
  const { agent, tasks } = d
  const day = dayNumber(agent)
  const { pastDue, dueToday, upcoming, doneToday } = splitTasks(tasks)
  const todayMandatoryOpen = dueToday.filter((t) => t.mandatory).length
  const oldest = pastDue[0]
  const daysOverdue = oldest ? daysBetween(oldest.due_date, today()) : 0

  async function toggle(task) {
    let note
    const on = task.kind === 'weekly' ? task.status !== 'logged_today' : !task.done
    if (on && task.auto_key === 'contract') {
      note = window.prompt('Which insurance company is this contract with?')
      if (!note) return
    }
    setBusy(task.task_key); setErr(null)
    const { error } = await setTaskDone(task, agent.id, on, note)
    if (error) setErr(error)
    await d.reload(); setBusy(null)
  }

  return (
    <>
      <PageHeader eyebrow="My Dashboard" title={`Welcome, ${agent.full_name.split(' ')[0]}`} />
      {agent.status === 'active' && <SeasonTrack season={agent.season} day={day} days={agent.program_days} />}
      {agent.status !== 'active' ? (
        <Card className="hero"><StatusBadge status={agent.status} /><p>Your 100 Days to Success program is {agent.status === 'graduated' ? 'complete. Congratulations!' : 'closed.'}</p></Card>
      ) : (
        <StandingBanner color={agent.color} aside={<div className="daybox"><div className="v">Day {day}</div><div className="l">of {agent.program_days}</div></div>}>
          <p className="sb-copy">{COLOR_COPY[agent.color]}</p>
          {agent.warning && <p className="sb-warn"><WarningBadge on /> {agent.warning_reason}</p>}
          <Progress value={day} max={agent.program_days} label={`Started ${fmtDate(agent.start_date)} · ends ${fmtDate(dueDate(agent, agent.program_days))}`} />
        </StandingBanner>
      )}

      <div className="stats four">
        <Stat label="Total due tasks" value={pastDue.length + todayMandatoryOpen} />
        <Stat label="Overdue tasks" value={pastDue.length} tone={pastDue.length ? 'red' : 'green'} />
        <Stat label="Due now tasks" value={todayMandatoryOpen} tone={todayMandatoryOpen ? 'yellow' : null} />
        <Stat label="Days overdue" value={daysOverdue} tone={daysOverdue ? 'red' : null} />
      </div>
      <ErrorText error={err} />

      <TaskList title="Past Due" tasks={pastDue} busy={busy} onToggle={toggle} mode="past"
        empty="Nothing past due. Nice work." className={pastDue.length ? 'tasks-pastdue' : ''} />
      <TaskList title="Due Today" tasks={dueToday} busy={busy} onToggle={toggle} mode="today"
        empty="Nothing left for today." />
      <TaskList title="Upcoming" tasks={upcoming} busy={busy} onToggle={toggle} mode="upcoming"
        empty="No upcoming tasks right now. New tasks appear here as you complete the steps before them." />
      {doneToday.length > 0 && (
        <details className="completed">
          <summary>Completed ({doneToday.length})</summary>
          <TaskList tasks={doneToday} busy={busy} onToggle={toggle} mode="done" />
        </details>
      )}
    </>
  )
}

function countdown(due) {
  if (!due) return 'No deadline'
  const n = daysBetween(today(), due)
  if (n < 0) return `${-n} day${n === -1 ? '' : 's'} overdue`
  if (n === 0) return 'Due today'
  if (n === 1) return '1 day left'
  return `${n} days left`
}

function TaskList({ title, tasks, busy, onToggle, mode, empty, className = '' }) {
  const list = !tasks.length ? <p className="muted empty">{empty}</p> : (
    <ul className="task-list">
      {tasks.map((t) => {
        const auto = t.auto_key === 'daily_report'
        const n = t.due_date ? daysBetween(today(), t.due_date) : null
        return (
          <li key={t.task_key} className={(t.done ? 'done ' : '') + (t.mandatory ? '' : 'bonus')}>
            {auto || t.kind === 'weekly' || t.auto_key === 'registration' ? (
              <span className={'check auto' + (t.done ? ' on' : '')} aria-hidden>{t.done ? '✓' : ''}</span>
            ) : (
              <input type="checkbox" className="check" checked={t.done} disabled={busy === t.task_key || (t.done && t.status && t.status !== 'submitted')}
                onChange={() => onToggle(t)} aria-label={`Mark ${t.title} complete`} />
            )}
            <div className="task-body">
              <div className="task-title">
                {t.title}
                {!t.mandatory && <span className="tag bonus-tag">{t.note ? 'Optional' : t.kind === 'recurring' ? 'Bonus' : 'Optional'}</span>}
                {t.kind === 'requirement' && t.status === 'submitted' && <span className="tag">Sent for review</span>}
              </div>
              <div className="task-meta">
                {mode === 'past' && <span>Due {fmtDate(t.due_date)}{t.time_label ? ` · ${t.time_label}` : ''}</span>}
                {mode !== 'past' && t.time_label && <span>{t.time_label}</span>}
                {mode === 'upcoming' && t.due_date && <span>Due {fmtDate(t.due_date)}</span>}
                {t.note && <span>{t.note}</span>}
                {t.description && <span>{t.description}</span>}
              </div>
            </div>
            {mode === 'upcoming' && <div className={'countdown' + (n != null && n <= 3 ? ' soon' : '') + (n == null ? ' none' : '')}>{countdown(t.due_date)}</div>}
            <div className="task-actions">
              {auto ? <Link className="button sm primary" to={`/activity?date=${t.due_date}`}>{t.done ? 'View report' : 'Fill out report'}</Link>
                : t.auto_key === 'weekly_commitment' ? <Link className="button sm primary" to={`/commit?week=${mondayOf(t.due_date)}`}>{t.done ? 'View commitment' : 'Commit now'}</Link>
                : t.auto_key === 'registration' ? <Link className="button sm primary" to="/register">{t.done ? 'View answers' : 'Start questionnaire'}</Link>
                : t.kind === 'weekly' && !t.auto_key ? <button className={'sm' + (t.status === 'logged_today' ? '' : ' primary')} disabled={busy === t.task_key} onClick={() => onToggle(t)}>{t.status === 'logged_today' ? 'Logged today ✓ (undo)' : 'Log one today'}</button>
                : t.link_url ? <a className="button sm" href={t.link_url} target="_blank" rel="noreferrer">Open</a> : null}
            </div>
          </li>
        )
      })}
    </ul>
  )
  return title ? <Card title={title} className={'tasks ' + className}>{list}</Card> : list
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
