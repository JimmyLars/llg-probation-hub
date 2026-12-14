import { useCallback, useEffect, useState } from 'react'
import { supabase, CATEGORIES, cap } from '../lib.js'
import { Card, ErrorText } from '../ui.jsx'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const blankTask = { title: '', description: '', weekdays: [1, 2, 3, 4, 5], time_label: '', mandatory: true, link_url: '', is_active: true, sort: 100 }
const blank = { title: '', description: '', category: 'training', due_day: 30, sort: 100, resource_url: '', is_active: true }

export default function AdminProgram() {
  const [reqs, setReqs] = useState([])
  const [tasks, setTasks] = useState([])
  const [edit, setEdit] = useState(null)
  const [editT, setEditT] = useState(null)
  const [err, setErr] = useState(null)

  const load = useCallback(async () => {
    const [r, t] = await Promise.all([
      supabase.from('requirements').select('*').order('due_day').order('sort'),
      supabase.from('recurring_tasks').select('*').order('sort').order('created_at'),
    ])
    setReqs(r.data ?? []); setTasks(t.data ?? [])
  }, [])
  useEffect(() => { load() }, [load])

  async function saveReq(e) {
    e.preventDefault(); setErr(null)
    const row = { ...edit, due_day: Number(edit.due_day), sort: Number(edit.sort), resource_url: edit.resource_url || null, description: edit.description || null }
    const { error } = edit.id ? await supabase.from('requirements').update(row).eq('id', edit.id) : await supabase.from('requirements').insert(row)
    if (error) return setErr(error)
    setEdit(null); load()
  }
  async function saveTask(e) {
    e.preventDefault(); setErr(null)
    if (!editT.weekdays.length) return setErr('Pick at least one day.')
    const { id, created_at, ...rest } = editT
    const row = { ...rest, sort: Number(rest.sort), weekdays: [...rest.weekdays].sort(), link_url: rest.link_url || null, description: rest.description || null, time_label: rest.time_label || null }
    const { error } = id ? await supabase.from('recurring_tasks').update(row).eq('id', id) : await supabase.from('recurring_tasks').insert(row)
    if (error) return setErr(error)
    setEditT(null); load()
  }
  const toggleDay = (n) => setEditT({ ...editT, weekdays: editT.weekdays.includes(n) ? editT.weekdays.filter((x) => x !== n) : [...editT.weekdays, n] })

  return (
    <>
      <h1>Program</h1>
      <ErrorText error={err} />
      <Card title="Requirements template" actions={<button className="primary" onClick={() => setEdit({ ...blank })}>Add requirement</button>}>
        <p className="muted small">New requirements are assigned to every active agent. Turning one off hides it from future enrollments only.</p>
        {edit && (
          <form onSubmit={saveReq} className="stack form-grid boxed">
            <label className="full">Title<input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} required /></label>
            <label className="full">Description<textarea value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
            <label>Category<select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c} value={c}>{cap(c)}</option>)}</select></label>
            <label>Due by program day<input type="number" min="1" max="365" value={edit.due_day} onChange={(e) => setEdit({ ...edit, due_day: e.target.value })} /></label>
            <label>Resource link<input value={edit.resource_url ?? ''} onChange={(e) => setEdit({ ...edit, resource_url: e.target.value })} placeholder="https://" /></label>
            <label>Sort order<input type="number" value={edit.sort} onChange={(e) => setEdit({ ...edit, sort: e.target.value })} /></label>
            <label className="check"><input type="checkbox" checked={edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} /> Active</label>
            <div className="row full"><button className="primary">Save</button><button type="button" onClick={() => setEdit(null)}>Cancel</button></div>
          </form>
        )}
        <table>
          <thead><tr><th>Day</th><th>Requirement</th><th>Category</th><th>Active</th><th /></tr></thead>
          <tbody>
            {reqs.map((r) => (
              <tr key={r.id} className={r.is_active ? '' : 'dim'}>
                <td>{r.due_day}</td>
                <td><strong>{r.title}</strong>{r.description && <div className="muted small">{r.description}</div>}</td>
                <td>{cap(r.category)}</td><td>{r.is_active ? 'Yes' : 'No'}</td>
                <td><button className="sm" onClick={() => setEdit({ ...r })}>Edit</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="Recurring tasks" actions={<button className="primary" onClick={() => setEditT({ ...blankTask })}>Add recurring task</button>}>
        <p className="muted small">These appear on every active agent's dashboard on the chosen days. Missed mandatory tasks become past due; bonus tasks never count against standing. Changes apply going forward and to the agent's past due list.</p>
        {editT && (
          <form onSubmit={saveTask} className="stack form-grid boxed">
            <label className="full">Title<input value={editT.title} onChange={(e) => setEditT({ ...editT, title: e.target.value })} required disabled={!!editT.auto_key} /></label>
            <label className="full">Description<textarea value={editT.description ?? ''} onChange={(e) => setEditT({ ...editT, description: e.target.value })} /></label>
            <div className="full"><div className="small muted">Days</div><div className="row">{DAYS.map((dname, i) => (
              <label key={dname} className="choice sm"><input type="checkbox" checked={editT.weekdays.includes(i + 1)} onChange={() => toggleDay(i + 1)} />{dname}</label>))}</div></div>
            <label>Time (shown to agents)<input value={editT.time_label ?? ''} onChange={(e) => setEditT({ ...editT, time_label: e.target.value })} placeholder="11:00 AM ET" /></label>
            <label>Link (Zoom, etc.)<input value={editT.link_url ?? ''} onChange={(e) => setEditT({ ...editT, link_url: e.target.value })} placeholder="https://" /></label>
            <label>Type<select value={editT.mandatory ? 'm' : 'b'} onChange={(e) => setEditT({ ...editT, mandatory: e.target.value === 'm' })}><option value="m">Mandatory</option><option value="b">Bonus (optional)</option></select></label>
            <label>Sort order<input type="number" value={editT.sort} onChange={(e) => setEditT({ ...editT, sort: e.target.value })} /></label>
            <label className="check"><input type="checkbox" checked={editT.is_active} onChange={(e) => setEditT({ ...editT, is_active: e.target.checked })} /> Active</label>
            <div className="row full"><button className="primary">Save</button><button type="button" onClick={() => setEditT(null)}>Cancel</button></div>
          </form>
        )}
        <table>
          <thead><tr><th>Task</th><th>Days</th><th>Time</th><th>Type</th><th>Active</th><th /></tr></thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.id} className={t.is_active ? '' : 'dim'}>
                <td><strong>{t.title}</strong>{t.link_url ? <div className="small"><a href={t.link_url} target="_blank" rel="noreferrer">link</a></div> : <div className="muted small">no link yet</div>}</td>
                <td>{t.weekdays.length === 5 && !t.weekdays.includes(6) && !t.weekdays.includes(7) ? 'Mon–Fri' : t.weekdays.map((n) => DAYS[n - 1]).join(', ')}</td>
                <td>{t.time_label ?? '—'}</td>
                <td>{t.mandatory ? 'Mandatory' : <span className="tag bonus-tag">Bonus</span>}</td>
                <td>{t.is_active ? 'Yes' : 'No'}</td>
                <td><button className="sm" onClick={() => setEditT({ ...t, link_url: t.link_url ?? '', description: t.description ?? '', time_label: t.time_label ?? '' })}>Edit</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  )
}
