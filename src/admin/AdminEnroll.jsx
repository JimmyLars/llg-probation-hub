import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, today, callFunction } from '../lib.js'
import { Card, ErrorText } from '../ui.jsx'

export default function AdminEnroll() {
  const nav = useNavigate()
  const [f, setF] = useState({ first: '', last: '', email: '', onboarding: true })
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  async function save(e) {
    e.preventDefault(); setErr(null); setBusy(true)
    const row = {
      full_name: `${f.first.trim()} ${f.last.trim()}`,
      email: f.email.trim().toLowerCase(),
      start_date: today(),
      season: 'prelicensing',
      onboarding_checklist: f.onboarding,
    }
    const { data, error } = await supabase.from('agents').insert(row).select('id').single()
    if (error) { setBusy(false); return setErr(error.code === '23505' ? 'An agent with this email is already enrolled.' : error) }
    try { await callFunction('admin-users', { action: 'create_login', agent_id: data.id }) } catch { /* shown on the record as 'Enable sign-in' */ }
    nav(`/agents/${data.id}?new=1`)
  }

  return (
    <>
      <h1>Enroll agent</h1>
      <Card>
        <form onSubmit={save} className="stack form-grid">
          <label>First name *<input value={f.first} onChange={set('first')} required autoFocus /></label>
          <label>Last name *<input value={f.last} onChange={set('last')} required /></label>
          <label className="full">Email address *<input type="email" value={f.email} onChange={set('email')} required /></label>
          <label className="check full"><input type="checkbox" checked={f.onboarding} onChange={(e) => setF({ ...f, onboarding: e.target.checked })} /> Include Onboarding Checklist</label>
          <ErrorText error={err} />
          <div className="full"><button className="primary" disabled={busy}>{busy ? 'Enrolling…' : 'Enroll'}</button></div>
        </form>
      </Card>
      <p className="muted small">The agent starts today in Prelicensing and signs in with a code sent to this email. Other details (phone, upline, season) can be edited on the agent’s record. The agent completes the registration questionnaire at first sign-in{f.onboarding ? ', then sees the “Let’s Get You Started” checklist' : ''}.</p>
    </>
  )
}
