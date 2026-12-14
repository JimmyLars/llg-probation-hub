import { useEffect, useState } from 'react'
import { supabase, RESOURCE_CATEGORIES } from './lib.js'
import { Card, Empty } from './ui.jsx'

export default function Resources() {
  const [rows, setRows] = useState([])
  useEffect(() => { supabase.from('resources').select('*').eq('is_active', true).order('sort').then(({ data }) => setRows(data ?? [])) }, [])
  const cats = [...new Set([...RESOURCE_CATEGORIES, ...rows.map((r) => r.category)])].filter((c) => rows.some((r) => r.category === c))
  return (
    <>
      <h1>Resources</h1>
      {!rows.length && <Empty>No resources yet.</Empty>}
      <div className="grid2">
        {cats.map((c) => (
          <Card key={c} title={c}>
            <ul className="links">
              {rows.filter((r) => r.category === c).map((r) => (
                <li key={r.id}>
                  {r.url ? <a href={r.url} target="_blank" rel="noreferrer">{r.title}</a> : <span>{r.title}</span>}
                  {r.description && <div className="muted small">{r.description}</div>}
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </>
  )
}
