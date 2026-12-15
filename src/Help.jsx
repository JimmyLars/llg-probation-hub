import { useEffect, useRef, useState } from 'react'
import { HELP } from './content.js'
import { supabase, callFunction } from './lib.js'
import { PageHeader } from './ui.jsx'

const STARTERS = [
  'I’m new and overwhelmed. Where do I start?',
  'My talk-to-set ratio is low. Diagnose and fix.',
  'Role-play: my first phone call to a lead.',
  'I’m afraid to approach my warm market.',
]
const KEY = 'askjim-conversation'

// Light formatting for replies: paragraphs, bullet lines and **bold**.
function Reply({ text }) {
  const bold = (s) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p))
  return text.split(/\n{2,}/).map((block, i) => {
    const lines = block.split('\n').map((l) => l.replace(/^#+\s*/, ''))
    if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l)))
      return <ul key={i}>{lines.map((l, j) => <li key={j}>{bold(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ''))}</li>)}</ul>
    return <p key={i}>{lines.map((l, j) => <span key={j}>{j > 0 && <br />}{bold(l)}</span>)}</p>
  })
}

export default function Help() {
  const [msgs, setMsgs] = useState(() => { try { return JSON.parse(sessionStorage.getItem(KEY)) ?? [] } catch { return [] } })
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [status, setStatus] = useState(null)
  const end = useRef(null)

  useEffect(() => { supabase.rpc('mentor_status').then(({ data }) => setStatus(data)) }, [])
  useEffect(() => { sessionStorage.setItem(KEY, JSON.stringify(msgs)); end.current?.scrollIntoView({ block: 'nearest' }) }, [msgs, busy])

  async function send(q) {
    const content = (q ?? text).trim()
    if (!content || busy) return
    const next = [...msgs, { role: 'user', content }]
    setMsgs(next); setText(''); setErr(null); setBusy(true)
    try {
      const r = await callFunction('mentor', { messages: next.slice(-12) })
      setMsgs([...next, { role: 'assistant', content: r.reply }])
      setStatus((s) => ({ ...s, used: r.used, limit: r.limit }))
    } catch (e) {
      setErr(e.message); setMsgs(msgs); setText(content)
    }
    setBusy(false)
  }
  const left = status ? Math.max(0, status.limit - status.used) : null

  return (
    <>
      <PageHeader eyebrow="HELP" title="Get help">
        <p className="muted">Stuck on a script, an objection or a next step? Ask the AI Mentor first. Need a person? We're here too.</p>
      </PageHeader>
      <div className="help-grid">
        <div className="card help-card help-ai mentor">
          <div className="mentor-head">
            <img src="/headshots/jim.jpg" alt="" className="mentor-avatar" />
            <div>
              <div className="help-kicker">AI Mentor</div>
              <h2>AskJimLarsen</h2>
              <p className="muted small">An AI version of Jim Larsen, trained on his books and coaching. It can make mistakes. For policies, licensing or carrier questions, ask a person.</p>
            </div>
          </div>
          <div className="mentor-log" aria-live="polite">
            {!msgs.length && (
              <div className="mentor-starters">
                {STARTERS.map((s) => <button key={s} className="starter" onClick={() => send(s)} disabled={busy || status?.enabled === false}>{s}</button>)}
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={'bubble ' + m.role}>{m.role === 'assistant' ? <Reply text={m.content} /> : m.content}</div>
            ))}
            {busy && <div className="bubble assistant typing">Jim is thinking…</div>}
            <div ref={end} />
          </div>
          {err && <p className="mentor-err">{err}</p>}
          <form className="mentor-input" onSubmit={(e) => { e.preventDefault(); send() }}>
            <textarea rows="2" maxLength={2000} value={text} placeholder="Ask Jim anything about your business…" onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} disabled={status?.enabled === false} />
            <button className="primary" disabled={busy || !text.trim() || left === 0}>Send</button>
          </form>
          <div className="mentor-foot small">
            {status?.enabled === false ? 'The AI Mentor is turned off right now.' : left != null ? `${left} of ${status.limit} messages left today` : ''}
            {msgs.length > 0 && <button className="link" onClick={() => { setMsgs([]); setErr(null) }}>New conversation</button>}
          </div>
        </div>
        <div className="card help-card">
          <div className="help-kicker">Human support</div>
          <h2>Talk to the LLG team</h2>
          <p>For account issues, program questions, licensing or carrier questions, or anything the AI Mentor can't answer.</p>
          <a className="button lg" href={HELP.humanSupportUrl} target="_blank" rel="noreferrer">Check Out the Help Page</a>
        </div>
      </div>
    </>
  )
}
