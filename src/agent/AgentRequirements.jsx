import { useState } from 'react'
import { useAgentData } from './data.js'
import { supabase, fmtDate, dueDate, dayNumber, cap } from '../lib.js'
import { Card, ErrorText } from '../ui.jsx'

export default function AgentRequirements() {
  const d = useAgentData()
  const [open, setOpen] = useState(null)
  const [note, setNote] = useState('')
  const [err, setErr] = useState(null)
  if (d.loading) return <p className="muted">Loading…</p>
  if (d.error) return <ErrorText error={d.error} />
  const day = dayNumber(d.agent)

  async function submit(id) {
    setErr(null)
    const { error } = await supabase.rpc('submit_requirement', { p_id: id, p_note: note })
    if (error) return setErr(error)
    setOpen(null); setNote(''); d.reload()
  }

  return (
    <>
      <h1>Requirements</h1>
      <p className="muted">Mark an item done when you've completed it. Your administrator verifies it.</p>
      <ErrorText error={err} />
      <Card>
        <table>
          <thead><tr><th>Requirement</th><th>Category</th><th>Due</th><th>Status</th><th /></tr></thead>
          <tbody>
            {d.requirements.map((r) => {
              const late = (r.status === 'pending' || r.status === 'submitted') && r.requirements.due_day < day
              return (
                <tr key={r.id}>
                  <td>
                    <strong>{r.requirements.title}</strong>
                    {r.requirements.description && <div className="muted small">{r.requirements.description}</div>}
                    {r.requirements.resource_url && <div className="small"><a href={r.requirements.resource_url} target="_blank" rel="noreferrer">Open resource</a></div>}
                    {r.admin_note && <div className="small note">Admin: {r.admin_note}</div>}
                    {open === r.id && (
                      <div className="inline-form">
                        <textarea placeholder="Optional note for your administrator (link, date, details)" value={note} onChange={(e) => setNote(e.target.value)} />
                        <div className="row"><button className="primary" onClick={() => submit(r.id)}>Submit as done</button><button onClick={() => setOpen(null)}>Cancel</button></div>
                      </div>
                    )}
                  </td>
                  <td>{cap(r.requirements.category)}</td>
                  <td className={late ? 'late' : ''}>Day {r.requirements.due_day}<div className="small muted">{fmtDate(dueDate(d.agent, r.requirements.due_day))}</div></td>
                  <td><span className={`pill r-${r.status}`}>{r.status === 'submitted' ? 'Awaiting review' : cap(r.status)}</span></td>
                  <td>{(r.status === 'pending') && d.agent.status === 'active' && open !== r.id && <button onClick={() => { setOpen(r.id); setNote(r.agent_note ?? '') }}>Mark done</button>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Card>
    </>
  )
}
