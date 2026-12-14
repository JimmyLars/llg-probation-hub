import { useCallback, useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { supabase, callFunction, fmtDate, fmtDateTime, dueDate, dayNumber, cap, desiredTags, weekdayName, today } from '../lib.js'
import { Card, ColorBadge, StatusBadge, WarningBadge, ErrorText, Empty, Stat, PageHeader } from '../ui.jsx'
import { describe } from '../agent/AgentHome.jsx'
import { ReportView } from '../ReportView.jsx'
import { REG_QUESTIONS } from '../agent/Registration.jsx'
import { CommitmentView } from '../agent/Commitment.jsx'
import { SEASONS, SEASON_LABEL } from '../lib.js'

export default function AdminAgent() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const [d, setD] = useState(null)
  const [err, setErr] = useState(null)
  const [cred, setCred] = useState(null)

  const load = useCallback(async () => {
    const [a, reqs, reports, events, queue, tl, reg, commits, calls] = await Promise.all([
      supabase.from('agent_overview').select('*').eq('id', id).single(),
      supabase.from('agent_requirements').select('*, requirements(*)').eq('agent_id', id),
      supabase.from('daily_reports').select('*').eq('agent_id', id).order('report_date', { ascending: false }).limit(60),
      supabase.from('standing_events').select('*').eq('agent_id', id).order('created_at', { ascending: false }),
      supabase.from('ghl_sync_queue').select('*').eq('agent_id', id).order('id', { ascending: false }).limit(10),
      supabase.rpc('agent_task_list', { p_agent_id: id }),
      supabase.from('agent_registrations').select('*').eq('agent_id', id).maybeSingle(),
      supabase.from('weekly_commitments').select('*').eq('agent_id', id).order('week_start', { ascending: false }).limit(12),
      supabase.from('recurring_tasks').select('id, title, weekdays, time_label').eq('is_call', true),
    ])
    if (a.error) return setErr(a.error)
    const unlocked = Object.fromEntries((tl.data ?? []).filter((t) => t.kind === 'requirement').map((t) => [t.ref_id, t]))
    setD({ unlocked, reg: reg.data, commits: commits.data ?? [], calls: calls.data ?? [], agent: a.data, reqs: (reqs.data ?? []).filter((r) => r.requirements.is_active).sort((x, y) => x.requirements.sort - y.requirements.sort || (x.requirements.due_day ?? 999) - (y.requirements.due_day ?? 999)), reports: reports.data ?? [], events: events.data ?? [], queue: queue.data ?? [] })
  }, [id])
  useEffect(() => { load() }, [load])

  if (err) return <ErrorText error={err} />
  if (!d) return <p className="muted">Loading…</p>
  const { agent } = d

  async function standing(args, needReason) {
    let reason = null
    if (needReason) { reason = window.prompt(needReason); if (reason === null) return }
    const { error } = await supabase.rpc('set_standing', { p_agent_id: id, p_color: null, p_warning: null, p_status: null, ...args, p_reason: reason || null })
    if (error) setErr(error); else load()
  }
  async function setReq(r, status) {
    let admin_note = r.admin_note
    if (status === 'pending' && r.status === 'submitted') { const n = window.prompt('Note to the agent (why it was sent back)', ''); if (n === null) return; admin_note = n || null }
    const patch = { status, admin_note, ...(status === 'verified' ? { verified_at: new Date().toISOString(), verified_by: (await supabase.auth.getUser()).data.user.id } : { verified_at: null, verified_by: null }) }
    const { error } = await supabase.from('agent_requirements').update(patch).eq('id', r.id)
    if (error) setErr(error); else load()
  }
  async function setSeason(season) {
    if (!window.confirm(`Move ${agent.full_name} to ${SEASON_LABEL[season]}? Tasks for that season will apply from today.`)) return
    const { error } = await supabase.from('agents').update({ season, season_needs_review: false }).eq('id', id)
    if (error) setErr(error); else load()
  }
  async function confirmSeason() {
    const { error } = await supabase.from('agents').update({ season_needs_review: false }).eq('id', id)
    if (error) setErr(error); else load()
  }
  async function resetDemo(licensed) {
    if (!window.confirm(`Reset this demo agent to Day 1 as ${licensed ? 'LICENSED (Onboarding)' : 'UNLICENSED (Prelicensing)'}? All of its answers, reports and check-offs are erased.`)) return
    const { error } = await supabase.rpc('admin_reset_demo', { p_agent_id: id, p_licensed: licensed })
    if (error) setErr(error); else load()
  }
  async function login(action) {
    setErr(null)
    try {
      const res = await callFunction('admin-users', action === 'create' ? { action: 'create_login', agent_id: id } : { action: 'reset_password', user_id: agent.user_id })
      setCred({ email: agent.email, password: res.password }); load()
    } catch (e) { setErr(e) }
  }

  const day = dayNumber(agent)

  return (
    <>
      <PageHeader eyebrow="Agent record" title={agent.full_name}
        actions={agent.status === 'active' ? <><ColorBadge color={agent.color} /><WarningBadge on={agent.warning} /></> : <StatusBadge status={agent.status} />}>
        <p className="muted">{agent.email}{agent.phone ? ' · ' + agent.phone : ''}{agent.upline ? ' · upline ' + agent.upline : ''}</p>
      </PageHeader>
      {agent.status === 'active' && <div className={`standing-strip sb-${agent.color}`}><span>{cap(agent.color)}</span> Day {day} of {agent.program_days}</div>}
      {params.get('new') && !agent.user_id && <p className="notice">Enrolled. Next: create the agent's login below and share the temporary password with them.</p>}
      <ErrorText error={err} />

      <div className="stats">
        <Stat label="Program day" value={agent.status === 'active' ? `${day} / ${agent.program_days}` : cap(agent.status)} />
        <Stat label="Verified" value={`${agent.req_verified}/${agent.req_total}`} />
        <Stat label="Awaiting review" value={agent.req_submitted} tone={agent.req_submitted ? 'yellow' : null} />
        <Stat label="Overdue tasks" value={agent.tasks_overdue ?? 0} tone={agent.tasks_overdue ? 'red' : null} />
        <Stat label="Days overdue" value={agent.days_overdue ?? 0} tone={agent.days_overdue ? 'red' : null} />
        <Stat label="Suggested" value={cap(agent.suggested_color) || '—'} tone={agent.suggested_color} />
      </div>

      <div className="grid2">
        <Card title="Season">
          <div className="stack">
            <div><span className="season-pill">{SEASON_LABEL[agent.season]}</span> <span className="muted small">since {fmtDate(agent.season_started_on)} · Day {day} of {agent.program_days}</span></div>
            {agent.season_needs_review && <div className="notice"><div>{d.reg?.licensed ? 'Agent says they are already licensed.' : 'Agent\'s licensing answer differs from their season.'} Confirm the season or correct it.</div><div className="row"><button className="primary sm" onClick={confirmSeason}>Confirm {SEASON_LABEL[agent.season]}</button></div></div>}
            <div><div className="muted small">Move to season</div><div className="row">{SEASONS.map((s) => <button key={s} className={'sm' + (agent.season === s ? ' primary' : '')} disabled={agent.season === s} onClick={() => setSeason(s)}>{SEASON_LABEL[s]}</button>)}</div></div>
            <p className="muted small">Seasons advance automatically when the agent checks off Obtain State License and their third insurance contract. Changes are logged in the history below.</p>
            {agent.email.endsWith('@example.com') && <div><div className="muted small">Demo agent</div><div className="row"><button className="sm" onClick={() => resetDemo(false)}>Reset as unlicensed</button><button className="sm" onClick={() => resetDemo(true)}>Reset as licensed</button></div></div>}
          </div>
        </Card>
        <Card title="Licensing and contracting">
          <ul className="list">
            {d.reqs.filter((r) => ['licensing', 'contracting'].includes(r.requirements.category)).map((r) => (
              <li key={r.id}><span>{r.status !== 'pending' ? '✓ ' : '○ '}{r.requirements.title}{r.agent_note && r.requirements.auto_key === 'contract' ? `: ${r.agent_note}` : ''}</span>
                <span className="muted small">{r.status === 'pending' ? 'Open' : r.status === 'submitted' ? 'Agent checked off' : cap(r.status)}</span></li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid2">
        <Card title="Tell Us About Yourself (registration)">
          {!d.reg ? <Empty>Not submitted yet.</Empty> : (
            <dl className="answers">
              <dt>Licensed already?</dt><dd>{d.reg.licensed ? 'Yes' : 'No'}</dd>
              {REG_QUESTIONS.map(([k, q]) => <div key={k}><dt>{q}</dt><dd>{d.reg.answers?.[k] || <span className="muted">—</span>}</dd></div>)}
              <dd className="muted small">Submitted {fmtDateTime(d.reg.submitted_at)}</dd>
            </dl>
          )}
        </Card>
        <Card title="Weekly commitments">
          {!d.commits.length ? <Empty>None yet.</Empty> : d.commits.map((c, i) => (
            <details key={c.id} className="report-item" open={i === 0}>
              <summary><strong>Week of {fmtDate(c.week_start)}</strong> <span className="muted small">· {(c.call_ids ?? []).length} calls</span></summary>
              <CommitmentView c={c} calls={d.calls} />
            </details>
          ))}
        </Card>
      </div>

      <div className="grid2">
        <Card title="Standing">
          {agent.status === 'active' ? (
            <div className="stack">
              <div>
                <div className="muted small">Color (exactly one at a time)</div>
                <div className="row">
                  {['green', 'yellow', 'red'].map((c) => (
                    <button key={c} className={`seg c-${c}${agent.color === c ? ' on' : ''}`} disabled={agent.color === c} onClick={() => standing({ p_color: c }, `Reason for moving to ${cap(c)}?`)}>{cap(c)}</button>
                  ))}
                </div>
              </div>
              <div>
                <div className="muted small">Formal warning (independent of color)</div>
                {agent.warning
                  ? <><p className="warn-text">Issued {fmtDateTime(agent.warning_issued_at)}{agent.warning_reason ? `: ${agent.warning_reason}` : ''}</p><button onClick={() => standing({ p_warning: false }, 'Reason for clearing the warning?')}>Clear warning</button></>
                  : <p className="small muted">Formal warnings are turned off until the business rules are finalized.</p>}
              </div>
              <div>
                <div className="muted small">Close program</div>
                <div className="row">
                  <button className="primary" onClick={() => standing({ p_status: 'graduated' }, 'Graduation note?')}>Graduate</button>
                  <button className="danger" onClick={() => standing({ p_status: 'released' }, 'Reason for release?')}>Release</button>
                </div>
              </div>
            </div>
          ) : (
            <div className="stack"><p>Program {agent.status} on {fmtDate(agent.closed_at)}.</p><button onClick={() => standing({ p_status: 'active' }, 'Reason for reopening?')}>Reopen as active</button></div>
          )}
        </Card>

        <Card title="Login and GHL">
          <div className="stack">
            {agent.user_id
              ? <div className="row"><span>Login active</span><button onClick={() => login('reset')}>Reset password</button></div>
              : <div className="row"><span className="muted">No login yet</span><button className="primary" onClick={() => login('create')}>Create login</button></div>}
            {cred && <div className="notice"><div>Share these with the agent (shown once):</div><div><strong>{cred.email}</strong></div><div>Temporary password: <code>{cred.password}</code></div><div className="small">They can change it under their name in the sidebar.</div></div>}
            <div><div className="muted small">GHL contact ID</div>{agent.ghl_contact_id ?? <span className="muted">not linked yet</span>}</div>
            <div><div className="muted small">Tags GHL should have</div><div className="tags">{desiredTags(agent).map((t) => <code key={t}>{t}</code>)}</div></div>
            <div className="muted small">Latest queue item: {d.queue[0] ? `${d.queue[0].status} · ${d.queue[0].reason} · ${fmtDateTime(d.queue[0].created_at)}` : 'none'}</div>
          </div>
        </Card>
      </div>

      <Card title="Tasks and deadlines">
        <table>
          <thead><tr><th>Task</th><th>Season</th><th>Due</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {d.reqs.map((r) => {
              const u = d.unlocked[r.id]
              const locked = agent.status === 'active' && !u
              const due = u?.due_date
              const late = r.status === 'pending' && due && due < today() && agent.status === 'active'
              const prereq = d.reqs.find((x) => x.requirement_id === r.requirements.prerequisite_id)
              return (
                <tr key={r.id}>
                  <td><strong>{r.requirements.title}</strong> <span className="muted small">{cap(r.requirements.category)}</span>
                    {r.agent_note && <div className="small note">Agent: {r.agent_note}</div>}
                    {r.admin_note && <div className="small muted">Admin note: {r.admin_note}</div>}</td>
                  <td className="small">{SEASON_LABEL[r.requirements.season] ?? '—'}</td>
                  <td className={late ? 'late' : ''}>{locked ? <span className="muted small">{['enrollment', 'all', agent.season].includes(r.requirements.season) ? `Locked until ${prereq?.requirements.title ?? 'prerequisite'} is done` : `Not in current season`}</span>
                    : due ? fmtDate(due) : <span className="muted">No deadline</span>}</td>
                  <td><span className={`pill r-${r.status}`}>{r.status === 'submitted' ? 'Awaiting review' : cap(r.status)}</span>{r.verified_at && <div className="small muted">{fmtDate(r.verified_at)}</div>}</td>
                  <td className="row">
                    {r.status !== 'verified' && <button className="primary sm" onClick={() => setReq(r, 'verified')}>Verify</button>}
                    {r.status === 'submitted' && <button className="sm" onClick={() => setReq(r, 'pending')}>Send back</button>}
                    {r.status !== 'waived' && r.status !== 'verified' && <button className="sm" onClick={() => setReq(r, 'waived')}>Waive</button>}
                    {(r.status === 'verified' || r.status === 'waived') && <button className="sm" onClick={() => setReq(r, 'pending')}>Reopen</button>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Card>

      <div className="grid2">
        <Card title={`Daily reports (${d.reports.length})`}>
          <p className="muted small">Production numbers are for mentorship only and do not affect standing.</p>
          {!d.reports.length ? <Empty>No reports yet.</Empty> : d.reports.map((r, i) => (
            <details key={r.id} className="report-item" open={i === 0}>
              <summary><strong>{weekdayName(r.report_date)}</strong> <span className="muted small">· {r.dials} dials · {r.contacts} contacts · {r.appointments_set} appts set</span></summary>
              <ReportView report={r} />
            </details>
          ))}
        </Card>
        <Card title="Standing history (audit trail)">
          {!d.events.length ? <Empty>None</Empty> : <ul className="list">{d.events.map((e) => <li key={e.id}><span>{describe(e)}</span><span className="muted small">{fmtDateTime(e.created_at)}</span></li>)}</ul>}
        </Card>
      </div>
      <EditAgent agent={agent} onSaved={load} />
    </>
  )
}

function EditAgent({ agent, onSaved }) {
  const [f, setF] = useState(null)
  const [err, setErr] = useState(null)
  if (!f) return <p><button className="link" onClick={() => setF({ full_name: agent.full_name, email: agent.email, phone: agent.phone ?? '', start_date: agent.start_date, program_days: agent.program_days, upline: agent.upline ?? '', ghl_contact_id: agent.ghl_contact_id ?? '', notes: agent.notes ?? '' })}>Edit agent details</button></p>
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  async function save(e) {
    e.preventDefault()
    const row = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === '' ? null : v]))
    const { error } = await supabase.from('agents').update(row).eq('id', agent.id)
    if (error) setErr(error); else { setF(null); onSaved() }
  }
  return (
    <Card title="Edit agent details">
      <form onSubmit={save} className="stack form-grid">
        <label>Full name<input value={f.full_name} onChange={set('full_name')} required /></label>
        <label>Email<input type="email" value={f.email} onChange={set('email')} required /></label>
        <label>Phone<input value={f.phone} onChange={set('phone')} /></label>
        <label>Start date<input type="date" value={f.start_date} onChange={set('start_date')} required /></label>
        <label>Program length (days)<input type="number" min="1" value={f.program_days} onChange={set('program_days')} /></label>
        <label>Upline<input value={f.upline} onChange={set('upline')} /></label>
        <label>GHL contact ID<input value={f.ghl_contact_id} onChange={set('ghl_contact_id')} /></label>
        <label className="full">Notes<textarea value={f.notes} onChange={set('notes')} /></label>
        <ErrorText error={err} />
        <div className="row full"><button className="primary">Save</button><button type="button" onClick={() => setF(null)}>Cancel</button></div>
      </form>
    </Card>
  )
}
