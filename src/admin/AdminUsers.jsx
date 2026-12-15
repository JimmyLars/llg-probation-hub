import { useCallback, useEffect, useState } from 'react'
import { supabase, callFunction, cap, fmtDate } from '../lib.js'
import { Card, ErrorText } from '../ui.jsx'

export default function AdminUsers() {
  const [rows, setRows] = useState([])
  const [me, setMe] = useState(null)
  const [err, setErr] = useState(null)
  const [cred, setCred] = useState(null)
  const [f, setF] = useState({ email: '', full_name: '' })

  const load = useCallback(async () => {
    const [{ data }, u] = await Promise.all([supabase.from('profiles').select('*').order('role').order('email'), supabase.auth.getUser()])
    setRows(data ?? []); setMe(u.data.user?.id)
  }, [])
  useEffect(() => { load() }, [load])

  async function act(body) {
    setErr(null)
    try { const r = await callFunction('admin-users', body); if (r.password) setCred({ email: r.email ?? body.email ?? rows.find((x) => x.id === body.user_id)?.email, password: r.password }); load() } catch (e) { setErr(e) }
  }

  return (
    <>
      <h1>Users</h1>
      <ErrorText error={err} />
      {cred && <div className="notice">Share with the user (shown once): <strong>{cred.email}</strong> · temporary password <code>{cred.password}</code></div>}
      <Card title="Add an administrator">
        <form className="row" onSubmit={(e) => { e.preventDefault(); act({ action: 'create_admin', ...f }); setF({ email: '', full_name: '' }) }}>
          <input placeholder="Full name" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
          <input type="email" placeholder="Email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <button className="primary">Create admin login</button>
        </form>
        <p className="small muted">Agents get their logins from their agent page, after enrollment.</p>
      </Card>
      <Card title="All accounts">
        <table>
          <thead><tr><th>Email</th><th>Name</th><th>Role</th><th>Created</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.email}</td><td>{r.full_name}</td><td>{cap(r.role)}</td><td>{fmtDate(r.created_at)}</td>
                <td className="row">
                  {r.id !== me && (r.role === 'admin'
                    ? <button className="sm" onClick={() => act({ action: 'set_role', user_id: r.id, role: 'none' })}>Remove admin</button>
                    : <button className="sm" onClick={() => window.confirm(`Make ${r.email} an administrator?`) && act({ action: 'set_role', user_id: r.id, role: 'admin' })}>Make admin</button>)}
                  {r.id !== me && r.role === 'admin' && <button className="sm" onClick={() => act({ action: 'reset_password', user_id: r.id })}>Reset password</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  )
}
