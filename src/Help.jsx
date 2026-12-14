import { HELP } from './content.js'
import { PageHeader } from './ui.jsx'

export default function Help() {
  return (
    <>
      <PageHeader eyebrow="HELP" title="Get help">
        <p className="muted">Stuck on a script, an objection or a next step? Ask the AI Mentor first. Need a person? We're here too.</p>
      </PageHeader>
      <div className="help-grid">
        <div className="card help-card help-ai">
          <div className="help-kicker">AI Mentor</div>
          <h2>AskJimLarsen</h2>
          <p>Jim's AI Mentor in ChatGPT. Ask it anything about setting, locking down and closing appointments, field underwriting, or your daily activity.</p>
          {HELP.askJimUrl
            ? <a className="button primary lg" href={HELP.askJimUrl} target="_blank" rel="noreferrer">Open AskJimLarsen</a>
            : <><button className="primary lg" disabled>Link coming soon</button><p className="muted small">The AI Mentor link is being finalized. Until then, use human support below.</p></>}
        </div>
        <div className="card help-card">
          <div className="help-kicker">Human support</div>
          <h2>Talk to the LLG team</h2>
          <p>For account issues, program questions or anything the AI Mentor can't answer.</p>
          <a className="button lg" href={HELP.humanSupportUrl} target="_blank" rel="noreferrer">Check Out the Help Page</a>
        </div>
      </div>
    </>
  )
}
