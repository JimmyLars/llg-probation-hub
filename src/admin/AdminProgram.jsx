import { useCallback, useEffect, useState } from 'react'
import { supabase, CATEGORIES, cap } from '../lib.js'
import { Card, ErrorText } from '../ui.jsx'

const blank = { title: '', description: '', category: 'training', due_day: 30, sort: 100, resource_url: '', is_active: true }

export default function AdminProgram() {
  const [reqs, setReqs] = useState([])
  const [types, setTypes] = useState([])
  const [edit, setEdit] = useState(null)
  const [err, setErr] = useState(null)

  const load = useCallback(async () => {
    const [r, t] = await Promise.all([
      supabase.from('requirements').select('*').order('due_day').order('sort'),
      supabase.from('activity_types').select('*').order('sort'),
    ])
    setReqs(r.data ?? []); setTypes(t.data ?? [])
  }, [])
  useEffect(() => { load() }, [load])

  async function saveReq(e) {
    e.preventDefault(); setErr(null)
    const row = { ...edit, due_day: Number(edit.due_day), sort: Number(edit.sort), resource_url: edit.resource_url || null, description: edit.description || null }
    const { error } = edit.id ? await supabase.from('requirements').update(row).eq('id', edit.id) : await supabase.from('requirements').insert(row)
    if (error) return setErr(error)
    setEdit(null); load()
  }
  async function saveTarget(t, v) {
    const { error } = await supabase.from('activity_types').update({ weekly_target: Number(v) }).eq('key', t.key)
    if (error) setErr(error); else load()
  }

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
      <Card title="Weekly activity targets">
        <p className="muted small">Used for the activity pace and the suggested color.</p>
        <table>
          <thead><tr><th>Activity</th><th>Weekly target</th></tr></thead>
          <tbody>
            {types.map((t) => (
              <tr key={t.key}><td>{t.label}</td>
                <td><input type="number" min="0" className="w100" defaultValue={t.weekly_target} onBlur={(e) => Number(e.target.value) !== Number(t.weekly_target) && saveTarget(t, e.target.value)} /></td></tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  )
}
