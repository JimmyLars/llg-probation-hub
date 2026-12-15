import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useOnboarding, BOOKS } from './onboarding.js'
import { Card, ErrorText, PageHeader, Progress } from '../ui.jsx'

export default function GetStarted() {
  const o = useOnboarding()
  const [copied, setCopied] = useState(false)
  if (o.loading) return <p className="muted">Loading…</p>
  if (!o.assigned) return <Navigate to="/" replace />
  const n = o.items.filter((i) => o.done.has(i.key)).length
  const copy = async (v) => { try { await navigator.clipboard.writeText(v); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* ignore */ } }

  return (
    <>
      <PageHeader eyebrow="Welcome to Larsen Life Group" title="Let’s Get You Started" />
      <Card>
        <Progress value={n} max={o.items.length} label={`${n} of ${o.items.length} complete${n === o.items.length ? ' 🎉' : ''}`} />
        <ErrorText error={o.error} />
        <ul className="task-list onboard-list">
          {o.items.map((i, idx) => (
            <li key={i.key}>
              <input type="checkbox" className="check" checked={o.done.has(i.key)} onChange={() => o.toggle(i.key)} aria-label={`Mark ${i.title} complete`} />
              <div className="task-body">
                <div className="task-title">{idx + 1}. {i.title}</div>
                <div className="task-meta"><span>{i.body}</span></div>
                {i.books && (
                  <div className="books">
                    {BOOKS.map((b) => (
                      <a key={b.key} className="book" href={b.url} target="_blank" rel="noreferrer">
                        {b.cover ? <img src={b.cover} alt={`${b.title} cover`} /> : <span className="book-ph">{b.title}</span>}
                        <span className="book-title">{b.title}</span>
                        <span className="book-author">{b.author}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
              <div className="task-actions">
                {i.copy && <button type="button" className="button sm" onClick={() => copy(i.copy)}>{copied ? 'Copied ✓' : 'Copy number'}</button>}
                {i.url && <a className="button sm" href={i.url} target="_blank" rel="noreferrer">{i.cta}</a>}
              </div>
            </li>
          ))}
        </ul>
      </Card>
      <p><Link className="button primary" to="/">Go to my dashboard</Link></p>
      <p className="muted small">Your progress saves as you go. Anything still open stays on your dashboard until it’s done.</p>
    </>
  )
}

// Dashboard card: shows only while items are outstanding.
export function GetStartedCard() {
  const o = useOnboarding()
  if (o.loading || !o.assigned) return null
  const open = o.items.filter((i) => !o.done.has(i.key))
  if (!open.length) return null
  const n = o.items.length - open.length
  return (
    <Card title="Let’s Get You Started" actions={<Link className="button sm primary" to="/start">Open checklist</Link>}>
      <Progress value={n} max={o.items.length} label={`${n} of ${o.items.length} complete`} />
      <ul className="onboard-open">{open.map((i) => <li key={i.key}>{i.title}</li>)}</ul>
    </Card>
  )
}
