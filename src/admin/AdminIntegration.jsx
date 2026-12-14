import { useCallback, useEffect, useState } from 'react'
import { supabase, callFunction, fmtDateTime } from '../lib.js'
import { Card, ErrorText, Empty } from '../ui.jsx'

export default function AdminIntegration() {
  const [queue, setQueue] = useState([])
  const [enabled, setEnabled] = useState(false)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [filter, setFilter] = useState('pending')

  const load = useCallback(async () => {
    let q = supabase.from('ghl_sync_queue').select('*, agents(full_name, email, ghl_contact_id)').order('id', { ascending: false }).limit(100)
    if (filter) q = q.eq('status', filter)
    const [rows, s] = await Promise.all([q, supabase.from('settings').select('value').eq('key', 'ghl_sync_enabled').maybeSingle()])
    setQueue(rows.data ?? []); setEnabled(s.data?.value === true)
  }, [filter])
  useEffect(() => { load() }, [load])

  async function run(reconcile) {
    setBusy(true); setErr(null)
    try { setResult(await callFunction('ghl-sync', { dry_run: true, reconcile })); load() } catch (e) { setErr(e) } finally { setBusy(false) }
  }

  return (
    <>
      <h1>GoHighLevel integration</h1>
      <div className="notice">
        <strong>Live sync: {enabled ? 'enabled in settings' : 'disconnected'}.</strong> The app records every tag change GHL should receive in the queue below, but sends nothing to GHL.
        Going live needs the GHL Private Integration token and Location ID stored as server secrets, plus explicit authorization from Jim.
      </div>
      <ErrorText error={err} />
      <div className="grid2">
        <Card title="Contract (app → GHL, one way)">
          <table className="small">
            <thead><tr><th>State in app</th><th>Tags GHL should have</th></tr></thead>
            <tbody>
              <tr><td>Active + Green / Yellow / Red</td><td>Probation - Active + exactly one of Probation - Green / Yellow / Red</td></tr>
              <tr><td>Formal warning (active only)</td><td>+ Probation - Warning (independent of color)</td></tr>
              <tr><td>Graduated</td><td>Probation - Graduated only</td></tr>
              <tr><td>Released</td><td>Probation - Released only</td></tr>
            </tbody>
          </table>
          <p className="small muted">Each sync sends the full desired set: add the tags that should be present, remove the other probation tags. Safe to repeat. GHL workflows may trigger on these tags but must never set them.</p>
        </Card>
        <Card title="Test the boundary">
          <p className="small">A dry run shows the exact GHL API requests the app would send for every pending item. Nothing leaves the app.</p>
          <div className="row">
            <button className="primary" disabled={busy} onClick={() => run(false)}>Dry run pending</button>
            <button disabled={busy} onClick={() => run(true)}>Re-queue all agents + dry run</button>
          </div>
          {result && (
            <details open className="small">
              <summary>{result.live ? 'LIVE' : 'Dry run'}: {result.processed} item(s) · env flag {String(result.env_enabled)} · setting {String(result.sync_enabled_setting)} · secrets {result.secrets_present ? 'present' : 'missing'}</summary>
              <pre>{JSON.stringify(result.results, null, 2)}</pre>
            </details>
          )}
        </Card>
      </div>
      <Card title="Sync queue" actions={
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="pending">Pending</option><option value="sent">Sent</option><option value="failed">Failed</option><option value="superseded">Superseded</option><option value="">All</option>
        </select>}>
        {!queue.length ? <Empty>Nothing here.</Empty> : (
          <table className="small">
            <thead><tr><th>#</th><th>Agent</th><th>Reason</th><th>Add</th><th>Remove</th><th>Status</th><th>Queued</th></tr></thead>
            <tbody>
              {queue.map((q) => (
                <tr key={q.id}>
                  <td>{q.id}</td><td>{q.agents?.full_name}<div className="muted">{q.agents?.ghl_contact_id ?? 'no contact id'}</div></td><td>{q.reason}</td>
                  <td>{q.add_tags.map((t) => <div key={t}><code>{t}</code></div>)}</td>
                  <td className="muted">{q.remove_tags.join(', ')}</td>
                  <td>{q.status}{q.last_error && <div className="late">{q.last_error}</div>}</td>
                  <td>{fmtDateTime(q.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}
