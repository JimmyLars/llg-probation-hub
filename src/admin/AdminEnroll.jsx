import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, today } from '../lib.js'
import { Card, ErrorText } from '../ui.jsx'

export default function AdminEnroll() {
  const nav = useNavigate()
  const [f, setF] = useState({ full_name: '', email: '', phone: '', start_date: today(), upline: '', ghl_contact_id: '', notes: '' })
  const [err, setErr] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  async function save(e) {
    e.preventDefault(); setErr(null)
    const row = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === '' ? null : v]))
    const { data, error } = await supabase.from('agents').insert(row).select('id').single()
    if (error) return setErr(error.code === '23505' ? 'An agent with this email is already enrolled.' : error)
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
          <label className="full">Notes<textarea value={f.notes} onChange={set('notes')} /></label>
          <ErrorText error={err} />
          <div className="full"><button className="primary">Enroll</button></div>
        </form>
      </Card>
      <p className="muted small">Enrolling starts the agent at Green, assigns every active program requirement, and queues the GHL tags "Probation - Active" and "Probation - Green". The queue is not sent while GHL sync is disconnected.</p>
    </>
  )
}
