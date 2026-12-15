import { useCallback, useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { supabase, callFunction, fmtDate, fmtDateTime, dueDate, dayNumber, cap, desiredTags, weekdayName, today } from '../lib.js'
import { Card, ColorBadge, StatusBadge, WarningBadge, ErrorText, Empty, PageHeader } from '../ui.jsx'
import { describe } from '../agent/AgentHome.jsx'
import { ReportView } from '../ReportView.jsx'
import { REG_QUESTIONS } from '../agent/Registration.jsx'
import { CommitmentView, Reasons } from '../agent/Commitment.jsx'
import { SEASONS, SEASON_LABEL } from '../lib.js'
import { ONBOARDING_ITEMS } from '../agent/onboarding.js'

export default function AdminAgent() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const [d, setD] = useState(null)
  const [err, setErr] = useState(null)
  const [cred, setCred] = useState(null)

  const load = useCallback(async () => {
    const [a, reqs, reports, events, queue, tl, reg, commits, calls, ag, evals, ivs] = await Promise.all([
      supabase.from('agent_overview').select('*').eq('id', id).single(),
      supabase.from('agent_requirements').select('*, requirements(*)').eq('agent_id', id),
      supabase.from('daily_reports').select('*').eq('agent_id', id).order('report_date', { ascending: false }).limit(60),
      supabase.from('standing_events').select('*').eq('agent_id', id).order('created_at', { ascending: false }),
      supabase.from('ghl_sync_queue').select('*').eq('agent_id', id).order('id', { ascending: false }).limit(10),
      supabase.rpc('agent_task_list', { p_agent_id: id }),
      supabase.from('agent_registrations').select('*').eq('agent_id', id).maybeSingle(),
      supabase.from('weekly_commitments').select('*').eq('agent_id', id).order('week_start', { ascending: false }).limit(12),
      supabase.from('recurring_tasks').select('id, title, weekdays, time_label').eq('is_call', true),
      supabase.from('agents').select('employment, dialing_ready').eq('id', id).single(),
      supabase.from('weekly_evaluations').select('*').eq('agent_id', id).order('week_start', { ascending: false }),
      supabase.from('formal_interventions').select('*').eq('agent_id', id).order('week_start', { ascending: false }),
    ])
    if (a.error) return setErr(a.error)
    const unlocked = Object.fromEntries((tl.data ?? []).filter((t) => t.kind === 'requirement').map((t) => [t.ref_id, t]))
    setD({ evals: evals.data ?? [], ivs: ivs.data ?? [], unlocked, reg: reg.data, commits: commits.data ?? [], calls: calls.data ?? [], agent: { ...a.data, ...ag.data }, reqs: (reqs.data ?? []).filter((r) => r.requirements.is_active).sort((x, y) => x.requirements.sort - y.requirements.sort || (x.requirements.due_day ?? 999) - (y.requirements.due_day ?? 999)), reports: reports.data ?? [], events: events.data ?? [], queue: queue.data ?? [] })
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
  async function resetDemo(scenario, label) {
    if (!window.confirm(`Reset this test agent to "${label}"? All of its answers, reports, commitments and evaluations are erased and replaced with sample data.`)) return
    const { error } = await supabase.rpc('admin_reset_demo', { p_agent_id: id, p_scenario: scenario })
    if (error) setErr(error); else load()
  }
  async function setAgentField(patch) {
    const { error } = await supabase.from('agents').update(patch).eq('id', id)
    if (error) setErr(error); else load()
  }
  async function correct(ev, color) {
    const note = window.prompt(`Document the reason for changing the week of ${fmtDate(ev.week_start)} to ${cap(color)} (required):`)
    if (!note?.trim()) return
    const { error } = await supabase.rpc('admin_correct_evaluation', { p_id: ev.id, p_color: color, p_note: note.trim() })
    if (error) setErr(error); else load()
  }
  async function resolveIntervention(iv) {
    const note = window.prompt('Record the outcome of the mentorship conversation (required):')
    if (!note?.trim()) return
    const { error } = await supabase.from('formal_interventions').update({ status: 'resolved', resolved_at: new Date().toISOString(),
      resolved_by: (await supabase.auth.getUser()).data.user.id, note: `${iv.note ? iv.note + '\n' : ''}Outcome: ${note.trim()}` }).eq('id', iv.id)
    if (error) setErr(error); else load()
  }
  async function login(action) {
    setErr(null); setCred(null)
    try {
      const res = await callFunction('admin-users', { action, agent_id: id })
      if (res.link) setCred(res)
      load()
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
      {params.get('new') && <p className="notice">Enrolled. {agent.full_name.split(' ')[0]} can now sign in at llg-probation-hub.vercel.app with {agent.email}: they'll get a sign-in link by email. No password needed.</p>}
      <ErrorText error={err} />

      {(d.ivs.some((v) => v.status === 'open')) && <div className="notice">
        <strong>Formal intervention required.</strong> {d.ivs.filter((v) => v.status === 'open').flatMap((v) => v.triggers).join('; ')}. A formal warning has been issued. Hold a mentorship conversation and record the outcome below. Release decisions remain with leadership.
      </div>}

      <div className="grid2">
        <Card title="Weekly standing">
          {!d.evals.length ? <Empty>Not evaluated yet. The first evaluation runs on the first Saturday after the agent's first full reporting week.</Empty> : (() => {
            const ev = d.evals[0]
            return (
              <div className="stack">
                <div><ColorBadge color={ev.color} /> <span className="muted small">Week of {fmtDate(ev.week_start)} · {SEASON_LABEL[ev.season]} · {ev.employment === 'full_time' ? 'Full-time' : 'Part-time'} · evaluated {fmtDateTime(ev.evaluated_at)}</span></div>
                <Reasons evaluation={ev} />
                {ev.corrected_at && <p className="small note">Corrected from {cap(ev.original_color)} on {fmtDateTime(ev.corrected_at)}: {ev.correction_note}</p>}
                <div><div className="muted small">Documented correction or exception</div><div className="row">
                  {['green', 'yellow', 'red'].map((c) => <button key={c} className={`seg c-${c}${ev.color === c ? ' on' : ''}`} disabled={ev.color === c} onClick={() => correct(ev, c)}>{cap(c)}</button>)}
                </div></div>
              </div>
            )
          })()}
        </Card>
        <Card title="Interventions and mentorship">
          {!d.ivs.length ? <Empty>No intervention triggers so far.</Empty> : <ul className="list">{d.ivs.map((v) => (
            <li key={v.id}><span><strong>Week of {fmtDate(v.week_start)}:</strong> {v.triggers.join('; ')}
              {v.note && <div className="small muted" style={{ whiteSpace: 'pre-line' }}>{v.note}</div>}</span>
              {v.status === 'open' ? <button className="sm primary" onClick={() => resolveIntervention(v)}>Record outcome</button> : <span className="muted small">Resolved {fmtDate(v.resolved_at)}</span>}</li>))}</ul>}
          <p className="muted small">Triggers: 2 consecutive Red weeks, 3 Red weeks in the program, 2 consecutive or 4 total missed Weekly Commitment Forms. Termination decisions stay with leadership.</p>
        </Card>
      </div>

      <Card title="Scoring history">
        {!d.evals.length ? <Empty>None yet.</Empty> : (
          <table>
            <thead><tr><th>Week of</th><th>Season</th><th>Standing</th><th>Standards</th><th>Commitment</th></tr></thead>
            <tbody>{d.evals.map((e) => (
              <tr key={e.id}>
                <td>{fmtDate(e.week_start)}</td>
                <td className="small">{SEASON_LABEL[e.season]}<div className="muted">{e.employment === 'full_time' ? 'Full-time' : 'Part-time'}</div></td>
                <td><ColorBadge color={e.color} small />{e.corrected_at && <div className="small muted">corrected from {cap(e.original_color)}</div>}</td>
                <td><Reasons evaluation={e} /></td>
                <td className="small">{e.commit_missed ? <span className="late">Missed ({e.commit_streak} in a row)</span> : 'On time'}</td>
              </tr>))}</tbody>
          </table>
        )}
      </Card>

      <div className="grid2">
        <Card title="Season">
          <div className="stack">
            <div><span className="season-pill">{SEASON_LABEL[agent.season]}</span> <span className="muted small">since {fmtDate(agent.season_started_on)} · Day {day} of {agent.program_days}</span></div>
            {agent.season_needs_review && <div className="notice"><div>{d.reg?.licensed ? 'Agent says they are already licensed.' : 'Agent\'s licensing answer differs from their season.'} Confirm the season or correct it.</div><div className="row"><button className="primary sm" onClick={confirmSeason}>Confirm {SEASON_LABEL[agent.season]}</button></div></div>}
            <div><div className="muted small">Move to season</div><div className="row">{SEASONS.map((s) => <button key={s} className={'sm' + (agent.season === s ? ' primary' : '')} disabled={agent.season === s} onClick={() => setSeason(s)}>{SEASON_LABEL[s]}</button>)}</div></div>
            <p className="muted small">Seasons advance automatically when the agent checks off Obtain State License and their third insurance contract. Changes are logged in the history below.</p>
            <div><div className="muted small">Dialing standard</div><div className="row">
              {[['part_time', 'Part-time (100/day, 500/week)'], ['full_time', 'Full-time (200/day, 1,000/week)']].map(([k, l]) => <button key={k} className={'sm' + (agent.employment === k ? ' primary' : '')} disabled={agent.employment === k} onClick={() => setAgentField({ employment: k })}>{l}</button>)}
            </div></div>
            <label className="check"><input type="checkbox" checked={!!agent.dialing_ready} onChange={(e) => setAgentField({ dialing_ready: e.target.checked })} /> Has leads and is authorized to dial (dialing standards apply in Training)</label>
            {agent.email.endsWith('@example.com') && <div><div className="muted small">Test agent: reset to a sample scenario</div><div className="row">
              {[['unlicensed', 'Day 1, unlicensed'], ['licensed', 'Day 1, licensed'], ['prelicensing_green', 'Prelicensing, meeting standards'], ['training_pt_green', 'Training part-time Green'], ['training_ft_yellow', 'Training full-time Yellow'], ['training_red', 'Training Red']].map(([k, l]) => <button key={k} className="sm" onClick={() => resetDemo(k, l)}>{l}</button>)}
            </div></div>}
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
        <Card title="Weekly commitments and reflections">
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
                <div className="muted small">Override current standing (reason required; the next Saturday evaluation replaces it)</div>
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
                  : <><p className="small muted">No formal warning. The weekly evaluation issues one automatically when an intervention trigger fires.</p><button className="danger-outline" onClick={() => standing({ p_warning: true }, 'Reason for the formal warning?')}>Issue warning</button></>}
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
              ? <div className="row"><span>Sign-in active (email link, no password)</span></div>
              : <div className="row"><span className="muted">Sign-in not set up</span><button className="primary" onClick={() => login('create_login')}>Enable sign-in</button></div>}
            <div className="row"><button onClick={() => login('sign_in_link')}>Copy a sign-in link</button><span className="muted small">For when the email doesn't arrive. Single use, expires in 1 hour.</span></div>
            {cred && <div className="notice"><div>Send this link to {cred.email} only. It signs them straight in:</div><input readOnly value={cred.link} onFocus={(e) => e.target.select()} /><div className="row"><button className="sm primary" onClick={() => navigator.clipboard?.writeText(cred.link)}>Copy link</button></div></div>}
            <div><div className="muted small">GHL contact ID</div>{agent.ghl_contact_id ?? <span className="muted">not linked yet</span>}</div>
            <div><div className="muted small">Tags GHL should have</div><div className="tags">{desiredTags(agent).map((t) => <code key={t}>{t}</code>)}</div></div>
            <div className="muted small">Latest queue item: {d.queue[0] ? `${d.queue[0].status} · ${d.queue[0].reason} · ${fmtDateTime(d.queue[0].created_at)}` : 'none'}</div>
          </div>
        </Card>
      </div>

      <OnboardingStatus agentId={id} />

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
  if (!f) return <p><button className="link" onClick={() => setF({ full_name: agent.full_name, email: agent.email, phone: agent.phone ?? '', start_date: agent.start_date, program_days: agent.program_days, upline: agent.upline ?? '', ghl_contact_id: agent.ghl_contact_id ?? '', mentor_daily_limit: agent.mentor_daily_limit ?? '', notes: agent.notes ?? '' })}>Edit agent details</button></p>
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
        <label>AI Mentor messages per day<input type="number" min="0" placeholder="Program default" value={f.mentor_daily_limit} onChange={set('mentor_daily_limit')} /></label>
        <label className="full">Notes<textarea value={f.notes} onChange={set('notes')} /></label>
        <ErrorText error={err} />
        <div className="row full"><button className="primary">Save</button><button type="button" onClick={() => setF(null)}>Cancel</button></div>
      </form>
    </Card>
  )
}

// "Let's Get You Started" completion. Separate from scoring, milestones and interventions.
function OnboardingStatus({ agentId }) {
  const [s, setS] = useState(null)
  const load = useCallback(async () => {
    const [a, done] = await Promise.all([
      supabase.from('agents').select('onboarding_checklist').eq('id', agentId).single(),
      supabase.from('agent_onboarding').select('item_key, completed_at').eq('agent_id', agentId),
    ])
    setS({ on: !!a.data?.onboarding_checklist, done: Object.fromEntries((done.data ?? []).map((r) => [r.item_key, r.completed_at])), error: a.error || done.error })
  }, [agentId])
  useEffect(() => { load() }, [load])
  if (!s) return null
  const items = ONBOARDING_ITEMS()
  const n = items.filter((i) => s.done[i.key]).length
  async function setOn(on) {
    const { error } = await supabase.from('agents').update({ onboarding_checklist: on }).eq('id', agentId)
    if (error) setS({ ...s, error }); else load()
  }
  return (
    <Card title={`Let’s Get You Started${s.on ? ` (${n} of ${items.length})` : ''}`}
      actions={<button className="sm" onClick={() => setOn(!s.on)}>{s.on ? 'Remove checklist' : 'Assign checklist'}</button>}>
      <ErrorText error={s.error} />
      {!s.on ? <Empty>Onboarding checklist not assigned.</Empty> : (
        <ul className="plain-list">
          {items.map((i) => <li key={i.key}>{s.done[i.key] ? '✓' : '○'} {i.title} <span className="muted small">{s.done[i.key] ? `· ${fmtDateTime(s.done[i.key])}` : '· open'}</span></li>)}
        </ul>
      )}
    </Card>
  )
}
