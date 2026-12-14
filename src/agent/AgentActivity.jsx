import { useState } from 'react'
import { useAgentData, weekTotals } from './data.js'
import { supabase, today, fmtDate } from '../lib.js'
import { Card, ErrorText, Progress, Empty } from '../ui.jsx'

export default function AgentActivity() {
  const d = useAgentData()
  const [date, setDate] = useState(today())
  const [vals, setVals] = useState({})
  const [note, setNote] = useState('')
  const [err, setErr] = useState(null)
  const [saved, setSaved] = useState(false)
  if (d.loading) return <p className="muted">Loading…</p>
  if (d.error) return <ErrorText error={d.error} />
  const label = Object.fromEntries(d.types.map((t) => [t.key, t.label]))

  async function save(e) {
    e.preventDefault(); setErr(null); setSaved(false)
    const rows = Object.entries(vals).filter(([, v]) => Number(v) > 0).map(([k, v]) => ({ agent_id: d.agent.id, activity_type: k, quantity: Number(v), activity_date: date, note: note || null }))
    if (!rows.length) return setErr('Enter at least one number.')
    const { error } = await supabase.from('activity_logs').insert(rows)
    if (error) return setErr(error)
    setVals({}); setNote(''); setSaved(true); d.reload()
  }
  async function remove(id) {
    const { error } = await supabase.from('activity_logs').delete().eq('id', id)
    if (error) setErr(error); else d.reload()
  }
  const recent = Date.now() - 2 * 86400000

  return (
    <>
      <h1>Activity</h1>
      <div className="grid2">
        <Card title="Log activity">
          <form onSubmit={save} className="stack">
            <label>Date<input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
            <div className="grid-inputs">
              {d.types.map((t) => (
                <label key={t.key}>{t.label}<input type="number" min="0" step="any" value={vals[t.key] ?? ''} onChange={(e) => setVals({ ...vals, [t.key]: e.target.value })} /></label>
              ))}
            </div>
            <label>Note<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></label>
            <ErrorText error={err} />
            {saved && <p className="ok">Saved.</p>}
            <button className="primary" disabled={d.agent.status !== 'active'}>Save activity</button>
          </form>
        </Card>
        <Card title="Last 7 days vs. weekly target">
          {weekTotals(d.types, d.logs).map((t) => <div key={t.key} className="kv"><span>{t.label}</span><Progress value={t.done} max={Number(t.weekly_target)} /></div>)}
        </Card>
      </div>
      <Card title="History">
        {!d.logs.length ? <Empty>No activity logged yet.</Empty> : (
          <table>
            <thead><tr><th>Date</th><th>Activity</th><th>Qty</th><th>Note</th><th /></tr></thead>
            <tbody>
              {d.logs.map((l) => (
                <tr key={l.id}><td>{fmtDate(l.activity_date)}</td><td>{label[l.activity_type] ?? l.activity_type}</td><td>{Number(l.quantity)}</td><td className="muted">{l.note}</td>
                  <td>{new Date(l.created_at).getTime() > recent && <button className="link" onClick={() => remove(l.id)}>Delete</button>}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}
