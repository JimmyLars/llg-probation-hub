import { Link } from 'react-router-dom'
import { useAgentData, weekTotals } from './data.js'
import { Card, ColorBadge, StatusBadge, WarningBadge, Progress, Stat, ErrorText, Empty } from '../ui.jsx'
import { fmtDate, dueDate, dayNumber, cap, fmtDateTime } from '../lib.js'

const COLOR_COPY = {
  green: 'You are on track. Keep the pace.',
  yellow: 'You are falling behind on part of the program. Check your requirements and activity below.',
  red: 'You are significantly behind. Please book time with your upline this week.',
}

export default function AgentHome() {
  const d = useAgentData()
  if (d.loading) return <p className="muted">Loading…</p>
  if (d.error) return <ErrorText error={d.error} />
  const { agent, requirements, types, logs, events } = d
  const day = dayNumber(agent)
  const done = requirements.filter((r) => r.status === 'verified' || r.status === 'waived').length
  const upcoming = requirements.filter((r) => r.status === 'pending').slice(0, 5)
  const week = weekTotals(types, logs)

  return (
    <>
      <h1>Welcome, {agent.full_name.split(' ')[0]}</h1>
      {agent.status !== 'active' ? (
        <Card className="hero"><StatusBadge status={agent.status} /><p>Your probationary period is {agent.status === 'graduated' ? 'complete. Congratulations!' : 'closed.'}</p></Card>
      ) : (
        <div className={`card hero standing-${agent.color}`}>
          <div className="hero-row">
            <div>
              <div className="muted small">Current standing</div>
              <div className="row"><ColorBadge color={agent.color} /><WarningBadge on={agent.warning} /></div>
              <p>{COLOR_COPY[agent.color]}</p>
              {agent.warning && <p className="warn-text">A formal warning is on file{agent.warning_reason ? `: ${agent.warning_reason}` : ''}.</p>}
            </div>
            <div className="daybox"><div className="v">Day {day}</div><div className="l">of {agent.program_days}</div></div>
          </div>
          <Progress value={day} max={agent.program_days} label={`Started ${fmtDate(agent.start_date)} · ends ${fmtDate(dueDate(agent, agent.program_days))}`} />
        </div>
      )}

      <div className="stats">
        <Stat label="Requirements complete" value={`${done}/${requirements.length}`} />
        <Stat label="Awaiting review" value={agent.req_submitted} />
        <Stat label="Overdue" value={agent.req_overdue} tone={agent.req_overdue ? 'red' : null} />
        <Stat label="Activity pace (7 days)" value={agent.activity_pace_pct + '%'} tone={agent.activity_pace_pct >= 80 ? 'green' : agent.activity_pace_pct >= 50 ? 'yellow' : 'red'} />
      </div>

      <div className="grid2">
        <Card title="Next up" actions={<Link to="/requirements">All requirements</Link>}>
          {!upcoming.length ? <Empty>Nothing pending. Nice work.</Empty> : (
            <ul className="list">
              {upcoming.map((r) => {
                const due = dueDate(agent, r.requirements.due_day)
                const late = r.requirements.due_day < day
                return <li key={r.id}><span>{r.requirements.title}</span><span className={late ? 'late' : 'muted'}>{late ? 'Overdue · ' : 'Due '}{fmtDate(due)}</span></li>
              })}
            </ul>
          )}
        </Card>
        <Card title="This week's activity" actions={<Link to="/activity">Log activity</Link>}>
          {week.map((t) => <div key={t.key} className="kv"><span>{t.label}</span><Progress value={t.done} max={Number(t.weekly_target)} /></div>)}
        </Card>
      </div>

      <Card title="Standing history">
        {!events.length ? <Empty>No changes yet.</Empty> : (
          <ul className="list">
            {events.map((e) => <li key={e.id}><span>{describe(e)}</span><span className="muted">{fmtDateTime(e.created_at)}</span></li>)}
          </ul>
        )}
      </Card>
    </>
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
