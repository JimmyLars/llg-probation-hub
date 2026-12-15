import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, today, callFunction } from '../lib.js'
import { Card, ErrorText } from '../ui.jsx'

export default function AdminEnroll() {
  const nav = useNavigate()
  const [f, setF] = useState({ full_name: '', email: '', phone: '', start_date: today(), upline: '', ghl_contact_id: '', notes: '', licensed: false })
  const [err, setErr] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  async function save(e) {
    e.preventDefault(); setErr(null)
    const { licensed, ...rest } = f
    const row = { ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v === '' ? null : v])), season: licensed ? 'onboarding' : 'prelicensing' }
    const { data, error } = await supabase.from('agents').insert(row).select('id').single()
    if (error) return setErr(error.code === '23505' ? 'An agent with this email is already enrolled.' : error)
    try { await callFunction('admin-users', { action: 'create_login', agent_id: data.id }) } catch { /* shown on the record as 'Enable sign-in' */ }
    nav(`/agents/${data.id}?new=1`)
  }

  return (
    <>
      <h1>Enroll agent</h1>
      <Card>
        <form onSubmit={save} className="stack form-grid">
          <label>Full name *<input value={f.full_name} onChange={set('full_name')} required /></label>
          <label>Email *<input type="email" value={f.email} onChange={set('email')} required /></label>
          <label>Phone<input value={f.phone} onChange={set('phone')} /></label>
          <label>Start date *<input type="date" value={f.start_date} onChange={set('start_date')} required /></label>
          <label>Upline / manager<input value={f.upline} onChange={set('upline')} /></label>
          <label>GHL contact ID<input value={f.ghl_contact_id} onChange={set('ghl_contact_id')} placeholder="Optional. Filled automatically once GHL sync is live." /></label>
          <label className="check full"><input type="checkbox" checked={f.licensed} onChange={(e) => setF({ ...f, licensed: e.target.checked })} /> Already holds a verified state license (starts in Onboarding)</label>
          <label className="full">Notes<textarea value={f.notes} onChange={set('notes')} /></label>
          <ErrorText error={err} />
          <div className="full"><button className="primary">Enroll</button></div>
        </form>
      </Card>
      <p className="muted small">Enrolling starts the agent at Green in Prelicensing (or Onboarding if licensed), assigns every active program task, and queues the GHL tags "Probation - Active" and "Probation - Green". The queue is not sent while GHL sync is disconnected.</p>
    </>
  )
}
