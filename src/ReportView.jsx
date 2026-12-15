// Read-only view of a daily report ("Tell Us About Your Day"), used by agents and admins.
const yn = (v) => (v === true ? 'Yes' : v === false ? 'No' : 'Not answered')

export function ReportView({ report }) {
  const a = report.answers ?? {}
  const t = a.training ?? {}, d = a.dialing ?? {}, ap = a.appointments ?? {}, s = a.skills ?? {}, r = a.reading ?? {}
  return (
    <dl className="report-view">
      <dt>Worked</dt><dd>{yn(a.work?.worked)}{a.course?.chapters ? ` · ${a.course.chapters} course chapters` : ''}</dd>
      <dt>Training</dt>
      <dd>
        {t.calls?.length ? t.calls.map((c, i) => (
          <div key={i} className="rv-call">
            <strong>{c.name === 'Other training' && c.title ? c.title : c.name}</strong>
            {c.speaker && <div>Speaker: {c.speaker}</div>}
            {c.learned && <div>Learned: {c.learned}</div>}
          </div>
        )) : 'No training calls'}
      </dd>
      <dt>Environment</dt><dd>2+ hours in the MACC Room or a breakout room: {yn(a.environment?.macc_2hrs)}</dd>
      <dt>Dialing</dt>
      <dd>{d.dialed ? <>{report.dials} dials · {report.contacts} contacts · {report.appointments_set} appointments set{d.in_macc != null && <div>Dialed from the MACC Room: {yn(d.in_macc)}</div>}{d.learned && <div>Learned: {d.learned}</div>}</> : yn(d.dialed) === 'No' ? 'No dials' : 'Not answered'}</dd>
      <dt>Appointments</dt>
      <dd>{ap.ran ? <>{ap.count ? `${ap.count} run` : 'Ran appointments'}{ap.how && <div>How they went: {ap.how}</div>}</> : yn(ap.ran) === 'No' ? 'None run' : 'Not answered'}</dd>
      <dt>Skillset development</dt>
      <dd>{s.practiced?.length ? <>{s.practiced.join(', ')}{s.description && <div>Practice: {s.description}</div>}</> : 'None'}</dd>
      <dt>Reading</dt>
      <dd>{r.reading ? <>{r.what || 'Yes'}{r.learned && <div>Learned: {r.learned}</div>}</> : yn(r.reading)}</dd>
      <dt>Mentorship</dt><dd>Texted mentor: {yn(a.mentorship?.texted)}</dd>
    </dl>
  )
}
