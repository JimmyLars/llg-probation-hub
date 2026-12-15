import { useCallback, useEffect, useState } from 'react'
import { supabase, CATEGORIES, cap, SEASONS, SEASON_LABEL } from '../lib.js'
import { Card, ErrorText } from '../ui.jsx'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const blankTask = { title: '', description: '', weekdays: [1, 2, 3, 4, 5], time_label: '', mandatory: false, link_url: '', is_active: true, sort: 100, is_call: true, seasons: null, per_week: null }
const blank = { title: '', description: '', category: 'training', due_day: 7, sort: 100, resource_url: '', is_active: true, mandatory: true, prerequisite_id: '', deadline_from: 'enrollment', season: 'all' }

export default function AdminProgram() {
  const [reqs, setReqs] = useState([])
  const [tasks, setTasks] = useState([])
  const [edit, setEdit] = useState(null)
  const [editT, setEditT] = useState(null)
  const [err, setErr] = useState(null)

  const load = useCallback(async () => {
    const [r, t] = await Promise.all([
      supabase.from('requirements').select('*').order('sort').order('due_day'),
      supabase.from('recurring_tasks').select('*').order('sort').order('created_at'),
    ])
    setReqs(r.data ?? []); setTasks(t.data ?? [])
  }, [])
  useEffect(() => { load() }, [load])

  async function saveReq(e) {
    e.preventDefault(); setErr(null)
    const { id, created_at, ...rest } = edit
    const row = { ...rest, due_day: rest.due_day === '' || rest.due_day == null ? null : Number(rest.due_day), sort: Number(rest.sort),
      resource_url: rest.resource_url || null, description: rest.description || null, prerequisite_id: rest.prerequisite_id || null,
      deadline_from: rest.prerequisite_id || rest.deadline_from === 'season' ? rest.deadline_from : 'enrollment' }
    if (id && row.prerequisite_id && chainHas(row.prerequisite_id, id)) return setErr('That prerequisite would create a loop.')
    const { error } = id ? await supabase.from('requirements').update(row).eq('id', id) : await supabase.from('requirements').insert(row)
    if (error) return setErr(error)
    setEdit(null); load()
  }
  const byId = Object.fromEntries(reqs.map((r) => [r.id, r]))
  // True if walking up the prerequisite chain from `start` reaches `target`.
  const chainHas = (start, target) => { for (let x = start, n = 0; x && n < 50; x = byId[x]?.prerequisite_id, n++) if (x === target) return true; return false }
  const deadlineText = (r) => r.due_day == null ? 'No deadline'
    : r.prerequisite_id && r.deadline_from === 'prerequisite' ? `${r.due_day} days after prerequisite` : r.deadline_from === 'season' ? `${r.due_day} days into season` : `Day ${r.due_day} of program`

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
      <Card title="Tasks and deadlines" actions={<button className="primary" onClick={() => setEdit({ ...blank })}>Add task</button>}>
        <p className="muted small">New tasks are assigned to every active agent. A task with a prerequisite stays hidden (and never counts as overdue) until the prerequisite is completed; then its countdown starts. Turning a task off hides it from every agent.</p>
        {edit && (
          <form onSubmit={saveReq} className="stack form-grid boxed">
            <label className="full">Title<input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} required /></label>
            <label className="full">Description<textarea value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
            <label>Applies to<select value={edit.season} onChange={(e) => setEdit({ ...edit, season: e.target.value })}>
              {['enrollment', ...SEASONS, 'all'].map((s) => <option key={s} value={s}>{SEASON_LABEL[s]}</option>)}</select></label>
            <label>Category<select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c} value={c}>{cap(c)}</option>)}</select></label>
            <label>Prerequisite (optional)<select value={edit.prerequisite_id ?? ''} onChange={(e) => setEdit({ ...edit, prerequisite_id: e.target.value, deadline_from: e.target.value ? 'prerequisite' : 'enrollment' })}>
              <option value="">None (available from enrollment)</option>
              {reqs.filter((r) => r.id !== edit.id).map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}</select></label>
            <label>Days allowed (blank = no deadline)<input type="number" min="1" max="365" value={edit.due_day ?? ''} onChange={(e) => setEdit({ ...edit, due_day: e.target.value })} /></label>
            <label>Deadline counts from<select value={edit.deadline_from} onChange={(e) => setEdit({ ...edit, deadline_from: e.target.value })}>
              {edit.prerequisite_id && <option value="prerequisite">Prerequisite completion</option>}
              <option value="enrollment">Enrollment (program day)</option><option value="season">Start of the agent's season</option></select></label>
            <label>Type<select value={edit.mandatory ? 'm' : 'o'} onChange={(e) => setEdit({ ...edit, mandatory: e.target.value === 'm' })}><option value="m">Mandatory</option><option value="o">Optional</option></select></label>
            <label>Resource link<input value={edit.resource_url ?? ''} onChange={(e) => setEdit({ ...edit, resource_url: e.target.value })} placeholder="https://" /></label>
            <label>Sort order<input type="number" value={edit.sort} onChange={(e) => setEdit({ ...edit, sort: e.target.value })} /></label>
            <label className="check"><input type="checkbox" checked={edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} /> Active</label>
            <div className="row full"><button className="primary">Save</button><button type="button" onClick={() => setEdit(null)}>Cancel</button></div>
          </form>
        )}
        <table>
          <thead><tr><th>Task</th><th>Applies to</th><th>Unlocks after</th><th>Deadline</th><th>Type</th><th>Active</th><th /></tr></thead>
          <tbody>
            {reqs.map((r) => (
              <tr key={r.id} className={r.is_active ? '' : 'dim'}>
                <td><strong>{r.title}</strong> <span className="muted small">{cap(r.category)}</span>{r.description && <div className="muted small">{r.description}</div>}</td>
                <td>{SEASON_LABEL[r.season] ?? r.season}</td>
                <td>{r.prerequisite_id ? byId[r.prerequisite_id]?.title ?? '—' : <span className="muted">—</span>}</td>
                <td>{deadlineText(r)}</td>
                <td>{r.mandatory ? 'Mandatory' : <span className="tag bonus-tag">Optional</span>}</td>
                <td>{r.is_active ? 'Yes' : 'No'}</td>
                <td><button className="sm" onClick={() => setEdit({ ...r, prerequisite_id: r.prerequisite_id ?? '', resource_url: r.resource_url ?? '', description: r.description ?? '' })}>Edit</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="Recurring tasks" actions={<button className="primary" onClick={() => setEditT({ ...blankTask })}>Add recurring task</button>}>
        <p className="muted small">These appear on every active agent's dashboard on the chosen days. Missed mandatory tasks become past due; optional calls never count against standing. Weekly tasks are due on their day once the weekly target is met. Times are Eastern. Changes apply going forward and to the agent's past due list.</p>
        {editT && (
          <form onSubmit={saveTask} className="stack form-grid boxed">
            <label className="full">Title<input value={editT.title} onChange={(e) => setEditT({ ...editT, title: e.target.value })} required disabled={!!editT.auto_key} /></label>
            <label className="full">Description<textarea value={editT.description ?? ''} onChange={(e) => setEditT({ ...editT, description: e.target.value })} /></label>
            <div className="full"><div className="small muted">Days</div><div className="row">{DAYS.map((dname, i) => (
              <label key={dname} className="choice sm"><input type="checkbox" checked={editT.weekdays.includes(i + 1)} onChange={() => toggleDay(i + 1)} />{dname}</label>))}</div></div>
            <label>Time (shown to agents)<input value={editT.time_label ?? ''} onChange={(e) => setEditT({ ...editT, time_label: e.target.value })} placeholder="11:00 AM ET" /></label>
            <label>Link (Zoom, etc.)<input value={editT.link_url ?? ''} onChange={(e) => setEditT({ ...editT, link_url: e.target.value })} placeholder="https://" /></label>
            <label>Type<select value={editT.mandatory ? 'm' : 'b'} onChange={(e) => setEditT({ ...editT, mandatory: e.target.value === 'm' })}><option value="m">Mandatory</option><option value="b">Bonus (optional)</option></select></label>
            <div className="full"><div className="small muted">Mandatory in these seasons (none checked = every season)</div><div className="row">{SEASONS.map((s) => (
              <label key={s} className="choice sm"><input type="checkbox" checked={(editT.seasons ?? []).includes(s)} onChange={(e) => {
                const next = e.target.checked ? [...(editT.seasons ?? []), s] : (editT.seasons ?? []).filter((x) => x !== s)
                setEditT({ ...editT, seasons: next.length ? next : null }) }} />{SEASON_LABEL[s]}</label>))}</div></div>
            <label>Weekly target (blank = a daily task)<input type="number" min="1" value={editT.per_week ?? ''} onChange={(e) => setEditT({ ...editT, per_week: e.target.value ? Number(e.target.value) : null })} /></label>
            <label className="check"><input type="checkbox" checked={!!editT.is_call} onChange={(e) => setEditT({ ...editT, is_call: e.target.checked })} /> Training call (shown in Commit to Your Week and the daily tracker)</label>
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
                <td>{t.per_week ? `Weekly, due ${DAYS[t.weekdays[0] - 1]}` : t.weekdays.length === 5 && !t.weekdays.includes(6) && !t.weekdays.includes(7) ? 'Mon–Fri' : t.weekdays.map((n) => DAYS[n - 1]).join(', ')}</td>
                <td>{t.time_label ?? '—'}</td>
                <td>{t.mandatory ? <>{t.per_week ? `${t.per_week}× per week` : 'Mandatory'}<div className="muted small">{t.seasons ? t.seasons.map((s) => SEASON_LABEL[s]).join(', ') : 'Every season'}</div></> : <span className="tag bonus-tag">{t.is_call ? 'Optional call' : 'Optional'}</span>}</td>
                <td>{t.is_active ? 'Yes' : 'No'}</td>
                <td><button className="sm" onClick={() => setEditT({ ...t, link_url: t.link_url ?? '', description: t.description ?? '', time_label: t.time_label ?? '' })}>Edit</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <MentorSettings />
      <OnboardingSettings />
    </>
  )
}

// AskJimLarsen AI Mentor: on/off, default daily limit, model pricing, and usage and spend.
function MentorSettings() {
  const [cfg, setCfg] = useState(null)
  const [rows, setRows] = useState([])
  const [msg, setMsg] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    supabase.from('settings').select('value').eq('key', 'mentor').maybeSingle().then(({ data }) => setCfg(data?.value ?? {}))
    const since = new Date(Date.now() - 30 * 864e5).toLocaleDateString('en-CA')
    supabase.from('mentor_usage_summary').select('*').gte('usage_date', since).then(({ data }) => setRows(data ?? []))
  }, [])
  if (!cfg) return null
  const set = (k, v) => setCfg({ ...cfg, [k]: v })
  async function save(e) {
    e.preventDefault(); setErr(null); setMsg(null)
    const value = { ...cfg, daily_limit: +cfg.daily_limit, price_in_per_m: +cfg.price_in_per_m, price_out_per_m: +cfg.price_out_per_m }
    const { error } = await supabase.from('settings').update({ value, updated_at: new Date().toISOString() }).eq('key', 'mentor')
    if (error) setErr(error); else setMsg('Saved.')
  }
  const month = new Date().toLocaleDateString('en-CA').slice(0, 7)
  const sum = (list, k) => list.reduce((t, r) => t + Number(r[k] ?? 0), 0)
  const byAgent = Object.values(rows.reduce((m, r) => { const k = r.user_id; m[k] = m[k] ?? { name: r.full_name ?? 'Admin / test', messages: 0, cost: 0 }; m[k].messages += Number(r.messages); m[k].cost += Number(r.cost_usd); return m }, {}))
    .sort((a, b) => b.cost - a.cost)
  const thisMonth = rows.filter((r) => String(r.usage_date).startsWith(month))
  return (
    <Card title="AskJimLarsen AI Mentor">
      <form onSubmit={save} className="stack form-grid">
        <label className="check full"><input type="checkbox" checked={!!cfg.enabled} onChange={(e) => set('enabled', e.target.checked)} /> AI Mentor turned on for agents</label>
        <label>Messages per agent per day (default)<input type="number" min="0" value={cfg.daily_limit ?? 20} onChange={(e) => set('daily_limit', e.target.value)} /></label>
        <label>Model<input value={cfg.model ?? ''} onChange={(e) => set('model', e.target.value)} /></label>
        <label>Input price (USD per 1M tokens)<input type="number" step="0.01" value={cfg.price_in_per_m ?? ''} onChange={(e) => set('price_in_per_m', e.target.value)} /></label>
        <label>Output price (USD per 1M tokens)<input type="number" step="0.01" value={cfg.price_out_per_m ?? ''} onChange={(e) => set('price_out_per_m', e.target.value)} /></label>
        <ErrorText error={err} />
        <div className="row full"><button className="primary">Save</button>{msg && <span className="muted small">{msg}</span>}</div>
      </form>
      <p className="muted small">Set a different limit for one agent under Edit agent details on their record. Spend is estimated from token counts and the prices above; the OpenAI dashboard is the source of truth for billing.</p>
      <div className="stats">
        <div className="stat"><div className="v">{sum(thisMonth, 'messages')}</div><div className="l">Messages this month</div></div>
        <div className="stat"><div className="v">${sum(thisMonth, 'cost_usd').toFixed(2)}</div><div className="l">Estimated spend this month</div></div>
        <div className="stat"><div className="v">${sum(rows, 'cost_usd').toFixed(2)}</div><div className="l">Last 30 days</div></div>
      </div>
      {byAgent.length > 0 && (
        <table>
          <thead><tr><th>User (last 30 days)</th><th>Messages</th><th>Estimated spend</th></tr></thead>
          <tbody>{byAgent.map((a) => <tr key={a.name + a.cost}><td>{a.name}</td><td>{a.messages}</td><td>${a.cost.toFixed(3)}</td></tr>)}</tbody>
        </table>
      )}
    </Card>
  )
}

// Links on the agents' "Let's Get You Started" checklist that admins can change.
function OnboardingSettings() {
  const [cfg, setCfg] = useState(null)
  const [msg, setMsg] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => { supabase.from('settings').select('value').eq('key', 'onboarding').maybeSingle().then(({ data }) => setCfg(data?.value ?? {})) }, [])
  if (!cfg) return null
  async function save(e) {
    e.preventDefault(); setErr(null); setMsg(null)
    const { error } = await supabase.from('settings').upsert({ key: 'onboarding', value: cfg, updated_at: new Date().toISOString() })
    if (error) setErr(error); else setMsg('Saved.')
  }
  return (
    <Card title="Let’s Get You Started checklist">
      <form onSubmit={save} className="stack form-grid">
        <label className="full">“Master your schedule” link<input type="url" value={cfg.mastery_url ?? ''} onChange={(e) => setCfg({ ...cfg, mastery_url: e.target.value })} required /></label>
        <ErrorText error={err} />
        <div className="row full"><button className="primary">Save</button>{msg && <span className="muted small">{msg}</span>}</div>
      </form>
      <p className="muted small">Assign or remove the checklist per agent at enrollment or on the agent’s record. It never affects weekly scoring, milestones or interventions.</p>
    </Card>
  )
}
