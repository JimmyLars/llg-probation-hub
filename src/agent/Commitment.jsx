import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase, today, mondayOf, fmtDate } from '../lib.js'
import { Card, ErrorText, PageHeader } from '../ui.jsx'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
const mins = (t) => { const m = /(\d+):(\d+)\s*(AM|PM)/i.exec(t ?? ''); return m ? ((+m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0)) * 60 + +m[2] : 9999 }

// "Commit to Your Week": opened from its Monday dashboard task. Agent-set commitments, not quotas.
export default function Commitment() {
  const nav = useNavigate()
  const [params] = useSearchParams()
  const week = mondayOf(params.get('week') || today())
  const [agent, setAgent] = useState(null)
  const [calls, setCalls] = useState([])
  const [picked, setPicked] = useState([])
  const [answers, setAnswers] = useState({})
  const [existing, setExisting] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data: ag } = await supabase.from('agent_overview').select('id, season').maybeSingle()
    setAgent(ag)
    const [c, w] = await Promise.all([
      supabase.from('recurring_tasks').select('id, title, weekdays, time_label').eq('is_active', true).eq('is_call', true),
      ag ? supabase.from('weekly_commitments').select('*').eq('agent_id', ag.id).eq('week_start', week).maybeSingle() : { data: null },
    ])
    setCalls(c.data ?? [])
    if (w.data) { setExisting(w.data); setPicked(w.data.call_ids ?? []); setAnswers(w.data.answers ?? {}) }
  }, [week])
  useEffect(() => { load() }, [load])

  if (!agent) return <p className="muted">Loading…</p>
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  async function save(e) {
    e.preventDefault(); setErr(null)
    const row = { agent_id: agent.id, week_start: week, call_ids: picked, answers: { ...answers, season: agent.season }, updated_at: new Date().toISOString() }
    setBusy(true)
    const { error } = existing
      ? await supabase.from('weekly_commitments').update(row).eq('id', existing.id)
      : await supabase.from('weekly_commitments').insert(row)
    setBusy(false)
    if (error) return setErr(error)
    nav('/')
  }

  return (
    <>
      <PageHeader eyebrow="Commit to Your Week" title={`Week of ${fmtDate(week)}`}>
        <p className="muted">Your own commitments for the week. All times Eastern.</p>
      </PageHeader>
      <form onSubmit={save} className="daily">
        <Card className="q-section">
          <h3 className="q-title"><span className="q-num">1</span>Training calls</h3>
          <div className="q">Which training calls will you tune into this week?</div>
          {['Monday to Friday', ...DAYS].map((dname, j) => {
            const i = j - 1
            const list = calls.filter((c) => (j === 0 ? c.weekdays?.length > 1 : c.weekdays?.length === 1 && c.weekdays[0] === i + 1)).sort((a, b) => mins(a.time_label) - mins(b.time_label))
            if (!list.length) return null
            return (
              <div key={dname} className="day-group">
                <h4>{dname}</h4>
                <div className="choices">
                  {list.map((c) => (
                    <label key={c.id} className="choice"><input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} />
                      {(c.time_label ?? '').replace(' ET', '').replace(':00', '')} · {c.title}</label>
                  ))}
                </div>
              </div>
            )
          })}
          <p className="muted small">Calls you choose appear on your dashboard on their day.</p>
        </Card>
        {agent.season === 'prelicensing' && (
          <Card className="q-section">
            <h3 className="q-title"><span className="q-num">2</span>Prelicensing</h3>
            <label className="q-block"><span className="q">How many chapters will you finish in the prelicensing course this week?</span>
              <input style={{ maxWidth: 160 }} type="number" inputMode="numeric" min="0" value={answers.chapters ?? ''} onChange={(e) => setAnswers({ ...answers, chapters: e.target.value })} required /></label>
          </Card>
        )}
        {agent.season === 'training' && (
          <Card className="q-section">
            <h3 className="q-title"><span className="q-num">2</span>Dialing</h3>
            <label className="q-block"><span className="q">How many dials are you committed to making this week?</span>
              <input style={{ maxWidth: 160 }} type="number" inputMode="numeric" min="0" value={answers.dials ?? ''} onChange={(e) => setAnswers({ ...answers, dials: e.target.value })} required /></label>
          </Card>
        )}
        <div className="submit-bar">
          <ErrorText error={err} />
          <button className="primary lg" disabled={busy}>{busy ? 'Saving…' : existing ? 'Update my commitment' : 'Commit to my week'}</button>
        </div>
      </form>
    </>
  )
}

export function CommitmentView({ c, calls }) {
  const byId = Object.fromEntries((calls ?? []).map((x) => [x.id, x]))
  const names = (c.call_ids ?? []).map((id) => byId[id]).filter(Boolean)
    .sort((a, b) => a.weekdays[0] - b.weekdays[0] || mins(a.time_label) - mins(b.time_label))
    .map((x) => `${x.weekdays.length > 1 ? 'Mon–Fri' : DAYS[x.weekdays[0] - 1]?.slice(0, 3) ?? ''} ${x.time_label ?? ''} ${x.title}`.trim())
  return (
    <div className="small">
      <div><strong>Calls:</strong> {names.length ? names.join(' · ') : 'None selected'}</div>
      {c.answers?.chapters != null && c.answers.chapters !== '' && <div><strong>Prelicensing chapters:</strong> {c.answers.chapters}</div>}
      {c.answers?.dials != null && c.answers.dials !== '' && <div><strong>Dials committed:</strong> {c.answers.dials}</div>}
    </div>
  )
}
