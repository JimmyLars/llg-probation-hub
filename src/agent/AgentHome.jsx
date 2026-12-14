import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAgentData, splitTasks, setTaskDone } from './data.js'
import { Card, StatusBadge, WarningBadge, Progress, Stat, ErrorText, StandingBanner, PageHeader } from '../ui.jsx'
import { fmtDate, dueDate, dayNumber, cap, today, daysBetween } from '../lib.js'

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
  const { pastDue, todays } = splitTasks(tasks)
  const todayMandatoryOpen = todays.filter((t) => t.mandatory && !t.done).length
  const oldest = pastDue[0]
  const daysOverdue = oldest ? daysBetween(oldest.due_date, today()) : 0

  async function toggle(task) {
    setBusy(task.task_key); setErr(null)
    const { error } = await setTaskDone(task, agent.id, !task.done)
    if (error) setErr(error)
    await d.reload(); setBusy(null)
  }

  return (
    <>
      <PageHeader eyebrow="My Dashboard" title={`Welcome, ${agent.full_name.split(' ')[0]}`} />
      {agent.status !== 'active' ? (
        <Card className="hero"><StatusBadge status={agent.status} /><p>Your probationary period is {agent.status === 'graduated' ? 'complete. Congratulations!' : 'closed.'}</p></Card>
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

      <TaskList title="Past Due Tasks" tasks={pastDue} busy={busy} onToggle={toggle} showDate
        empty="Nothing past due. Nice work." className={pastDue.length ? 'tasks-pastdue' : ''} />
      <TaskList title="Today's Tasks" tasks={todays} busy={busy} onToggle={toggle}
        empty="Nothing scheduled for today." />
    </>
  )
}

function TaskList({ title, tasks, busy, onToggle, showDate, empty, className = '' }) {
  return (
    <Card title={title} className={'tasks ' + className}>
      {!tasks.length ? <p className="muted empty">{empty}</p> : (
        <ul className="task-list">
          {tasks.map((t) => {
            const auto = t.auto_key === 'daily_report'
            return (
              <li key={t.task_key} className={(t.done ? 'done ' : '') + (t.mandatory ? '' : 'bonus')}>
                {auto ? (
                  <span className={'check auto' + (t.done ? ' on' : '')} aria-hidden>{t.done ? '✓' : ''}</span>
                ) : (
                  <input type="checkbox" className="check" checked={t.done} disabled={busy === t.task_key}
                    onChange={() => onToggle(t)} aria-label={`Mark ${t.title} complete`} />
                )}
                <div className="task-body">
                  <div className="task-title">
                    {t.title}
                    {!t.mandatory && <span className="tag bonus-tag">Bonus</span>}
                    {t.kind === 'requirement' && t.status === 'submitted' && <span className="tag">Sent for review</span>}
                  </div>
                  <div className="task-meta">
                    {showDate && <span>Due {fmtDate(t.due_date)}{t.time_label ? ` · ${t.time_label}` : ''}</span>}
                    {!showDate && t.time_label && <span>{t.time_label}</span>}
                    {t.description && <span>{t.description}</span>}
                  </div>
                </div>
                <div className="task-actions">
                  {auto ? <Link className="button sm primary" to={`/activity?date=${t.due_date}`}>{t.done ? 'View report' : 'Fill out report'}</Link>
                    : t.link_url ? <a className="button sm" href={t.link_url} target="_blank" rel="noreferrer">Open</a> : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

export function describe(e) {
  switch (e.kind) {
    case 'enrolled': return 'Enrolled in the 90-day program'
    case 'color': return `Standing changed from ${cap(e.from_value)} to ${cap(e.to_value)}${e.reason ? ` (${e.reason})` : ''}`
    case 'warning_issued': return `Formal warning issued${e.reason ? `: ${e.reason}` : ''}`
    case 'warning_cleared': return `Formal warning cleared${e.reason ? ` (${e.reason})` : ''}`
    case 'status': return `Status changed to ${cap(e.to_value)}${e.reason ? ` (${e.reason})` : ''}`
    default: return e.kind
  }
}
