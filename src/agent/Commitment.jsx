import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase, mondayOf, currentMonday, addDays, windowDays, shortDay, dialStandard, fmtDate, fmtDateTime, cap } from '../lib.js'
import { Card, ColorBadge, ErrorText, PageHeader } from '../ui.jsx'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
const mins = (t) => { const m = /(\d+):(\d+)\s*(AM|PM)/i.exec(t ?? ''); return m ? ((+m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0)) * 60 + +m[2] : 9999 }
export const isAccountability = (c) => /^accountability/i.test(c.title ?? '')
export const REFLECTION = {
  green: 'What worked well last week, and how will you repeat it?',
  yellow: 'Where did you fall short, and what will you do differently this week?',
  red: 'What prevented you from meeting the minimum standards? What needs to change, and what help do you need?',
}

// The reasons behind a weekly evaluation, one line per scored standard.
export function Reasons({ evaluation }) {
  return (
    <ul className="reasons">
      {(evaluation?.metrics ?? []).map((m) => (
        <li key={m.key}><ColorBadge color={m.color} small /><span><strong>{m.label}</strong> <span className="muted">{m.detail}</span></span></li>
      ))}
    </ul>
  )
}

// Weekly Commitment Form. Opens after Saturday's evaluation; due Monday 9:00 AM ET.
export default function Commitment() {
  const nav = useNavigate()
  const [params] = useSearchParams()
  const week = mondayOf(params.get('week') || currentMonday())
  const days = windowDays(week)
  const [agent, setAgent] = useState(null)
  const [calls, setCalls] = useState([])
  const [prevEval, setPrevEval] = useState(null)
  const [isFirst, setIsFirst] = useState(false)
  const [picked, setPicked] = useState([])
  const [f, setF] = useState({ work_days: [], macc_plan: '', accountability_days: [], chapters: '', dial_days: [], dial_time: '', dials: '', reflection: '' })
  const [existing, setExisting] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data: ag } = await supabase.from('agents').select('id, season, employment, dialing_ready').maybeSingle()
    setAgent(ag)
    if (!ag) return
    const [c, w, ev, older] = await Promise.all([
      supabase.from('recurring_tasks').select('id, title, weekdays, time_label').eq('is_active', true).eq('is_call', true),
      supabase.from('weekly_commitments').select('*').eq('agent_id', ag.id).eq('week_start', week).maybeSingle(),
      supabase.from('weekly_evaluations').select('*').eq('agent_id', ag.id).eq('week_start', addDays(week, -7)).maybeSingle(),
      supabase.from('weekly_commitments').select('id').eq('agent_id', ag.id).lt('week_start', week).limit(1),
    ])
    setCalls(c.data ?? [])
    setPrevEval(ev.data ?? null)
    setIsFirst(!(older.data ?? []).length)
    if (w.data) { setExisting(w.data); setPicked(w.data.call_ids ?? []); setF((x) => ({ ...x, ...(w.data.answers ?? {}) })) }
  }, [week])
  useEffect(() => { load() }, [load])

  if (!agent) return <p className="muted">Loading…</p>
  const dialing = agent.season === 'training' && agent.dialing_ready
  const std = dialStandard(agent.employment)
  const askReflection = !!prevEval && !isFirst
  const toggleIn = (k, v) => setF((x) => ({ ...x, [k]: (x[k] ?? []).includes(v) ? x[k].filter((y) => y !== v) : [...(x[k] ?? []), v] }))
  const togglePick = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const training = calls.filter((c) => !isAccountability(c))
  const minCalls = agent.season === 'prelicensing' ? 2 : 3
  const dueAt = new Date(week + 'T09:00:00-05:00')
  const late = !existing && new Date() > dueAt

  async function save(e) {
    e.preventDefault(); setErr(null)
    if (!f.work_days.length) return setErr('Choose the days you will work.')
    if (dialing && f.dial_days.length < 5) return setErr('Choose your five dialing days.')
    if (askReflection && !f.reflection.trim()) return setErr('Please answer the reflection question.')
    const answers = { ...f, season: agent.season, employment: agent.employment, dialing, prev_color: prevEval?.color ?? null,
      reflection_question: askReflection ? REFLECTION[prevEval.color] : null }
    const row = { agent_id: agent.id, week_start: week, call_ids: picked, answers, updated_at: new Date().toISOString() }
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
      <PageHeader eyebrow="Weekly Commitment Form" title={`Week of ${fmtDate(week)}`}>
        <p className="muted">Due <strong>Monday {fmtDate(week)}, 9:00 AM ET</strong>. This plan covers {shortDay(days[0])} through {shortDay(days[6])}. Weekend work counts toward this week. All times Eastern.</p>
        {existing && <p className="small muted">Submitted {fmtDateTime(existing.submitted_at)}. You can update your plan; the original submission time is kept.</p>}
        {late && <p className="notice">The deadline has passed. Submit your plan anyway: this week's form will count as missed.</p>}
      </PageHeader>

      {prevEval && (
        <div className={`standing-banner sb-${prevEval.color}`}>
          <div className="sb-main">
            <div className="sb-eyebrow">Last week's standing · week of {fmtDate(prevEval.week_start)}</div>
            <div className="sb-title"><span className="sb-color">{cap(prevEval.color)}</span></div>
            <Reasons evaluation={prevEval} />
          </div>
        </div>
      )}

      <form onSubmit={save} className="daily">
        {askReflection && (
          <Card className="q-section">
            <h3 className="q-title"><span className="q-num">★</span>Reflection</h3>
            <label className="q-block"><span className="q">{REFLECTION[prevEval.color]}</span>
              <textarea rows="3" value={f.reflection} onChange={(e) => setF({ ...f, reflection: e.target.value })} /></label>
          </Card>
        )}

        <Card className="q-section">
          <h3 className="q-title"><span className="q-num">1</span>Working days</h3>
          <div className="q">Which days will you work? <span className="muted small">(submit a Daily Activity Tracker on at least 5)</span></div>
          <div className="choices">{days.map((d) => <label key={d} className="choice"><input type="checkbox" checked={f.work_days.includes(d)} onChange={() => toggleIn('work_days', d)} />{shortDay(d)}</label>)}</div>
        </Card>

        <Card className="q-section">
          <h3 className="q-title"><span className="q-num">2</span>Training calls</h3>
          <div className="q">Which training calls will you attend? <span className="muted small">({minCalls}+ per week required)</span></div>
          {DAYS.map((dname, i) => {
            const list = training.filter((c) => c.weekdays?.includes(i + 1)).sort((a, b) => mins(a.time_label) - mins(b.time_label))
            if (!list.length) return null
            return (
              <div key={dname} className="day-group">
                <h4>{dname}</h4>
                <div className="choices">{list.map((c) => (
                  <label key={c.id + dname} className="choice"><input type="checkbox" checked={picked.includes(c.id)} onChange={() => togglePick(c.id)} />
                    {(c.time_label ?? '').replace(' ET', '')} · {c.title}</label>))}</div>
              </div>
            )
          })}
          <p className="small muted">Full details: <a href="https://www.larsenlifegroup.com/callschedule" target="_blank" rel="noreferrer">Call Schedule</a></p>
        </Card>

        <Card className="q-section">
          <h3 className="q-title"><span className="q-num">3</span>MACC Room</h3>
          <label className="q-block"><span className="q">When will you work in the MACC Room? <span className="muted small">(2+ hours each working day{dialing ? '; dial from the MACC Room' : ''})</span></span>
            <input value={f.macc_plan} onChange={(e) => setF({ ...f, macc_plan: e.target.value })} placeholder="e.g. Mon to Fri, 9 AM to noon" required /></label>
        </Card>

        <Card className="q-section">
          <h3 className="q-title"><span className="q-num">4</span>Accountability Calls <span className="muted small">(optional)</span></h3>
          <div className="q">Which Accountability Calls do you intend to attend?</div>
          <div className="choices">{days.slice(2).map((d) => <label key={d} className="choice"><input type="checkbox" checked={(f.accountability_days ?? []).includes(d)} onChange={() => toggleIn('accountability_days', d)} />{shortDay(d)}</label>)}</div>
        </Card>

        {agent.season === 'prelicensing' && (
          <Card className="q-section">
            <h3 className="q-title"><span className="q-num">5</span>Prelicensing course</h3>
            <label className="q-block"><span className="q">How many course chapters will you complete this week?</span>
              <input style={{ maxWidth: 160 }} type="number" inputMode="numeric" min="0" value={f.chapters} onChange={(e) => setF({ ...f, chapters: e.target.value })} required /></label>
          </Card>
        )}

        {dialing && (
          <Card className="q-section">
            <h3 className="q-title"><span className="q-num">5</span>Dialing</h3>
            <p className="notice">Your standard: {std.label}. Dial from the MACC Room.</p>
            <div className="q">Which five days will you dial?</div>
            <div className="choices">{days.map((d) => <label key={d} className="choice"><input type="checkbox" checked={f.dial_days.includes(d)} onChange={() => toggleIn('dial_days', d)} />{shortDay(d)}</label>)}</div>
            <label className="q-block" style={{ marginTop: 12 }}><span className="q">When will you dial?</span>
              <input value={f.dial_time} onChange={(e) => setF({ ...f, dial_time: e.target.value })} placeholder="e.g. 1 PM to 5 PM" required /></label>
            <label className="q-block" style={{ marginTop: 12 }}><span className="q">How many dials will you make this week?</span>
              <input style={{ maxWidth: 160 }} type="number" inputMode="numeric" min="0" value={f.dials} onChange={(e) => setF({ ...f, dials: e.target.value })} required /></label>
          </Card>
        )}

        <div className="submit-bar">
          <ErrorText error={err} />
          <button className="primary lg" disabled={busy}>{busy ? 'Saving…' : existing ? 'Update my plan' : 'Submit my commitment'}</button>
        </div>
      </form>
    </>
  )
}

export function CommitmentView({ c, calls }) {
  const byId = Object.fromEntries((calls ?? []).map((x) => [x.id, x]))
  const a = c.answers ?? {}
  const names = (c.call_ids ?? []).map((id) => byId[id]).filter(Boolean)
    .sort((x, y) => (x.weekdays?.[0] ?? 9) - (y.weekdays?.[0] ?? 9) || mins(x.time_label) - mins(y.time_label))
    .map((x) => `${x.weekdays?.length > 1 ? 'Mon–Fri' : DAYS[(x.weekdays?.[0] ?? 1) - 1].slice(0, 3)} ${x.time_label ?? ''} ${x.title}`)
  const list = (v) => (v ?? []).map((d) => (/^\d{4}-/.test(d) ? shortDay(d) : d)).join(', ')
  return (
    <dl className="answers small">
      <dt>Submitted</dt><dd>{fmtDateTime(c.submitted_at)}</dd>
      {a.reflection && <><dt>{a.reflection_question ?? 'Reflection'} {a.prev_color && <ColorBadge color={a.prev_color} small />}</dt><dd>{a.reflection}</dd></>}
      {a.work_days && <><dt>Working days</dt><dd>{list(a.work_days) || '—'}</dd></>}
      <dt>Training calls</dt><dd>{names.length ? names.join(' · ') : 'None selected'}</dd>
      {a.macc_plan && <><dt>MACC Room</dt><dd>{a.macc_plan}</dd></>}
      {a.accountability_days?.length > 0 && <><dt>Accountability Calls (optional)</dt><dd>{list(a.accountability_days)}</dd></>}
      {a.chapters !== undefined && a.chapters !== '' && <><dt>Course chapters</dt><dd>{a.chapters}</dd></>}
      {a.dialing && <><dt>Dialing</dt><dd>{list(a.dial_days)} · {a.dial_time} · {a.dials} dials</dd></>}
      {!a.work_days && a.dials && <><dt>Dials</dt><dd>{a.dials}</dd></>}
    </dl>
  )
}
