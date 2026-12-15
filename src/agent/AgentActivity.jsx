import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase, today, fmtDate, weekdayName } from '../lib.js'
import { Card, ErrorText, PageHeader } from '../ui.jsx'
import { SKILLSETS } from '../content.js'
import { ReportView } from '../ReportView.jsx'

const EMPTY = {
  work: { worked: null },
  course: { chapters: '' },
  training: { attended: null, calls: [] },
  environment: { macc_2hrs: null },
  dialing: { dialed: null, dials: '', contacts: '', appointments_set: '', learned: '', in_macc: null },
  appointments: { ran: null, count: '', how: '' },
  skills: { practiced: [], description: '' },
  reading: { reading: null, what: '', learned: '' },
  mentorship: { texted: null },
}
const isoWeekday = (d) => ((new Date(d + 'T12:00:00').getDay() + 6) % 7) + 1

export default function AgentActivity() {
  const [params, setParams] = useSearchParams()
  const [date, setDateState] = useState(params.get('date') && params.get('date') <= today() ? params.get('date') : today())
  const [agent, setAgent] = useState(null)
  const [calls, setCalls] = useState([])
  const [a, setA] = useState(EMPTY)
  const [existing, setExisting] = useState(null)
  const [recent, setRecent] = useState([])
  const [open, setOpen] = useState(null)
  const [err, setErr] = useState(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  const setDate = (d) => { setDateState(d); setParams(d === today() ? {} : { date: d }); setSaved(false) }

  const load = useCallback(async () => {
    const { data: ag, error } = await supabase.from('agent_overview').select('id, start_date, season').maybeSingle()
    if (error || !ag) return setErr(error ?? 'No enrollment found.')
    setAgent(ag)
    const [rt, rep, rec] = await Promise.all([
      supabase.from('recurring_tasks').select('id, title, weekdays, time_label, auto_key').eq('is_active', true).eq('is_call', true).order('sort'),
      supabase.from('daily_reports').select('*').eq('agent_id', ag.id).eq('report_date', date).maybeSingle(),
      supabase.from('daily_reports').select('*').eq('agent_id', ag.id).order('report_date', { ascending: false }).limit(14),
    ])
    setCalls(rt.data ?? [])
    setExisting(rep.data ?? null)
    setA(rep.data ? merge(rep.data.answers) : EMPTY)
    setRecent(rec.data ?? [])
  }, [date])
  useEffect(() => { load() }, [load])

  if (!agent) return err ? <ErrorText error={err} /> : <p className="muted">Loading…</p>

  const wd = isoWeekday(date)
  const todaysCalls = calls.filter((c) => c.weekdays?.includes(wd))
  const callOptions = [...todaysCalls.map((c) => c.title), ...calls.filter((c) => !c.weekdays?.includes(wd)).map((c) => c.title), 'Other training']
  const set = (section, patch) => setA((x) => ({ ...x, [section]: { ...x[section], ...patch } }))
  const callEntry = (name) => a.training.calls.find((c) => c.name === name)
  const toggleCall = (name, on) => set('training', { calls: on ? [...a.training.calls, { name, speaker: '', learned: '' }] : a.training.calls.filter((c) => c.name !== name) })
  const editCall = (name, patch) => set('training', { calls: a.training.calls.map((c) => (c.name === name ? { ...c, ...patch } : c)) })
  const toggleSkill = (s, on) => set('skills', { practiced: on ? [...a.skills.practiced, s] : a.skills.practiced.filter((x) => x !== s) })

  async function save(e) {
    e.preventDefault(); setErr(null); setSaved(false)
    const missing = [['work', 'worked', 'Did you work today'], ['training', 'attended', 'Training'], ['environment', 'macc_2hrs', 'Environment'], ['dialing', 'dialed', 'Dialing'], ['appointments', 'ran', 'Appointments'], ['reading', 'reading', 'Reading'], ['mentorship', 'texted', 'Mentorship']]
      .filter(([s, k]) => a[s][k] === null).map(([, , l]) => l)
    if (a.dialing.dialed && a.dialing.in_macc === null) missing.push('Did you dial from the MACC Room')
    if (missing.length) return setErr(`Please answer: ${missing.join(', ')}.`)
    const answers = clean(a)
    const num = (v) => (v === '' || v == null ? 0 : Math.max(0, parseInt(v, 10) || 0))
    const row = {
      agent_id: agent.id, report_date: date, answers,
      dials: answers.dialing.dialed ? num(answers.dialing.dials) : 0,
      contacts: answers.dialing.dialed ? num(answers.dialing.contacts) : 0,
      appointments_set: answers.dialing.dialed ? num(answers.dialing.appointments_set) : 0,
      updated_at: new Date().toISOString(),
    }
    setBusy(true)
    const { error } = existing
      ? await supabase.from('daily_reports').update(row).eq('id', existing.id)
      : await supabase.from('daily_reports').insert(row)
    if (error) { setBusy(false); return setErr(error) }
    // Check off the recurring calls the agent says they attended that day.
    const attended = todaysCalls.filter((c) => answers.training.calls.some((x) => x.name === c.title))
    if (attended.length) {
      await supabase.from('task_completions').upsert(
        attended.map((c) => ({ agent_id: agent.id, recurring_task_id: c.id, task_date: date })),
        { onConflict: 'agent_id,recurring_task_id,task_date', ignoreDuplicates: true })
    }
    setBusy(false); setSaved(true); load()
  }

  return (
    <>
      <PageHeader eyebrow="Activity Tracker" title="Tell Us About Your Day">
        <p className="muted">One report per day you work, at least five per week. Dials, training calls and MACC Room time count toward your weekly standards. Contacts, appointments and sales are for mentorship only. Weekend reports count toward the week that follows.</p>
      </PageHeader>
      <form onSubmit={save} className="daily">
        <Card>
          <div className="date-row">
            <label>Report for<input type="date" value={date} max={today()} min={agent.start_date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
            <span className="muted">{weekdayName(date)}{existing ? ` · submitted ${fmtDate(existing.submitted_at)}, you can update it` : ''}</span>
          </div>
        </Card>

        <Section n="1" title="Your day">
          <YesNo label="Did you work today?" value={a.work.worked} onChange={(v) => set('work', { worked: v })} />
          {agent.season === 'prelicensing' && (
            <div className="follow"><label className="q-block"><span className="q">How many prelicensing course chapters did you complete today?</span>
              <input style={{ maxWidth: 160 }} type="number" inputMode="numeric" min="0" value={a.course.chapters} onChange={(e) => set('course', { chapters: e.target.value })} /></label></div>
          )}
        </Section>

        <Section n="2" title="Training">
          <YesNo label="Did you attend any training calls today?" value={a.training.attended} onChange={(v) => set('training', { attended: v, calls: v ? a.training.calls : [] })} />
          {a.training.attended && (
            <div className="follow">
              <div className="q">Which calls?</div>
              <div className="choices">
                {callOptions.map((name) => (
                  <label key={name} className="choice"><input type="checkbox" checked={!!callEntry(name)} onChange={(e) => toggleCall(name, e.target.checked)} />{name}</label>
                ))}
              </div>
              {a.training.calls.map((c) => (
                <div key={c.name} className="call-detail">
                  <div className="call-name">{c.name}</div>
                  {c.name === 'Other training' && <label>Name of the call<input value={c.title ?? ''} onChange={(e) => editCall(c.name, { title: e.target.value })} /></label>}
                  <label>Who spoke?<input value={c.speaker} onChange={(e) => editCall(c.name, { speaker: e.target.value })} /></label>
                  <label>What did you learn?<textarea rows="2" value={c.learned} onChange={(e) => editCall(c.name, { learned: e.target.value })} /></label>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section n="3" title="Environment">
          <YesNo label="Did you spend at least 2 hours in the MACC Room or a breakout room?" value={a.environment.macc_2hrs} onChange={(v) => set('environment', { macc_2hrs: v })} />
        </Section>

        <Section n="4" title="Dialing">
          <YesNo label="Did you make any dials today?" value={a.dialing.dialed} onChange={(v) => set('dialing', { dialed: v })} />
          {a.dialing.dialed && (
            <div className="follow">
              <div className="nums">
                <label>Dials<input type="number" inputMode="numeric" min="0" value={a.dialing.dials} onChange={(e) => set('dialing', { dials: e.target.value })} /></label>
                <label>Contacts<input type="number" inputMode="numeric" min="0" value={a.dialing.contacts} onChange={(e) => set('dialing', { contacts: e.target.value })} /></label>
                <label>Appointments set<input type="number" inputMode="numeric" min="0" value={a.dialing.appointments_set} onChange={(e) => set('dialing', { appointments_set: e.target.value })} /></label>
              </div>
              <YesNo label="Did you dial from the MACC Room?" value={a.dialing.in_macc} onChange={(v) => set('dialing', { in_macc: v })} />
              <label>What did you learn?<textarea rows="2" value={a.dialing.learned} onChange={(e) => set('dialing', { learned: e.target.value })} /></label>
            </div>
          )}
        </Section>

        <Section n="5" title="Appointments">
          <YesNo label="Did you run any appointments today?" value={a.appointments.ran} onChange={(v) => set('appointments', { ran: v })} />
          {a.appointments.ran && (
            <div className="follow">
              <label className="narrow-input">How many?<input type="number" inputMode="numeric" min="1" value={a.appointments.count} onChange={(e) => set('appointments', { count: e.target.value })} /></label>
              <label>How did they go?<textarea rows="2" value={a.appointments.how} onChange={(e) => set('appointments', { how: e.target.value })} /></label>
            </div>
          )}
        </Section>

        <Section n="6" title="Skillset development">
          <div className="q">Which skills did you practice today?</div>
          <div className="choices">
            {SKILLSETS.map((s) => <label key={s} className="choice"><input type="checkbox" checked={a.skills.practiced.includes(s)} onChange={(e) => toggleSkill(s, e.target.checked)} />{s}</label>)}
          </div>
          {a.skills.practiced.length > 0 && (
            <div className="follow"><label>Describe the practice<textarea rows="2" value={a.skills.description} onChange={(e) => set('skills', { description: e.target.value })} /></label></div>
          )}
        </Section>

        <Section n="7" title="Reading">
          <YesNo label="Are you reading anything right now?" value={a.reading.reading} onChange={(v) => set('reading', { reading: v })} />
          {a.reading.reading && (
            <div className="follow">
              <label>What are you reading?<input value={a.reading.what} onChange={(e) => set('reading', { what: e.target.value })} /></label>
              <label>What did you learn?<textarea rows="2" value={a.reading.learned} onChange={(e) => set('reading', { learned: e.target.value })} /></label>
            </div>
          )}
        </Section>

        <Section n="8" title="Mentorship">
          <YesNo label="Did you text your mentor today?" value={a.mentorship.texted} onChange={(v) => set('mentorship', { texted: v })} />
        </Section>

        <div className="submit-bar">
          <ErrorText error={err} />
          {saved && <p className="ok">Report saved for {fmtDate(date)}. Thank you!</p>}
          <button className="primary lg" disabled={busy}>{busy ? 'Saving…' : existing ? 'Update report' : 'Submit report'}</button>
        </div>
      </form>

      <Card title="Your recent reports">
        {!recent.length ? <p className="muted empty">No reports yet.</p> : (
          <ul className="report-list">
            {recent.map((r) => (
              <li key={r.id}>
                <button type="button" className="link" onClick={() => setOpen(open === r.id ? null : r.id)}>{weekdayName(r.report_date)}</button>
                <span className="muted small"> · {r.dials} dials · {r.contacts} contacts · {r.appointments_set} appts set</span>
                {open === r.id && <ReportView report={r} />}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

function Section({ n, title, children }) {
  return <Card className="q-section"><h3 className="q-title"><span className="q-num">{n}</span>{title}</h3>{children}</Card>
}
function YesNo({ label, value, onChange }) {
  return (
    <div className="yesno">
      <div className="q">{label}</div>
      <div className="seg">
        <button type="button" className={value === true ? 'on' : ''} onClick={() => onChange(true)}>Yes</button>
        <button type="button" className={value === false ? 'on' : ''} onClick={() => onChange(false)}>No</button>
      </div>
    </div>
  )
}
function merge(saved) {
  const out = {}
  for (const k of Object.keys(EMPTY)) out[k] = { ...EMPTY[k], ...(saved?.[k] ?? {}) }
  if (saved && out.training.attended == null) out.training.attended = out.training.calls?.length > 0
  return out
}
// Drop follow-up answers whose gating question was answered "No".
function clean(a) {
  const c = structuredClone(a)
  if (!c.training.attended) c.training.calls = []
  if (!c.dialing.dialed) Object.assign(c.dialing, { dials: '', contacts: '', appointments_set: '', learned: '', in_macc: null })
  if (!c.appointments.ran) Object.assign(c.appointments, { count: '', how: '' })
  if (!c.skills.practiced.length) c.skills.description = ''
  if (!c.reading.reading) Object.assign(c.reading, { what: '', learned: '' })
  return c
}
