import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib.js'
import { Card, ErrorText, PageHeader } from '../ui.jsx'

export const REG_QUESTIONS = [
  ['who_hired', 'Who hired you?'],
  ['why_here', 'Why did you decide to come here?'],
  ['ultimately', 'What do you want from this ultimately?'],
  ['next_year', 'What do you want to achieve in the next year?'],
  ['doing_it_for', 'Who are you doing this for?'],
  ['mentor_approach', 'If the process gets uncomfortable, how do you want your mentor to proceed?'],
]

// "Tell Us About Yourself": required on first login, also opened from its dashboard task.
export default function Registration({ onDone, required }) {
  const nav = useNavigate()
  const [licensed, setLicensed] = useState(null)
  const [a, setA] = useState({})
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [existing, setExisting] = useState(false)

  useEffect(() => {
    supabase.from('agent_registrations').select('*').maybeSingle().then(({ data }) => {
      if (data) { setExisting(true); setLicensed(data.licensed); setA(data.answers ?? {}) }
    })
  }, [])

  async function save(e) {
    e.preventDefault(); setErr(null)
    if (licensed === null) return setErr('Please answer: Are you licensed already?')
    const missing = REG_QUESTIONS.filter(([k]) => !(a[k] ?? '').trim()).map(([, q]) => q)
    if (missing.length) return setErr(`Please answer: ${missing[0]}`)
    setBusy(true)
    const { error } = await supabase.rpc('submit_registration', { p_licensed: licensed, p_answers: a })
    setBusy(false)
    if (error) return setErr(error)
    if (onDone) onDone(); else nav('/')
  }

  return (
    <div className="reg-wrap">
      <PageHeader eyebrow={required ? 'Welcome to 100 Days to Success' : 'Registration'} title="Tell Us About Yourself">
        <p className="muted">{required ? 'Before you start, help us get to know you. This takes about five minutes.' : 'Your answers help your mentor support you.'}</p>
      </PageHeader>
      <form onSubmit={save} className="daily">
        <Card className="q-section">
          <div className="yesno">
            <div className="q">1. Are you licensed already?</div>
            <div className="seg">
              <button type="button" className={licensed === true ? 'on' : ''} onClick={() => setLicensed(true)}>Yes</button>
              <button type="button" className={licensed === false ? 'on' : ''} onClick={() => setLicensed(false)}>No</button>
            </div>
          </div>
          {licensed && <p className="muted small" style={{ marginTop: 10 }}>Great. You'll start in Onboarding once the LLG team confirms your license.</p>}
        </Card>
        {REG_QUESTIONS.map(([k, q], i) => (
          <Card key={k} className="q-section">
            <label className="q-block"><span className="q">{i + 2}. {q}</span>
              <textarea rows="3" value={a[k] ?? ''} onChange={(e) => setA({ ...a, [k]: e.target.value })} />
            </label>
          </Card>
        ))}
        <div className="submit-bar">
          <ErrorText error={err} />
          <button className="primary lg" disabled={busy}>{busy ? 'Saving…' : existing ? 'Update my answers' : 'Submit and continue'}</button>
        </div>
      </form>
    </div>
  )
}
