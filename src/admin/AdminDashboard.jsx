import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, fmtDate, cap, lastCompletedMonday } from '../lib.js'
import { Card, ColorBadge, StatusBadge, WarningBadge, Stat, Empty, ErrorText, PageHeader } from '../ui.jsx'

const METRIC_SHORT = { tracker: 'Tracker', commitment: 'Commit', calls: 'Calls', macc: 'MACC', dial_days: 'Dial days', dials: 'Dials' }

export default function AdminDashboard() {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('active')
  const [color, setColor] = useState('')
  const [flagOnly, setFlagOnly] = useState(false)
  const [q, setQ] = useState('')

  const load = useCallback(async () => {
    const [ov, ag, ev, iv] = await Promise.all([
      supabase.from('agent_overview').select('*').order('start_date', { ascending: false }),
      supabase.from('agents').select('id, employment, dialing_ready'),
      supabase.from('weekly_evaluations').select('agent_id, week_start, color, metrics, commit_streak, commit_missed, corrected_at').order('week_start', { ascending: false }),
      supabase.from('formal_interventions').select('agent_id, status, triggers, week_start').order('week_start', { ascending: false }),
    ])
    const error = ov.error || ag.error || ev.error || iv.error
    setErr(error)
    const emp = Object.fromEntries((ag.data ?? []).map((a) => [a.id, a]))
    const list = await Promise.all((ov.data ?? []).map(async (a) => {
      const evs = (ev.data ?? []).filter((e) => e.agent_id === a.id)
      const ivs = (iv.data ?? []).filter((i) => i.agent_id === a.id)
      let open = null
      if (a.status === 'active') {
        const { data } = await supabase.rpc('agent_task_list', { p_agent_id: a.id })
        open = (data ?? []).filter((k) => k.kind === 'requirement' && k.mandatory && !k.done)
      }
      return { ...a, ...emp[a.id], last: evs[0] ?? null, missed: evs.filter((e) => e.commit_missed).length,
        openInterventions: ivs.filter((i) => i.status === 'open'), interventions: ivs, open }
    }))
    setRows(list)
  }, [])
  useEffect(() => { load() }, [load])

  async function rerun() {
    const week = lastCompletedMonday()
    if (!window.confirm(`Re-run the weekly evaluation for the week of ${fmtDate(week)}? Corrected weeks are kept.`)) return
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.rpc('evaluate_week', { p_monday: week })
    setBusy(false)
    if (error) return setErr(error)
    setMsg(`Evaluated ${data ?? 0} agents for the week of ${fmtDate(week)}.`)
    load()
  }

  const list = useMemo(() => (rows ?? []).filter((a) =>
    (!status || a.status === status) && (!color || a.color === color) && (!flagOnly || a.openInterventions.length) &&
    (!q || (a.full_name + ' ' + a.email + ' ' + (a.upline ?? '')).toLowerCase().includes(q.toLowerCase()))), [rows, status, color, flagOnly, q])

  if (!rows) return <p className="muted">Loading…</p>
  const active = rows.filter((a) => a.status === 'active')

  return (
    <>
      <PageHeader eyebrow="Admin Portal" title="Agents" actions={<>
        <button onClick={rerun} disabled={busy}>{busy ? 'Evaluating…' : 'Re-run last week’s evaluation'}</button>
        <Link className="button primary" to="/agents/new">Enroll agent</Link></>} />
      <ErrorText error={err} />
      {msg && <p className="notice">{msg}</p>}
      <div className="stats">
        <Stat label="Active" value={active.length} />
        <Stat label="Green" value={active.filter((a) => a.color === 'green').length} tone="green" />
        <Stat label="Yellow" value={active.filter((a) => a.color === 'yellow').length} tone="yellow" />
        <Stat label="Red" value={active.filter((a) => a.color === 'red').length} tone="red" />
        <Stat label="Intervention needed" value={active.filter((a) => a.openInterventions.length).length} tone="warn" />
        <Stat label="Graduated" value={rows.filter((a) => a.status === 'graduated').length} />
      </div>
      <Card>
        <div className="filters">
          <input placeholder="Search name, email, upline" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="graduated">Graduated</option><option value="released">Released</option></select>
          <select value={color} onChange={(e) => setColor(e.target.value)}><option value="">All colors</option><option value="green">Green</option><option value="yellow">Yellow</option><option value="red">Red</option></select>
          <label className="check"><input type="checkbox" checked={flagOnly} onChange={(e) => setFlagOnly(e.target.checked)} /> Intervention needed</label>
        </div>
        {!list.length ? <Empty>No agents match.</Empty> : (
          <table className="clickable">
            <thead><tr><th>Agent</th><th>Season</th><th>Standing</th><th>Last week</th><th>Missed commitments</th><th>Open milestones</th><th>Intervention</th></tr></thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id} className={`stripe s-${a.status === 'active' ? a.color : a.status}`}>
                  <td><Link to={`/agents/${a.id}`}><strong>{a.full_name}</strong></Link>
                    <div className="muted small">{a.employment === 'full_time' ? 'Full-time' : 'Part-time'} · Day {a.status === 'active' ? `${a.day_number}/${a.program_days}` : '—'}{a.upline ? ' · ' + a.upline : ''}</div></td>
                  <td>{a.status === 'active' ? <><span className="season-pill">{cap(a.season)}</span>{a.season_needs_review && <div className="small late">Confirm season</div>}{!a.registered && <div className="small muted">Not registered</div>}{a.season === 'training' && !a.dialing_ready && <div className="small muted">Not dialing yet</div>}</> : '—'}</td>
                  <td>{a.status === 'active' ? <><ColorBadge color={a.color} /> <WarningBadge on={a.warning} />{a.last && <div className="small muted">Week of {fmtDate(a.last.week_start)}{a.last.corrected_at ? ' · corrected' : ''}</div>}</> : <StatusBadge status={a.status} />}</td>
                  <td>{a.last ? <div className="metric-dots">{(a.last.metrics ?? []).map((m) => <span key={m.key} title={`${m.label}: ${m.detail}`} className={`mdot c-${m.color}`}>{METRIC_SHORT[m.key] ?? m.key}</span>)}</div> : <span className="muted small">Not yet evaluated</span>}</td>
                  <td className={a.missed ? 'late' : 'muted'}>{a.missed} total{a.last?.commit_streak ? <div className="small">{a.last.commit_streak} in a row</div> : null}</td>
                  <td>{a.open == null ? '—' : a.open.length ? <span title={a.open.map((k) => k.title).join('\n')}>{a.open.length}{a.open.some((k) => k.due_date && k.due_date < new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })) && <span className="small late"> · past due</span>}</span> : <span className="muted">0</span>}</td>
                  <td>{a.openInterventions.length ? <span className="badge warn" title={a.openInterventions.flatMap((i) => i.triggers).join('\n')}>Open</span> : a.interventions.length ? <span className="small muted">Resolved</span> : <span className="muted small">None</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <p className="muted small">Standing is set every Saturday morning from the Monday to Friday reporting week (weekend reports count toward the following week) and holds until the next Saturday unless an admin records a correction. Any Red standard makes the week Red; otherwise any Yellow makes it Yellow. Milestones never change standing on their own. When an intervention trigger fires, a formal warning is issued automatically and flagged here. Release decisions remain with leadership. GHL sync is off until the integration is accepted.</p>
    </>
  )
}
