import { useState } from 'react'
import { supabase } from './lib.js'
import { Card, ErrorText } from './ui.jsx'

export default function Account() {
  const [pw, setPw] = useState('')
  const [err, setErr] = useState(null)
  const [ok, setOk] = useState(false)
  async function save(e) {
    e.preventDefault(); setErr(null); setOk(false)
    const { error } = await supabase.auth.updateUser({ password: pw })
    if (error) setErr(error); else { setOk(true); setPw('') }
  }
  return (
    <>
      <h1>Account</h1>
      <Card title="Change password">
        <form onSubmit={save} className="stack narrow-form">
          <label>New password<input type="password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} required autoComplete="new-password" /></label>
          <ErrorText error={err} />
          {ok && <p className="ok">Password updated.</p>}
          <button className="primary">Save password</button>
        </form>
      </Card>
    </>
  )
}
