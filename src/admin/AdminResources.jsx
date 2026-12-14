import { useCallback, useEffect, useState } from 'react'
import { supabase, RESOURCE_CATEGORIES } from '../lib.js'
import { Card, ErrorText } from '../ui.jsx'

const blank = { title: '', url: '', category: 'Onboarding', description: '', sort: 100, is_active: true, featured: false }

export default function AdminResources() {
  const [rows, setRows] = useState([])
  const [edit, setEdit] = useState(null)
  const [err, setErr] = useState(null)
  const load = useCallback(() => supabase.from('resources').select('*').order('category').order('sort').then(({ data }) => setRows(data ?? [])), [])
  useEffect(() => { load() }, [load])

  async function save(e) {
    e.preventDefault(); setErr(null)
    const row = { ...edit, url: edit.url || null, description: edit.description || null, sort: Number(edit.sort) }
    const { error } = edit.id ? await supabase.from('resources').update(row).eq('id', edit.id) : await supabase.from('resources').insert(row)
    if (error) return setErr(error)
    setEdit(null); load()
  }
  async function remove(r) {
    if (!window.confirm(`Delete "${r.title}"?`)) return
    const { error } = await supabase.from('resources').delete().eq('id', r.id)
    if (error) setErr(error); else load()
  }

  return (
    <>
      <h1>Resources</h1>
      <p className="muted">Onboarding links, training calls, scheduling links, branding and documents agents see in their portal.</p>
      <ErrorText error={err} />
      <Card actions={<button className="primary" onClick={() => setEdit({ ...blank })}>Add resource</button>}>
        {edit && (
          <form onSubmit={save} className="stack form-grid boxed">
            <label>Title<input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} required /></label>
            <label>Category<input list="rcats" value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })} required /><datalist id="rcats">{RESOURCE_CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist></label>
            <label className="full">URL<input value={edit.url ?? ''} onChange={(e) => setEdit({ ...edit, url: e.target.value })} placeholder="https://" /></label>
            <label className="full">Description<input value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
            <label>Sort order<input type="number" value={edit.sort} onChange={(e) => setEdit({ ...edit, sort: e.target.value })} /></label>
            <label className="check"><input type="checkbox" checked={!!edit.featured} onChange={(e) => setEdit({ ...edit, featured: e.target.checked })} /> Featured (shown at the top)</label>
            <label className="check"><input type="checkbox" checked={edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} /> Visible to agents</label>
            <div className="row full"><button className="primary">Save</button><button type="button" onClick={() => setEdit(null)}>Cancel</button></div>
          </form>
        )}
        <table>
          <thead><tr><th>Category</th><th>Title</th><th>URL</th><th>Visible</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.is_active ? '' : 'dim'}>
                <td>{r.category}</td><td><strong>{r.title}</strong>{r.featured && <span className="tag bonus-tag" style={{ marginLeft: 8 }}>Featured</span>}{r.description && <div className="muted small">{r.description}</div>}</td>
                <td className="small">{r.url ? <a href={r.url} target="_blank" rel="noreferrer">{r.url}</a> : <span className="muted">none</span>}</td>
                <td>{r.is_active ? 'Yes' : 'No'}</td>
                <td className="row"><button className="sm" onClick={() => setEdit({ ...r })}>Edit</button><button className="sm" onClick={() => remove(r)}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  )
}
