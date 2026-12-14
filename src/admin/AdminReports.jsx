import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, today, weekdayName } from '../lib.js'
import { Card, Empty, ErrorText, PageHeader } from '../ui.jsx'
import { ReportView } from '../ReportView.jsx'

// All agents' "Tell Us About Your Day" reports, newest first.
export default function AdminReports() {
  const [date, setDate] = useState('')
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    let q = supabase.from('daily_reports').select('*, agents(full_name)').order('report_date', { ascending: false }).order('submitted_at', { ascending: false }).limit(100)
    if (date) q = q.eq('report_date', date)
    q.then(({ data, error }) => { setErr(error); setRows(data ?? []) })
  }, [date])
  return (
    <>
      <PageHeader eyebrow="Admin Portal" title="Daily reports">
        <p className="muted">Full answers from each agent's daily report. Production numbers are for mentorship only.</p>
      </PageHeader>
      <ErrorText error={err} />
      <Card>
        <div className="filters">
          <label className="inline">Date <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
          {date && <button className="sm" onClick={() => setDate('')}>Show all</button>}
        </div>
        {!rows ? <p className="muted">Loading…</p> : !rows.length ? <Empty>No reports{date ? ' for this date' : ''} yet.</Empty> : rows.map((r) => (
          <details key={r.id} className="report-item">
            <summary><strong>{r.agents?.full_name ?? 'Agent'}</strong> <span className="muted small">· {weekdayName(r.report_date)} · {r.dials} dials · {r.contacts} contacts · {r.appointments_set} appts set</span></summary>
            <ReportView report={r} />
            <p className="small"><Link to={`/agents/${r.agent_id}`}>Open agent record</Link></p>
          </details>
        ))}
      </Card>
    </>
  )
}
