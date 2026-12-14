import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, fmtDate, cap } from '../lib.js'
import { Card, ColorBadge, StatusBadge, WarningBadge, Stat, Progress, Empty, ErrorText, PageHeader } from '../ui.jsx'

export default function AdminDashboard() {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState(null)
  const [status, setStatus] = useState('active')
  const [color, setColor] = useState('')
  const [warnOnly, setWarnOnly] = useState(false)
  const [q, setQ] = useState('')

  useEffect(() => {
    supabase.from('agent_overview').select('*').order('start_date', { ascending: false })
      .then(({ data, error }) => { setErr(error); setRows(data ?? []) })
  }, [])

  const list = useMemo(() => (rows ?? []).filter((a) =>
    (!status || a.status === status) && (!color || a.color === color) && (!warnOnly || a.warning) &&
    (!q || (a.full_name + ' ' + a.email + ' ' + (a.upline ?? '')).toLowerCase().includes(q.toLowerCase()))), [rows, status, color, warnOnly, q])

  if (!rows) return <p className="muted">Loading…</p>
  const active = rows.filter((a) => a.status === 'active')
  const mismatch = active.filter((a) => a.suggested_color && a.suggested_color !== a.color)

  return (
    <>
      <PageHeader eyebrow="Admin Portal" title="Agents" actions={<Link className="button primary" to="/agents/new">Enroll agent</Link>} />
      <ErrorText error={err} />
      <div className="stats">
        <Stat label="Active" value={active.length} />
        <Stat label="Green" value={active.filter((a) => a.color === 'green').length} tone="green" />
        <Stat label="Yellow" value={active.filter((a) => a.color === 'yellow').length} tone="yellow" />
        <Stat label="Red" value={active.filter((a) => a.color === 'red').length} tone="red" />
        <Stat label="Formal warnings" value={active.filter((a) => a.warning).length} tone="warn" />
        <Stat label="Graduated" value={rows.filter((a) => a.status === 'graduated').length} />
      </div>
      {mismatch.length > 0 && (
        <p className="notice">{mismatch.length} active agent{mismatch.length > 1 ? 's have' : ' has'} a suggested color that differs from their current standing. Review the "Suggested" column.</p>
      )}
      <Card>
        <div className="filters">
          <input placeholder="Search name, email, upline" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="graduated">Graduated</option><option value="released">Released</option></select>
          <select value={color} onChange={(e) => setColor(e.target.value)}><option value="">All colors</option><option value="green">Green</option><option value="yellow">Yellow</option><option value="red">Red</option></select>
          <label className="check"><input type="checkbox" checked={warnOnly} onChange={(e) => setWarnOnly(e.target.checked)} /> Warnings only</label>
        </div>
        {!list.length ? <Empty>No agents match.</Empty> : (
          <table className="clickable">
            <thead><tr><th>Agent</th><th>Season</th><th>Day</th><th>Standing</th><th>Suggested</th><th>Requirements</th><th>Overdue tasks</th><th>Days overdue</th><th>Last report</th><th>Login</th></tr></thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id} className={`stripe s-${a.status === 'active' ? a.color : a.status}`}>
                  <td><Link to={`/agents/${a.id}`}><strong>{a.full_name}</strong></Link><div className="muted small">{a.email}{a.upline ? ' · ' + a.upline : ''}</div></td>
                  <td>{a.status === 'active' ? <><span className="season-pill">{cap(a.season)}</span>{a.season_needs_review && <div className="small late">Confirm season</div>}{!a.registered && <div className="small muted">Not registered</div>}</> : '—'}</td>
                  <td>{a.status === 'active' ? `${a.day_number}/${a.program_days}` : fmtDate(a.closed_at)}<div className="small muted">from {fmtDate(a.start_date)}</div></td>
                  <td>{a.status === 'active' ? <><ColorBadge color={a.color} /> <WarningBadge on={a.warning} /></> : <StatusBadge status={a.status} />}</td>
                  <td>{a.suggested_color && <span className={a.suggested_color !== a.color ? 'flag' : ''}><ColorBadge color={a.suggested_color} small /></span>}</td>
                  <td style={{ minWidth: 140 }}><Progress value={a.req_verified} max={a.req_total} /></td>
                  <td className={a.tasks_overdue ? 'late' : 'muted'}>{a.tasks_overdue ?? 0}</td>
                  <td className={a.days_overdue ? 'late' : 'muted'}>{a.days_overdue ?? 0}</td>
                  <td>{a.last_report_date ? fmtDate(a.last_report_date) : <span className="muted small">none</span>}</td>
                  <td>{a.user_id ? '✓' : <span className="muted small">none</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <p className="muted small">Suggested color (placeholder rules): Red if the oldest overdue mandatory task is more than 7 days old; Yellow if any mandatory task is overdue; otherwise Green. Bonus tasks and production numbers never count. It is advice only. Standing changes only when an admin sets it.</p>
    </>
  )
}
