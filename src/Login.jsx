import { useState } from 'react'
import { supabase, BRAND } from './lib.js'
import { Logo, ErrorText } from './ui.jsx'

export default function Login() {
  const [mode, setMode] = useState('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [err, setErr] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault(); setErr(null); setMsg(null); setBusy(true)
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: window.location.origin } })
        if (error) throw error
        if (!data.session) setMsg('Check your email to confirm your account, then sign in.')
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/account' })
        if (error) throw error
        setMsg('If that email has an account, a reset link is on its way. Agents can also ask an administrator for a new temporary password.')
      }
    } catch (e) { setErr(e) } finally { setBusy(false) }
  }

  return (
    <div className="center login">
      <form className="card narrow" onSubmit={submit}>
        <Logo />
        <h2>{BRAND.program}</h2>
        <p className="muted">{BRAND.org}</p>
        {mode === 'signup' && <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>}
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
        {mode !== 'reset' && <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} /></label>}
        <ErrorText error={err} />
        {msg && <p className="ok">{msg}</p>}
        <button className="primary" disabled={busy}>{mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}</button>
        <div className="row spread small">
          {mode !== 'signin' && <button type="button" className="link" onClick={() => setMode('signin')}>Back to sign in</button>}
          {mode === 'signin' && <button type="button" className="link" onClick={() => setMode('reset')}>Forgot password?</button>}
        </div>
        <p className="muted small">Access is by invitation. Your administrator gives you a temporary password after enrolling you.</p>
      </form>
    </div>
  )
}
