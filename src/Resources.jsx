import { useEffect, useState } from 'react'
import { supabase, RESOURCE_CATEGORIES } from './lib.js'
import { Card, Empty, PageHeader } from './ui.jsx'

export default function Resources() {
  const [rows, setRows] = useState([])
  useEffect(() => { supabase.from('resources').select('*').eq('is_active', true).order('sort').then(({ data }) => setRows(data ?? [])) }, [])
  const featured = rows.filter((r) => r.featured)
  const rest = rows.filter((r) => !r.featured)
  const cats = [...new Set([...RESOURCE_CATEGORIES, ...rest.map((r) => r.category)])].filter((c) => rest.some((r) => r.category === c))
  return (
    <>
      <PageHeader eyebrow="Resources" title="Resources" />
      {!rows.length && <Empty>No resources yet.</Empty>}
      {featured.map((r) => (
        <div key={r.id} className="featured-resource">
          <div><div className="help-kicker">Featured</div><h2>{r.title}</h2>{r.description && <p>{r.description}</p>}</div>
          {r.url && <a className="button primary lg" href={r.url} target="_blank" rel="noreferrer">Open</a>}
        </div>
      ))}
      <div className="grid2">
        {cats.map((c) => (
          <Card key={c} title={c}>
            <ul className="links">
              {rest.filter((r) => r.category === c).map((r) => (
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
