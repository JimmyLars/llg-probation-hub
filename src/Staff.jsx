import { STAFF } from './content.js'
import { PageHeader } from './ui.jsx'

export default function Staff() {
  return (
    <>
      <PageHeader eyebrow="LLG Staff" title="Your LLG team">
        <p className="muted">Questions about your program? Reach out to the right person below.</p>
      </PageHeader>
      <div className="staff-grid">
        {STAFF.map((p) => (
          <div key={p.name} className="card staff-card">
            {p.photo ? <img className="headshot" src={p.photo} alt={p.name} />
              : <div className="headshot placeholder" aria-label="Photo coming soon">{p.name.split(' ').map((w) => w[0]).join('')}</div>}
            <div className="staff-name">{p.name}</div>
            <div className="staff-title">{p.title}</div>
            {p.email ? <a className="staff-email" href={`mailto:${p.email}`}>{p.email}</a>
              : <span className="muted small">Email to be confirmed</span>}
          </div>
        ))}
      </div>
    </>
  )
}
