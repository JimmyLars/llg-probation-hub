import { useState } from 'react'
import { supabase, BRAND } from './lib.js'
import { Wordmark, ErrorText } from './ui.jsx'

const NOT_ENROLLED = /signups? not allowed|user not found/i

// Agents sign in with an emailed link (or the code in the same email); no passwords. Administrators keep password sign-in.
export default function Login() {
  const [mode, setMode] = useState(() => /[?&]setup/.test(window.location.search) ? 'setup' : 'link')   // link | sent | admin | reset | setup
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [resetSent, setResetSent] = useState(false)
  const [err, setErr] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const go = (m) => { setMode(m); setErr(null); setMsg(null); setResetSent(false); setCode('') }

  async function submit(e) {
    e.preventDefault(); setErr(null); setMsg(null); setBusy(true)
    try {
      if (mode === 'link') {
        const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false, emailRedirectTo: window.location.origin } })
        if (error) throw NOT_ENROLLED.test(error.message) ? new Error('We couldn\u2019t find an enrollment for that email. Use the email your LLG administrator enrolled, or contact them.') : error
        setMode('sent')
      } else if (mode === 'sent') {
        const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ''), type: 'email' })
        if (error) throw new Error('That code didn\u2019t work or has expired. Request a new link.')
      } else if (mode === 'admin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else if (mode === 'setup') {
        const token = code.replace(/\s/g, '')
        let { error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: 'invite' })
        if (error) ({ error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: 'email' }))
        if (error) throw new Error('That code didn\u2019t work or has expired. Use \u201cForgot password?\u201d on Administrator sign-in to get a new code.')
        const { error: e2 } = await supabase.auth.updateUser({ password })
        if (e2) throw e2
        window.history.replaceState(null, '', '/')
      } else {
        if (!resetSent) {
          const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/account' })
          if (error) throw error
          setResetSent(true); setMsg('If that administrator email has an account, a reset code is on its way.')
        } else {
          const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ''), type: 'recovery' })
          if (error) throw new Error('That code didn\u2019t work or has expired.')
          const { error: e2 } = await supabase.auth.updateUser({ password })
          if (e2) throw e2
        }
      }
    } catch (e) { setErr(e) } finally { setBusy(false) }
  }

  return (
    <div className="login">
      <section className="login-brand">
        <div className="lb-top"><Wordmark light size="lg" /></div>
        <div className="lb-copy">
          <div className="lb-rule" />
          <h1>{BRAND.program}</h1>
          <p>Your first 100 days, step by step: Prelicensing, Onboarding and Training, with every task and deadline in one place.</p>
          <ul className="lb-legend">
            <li><i className="dot g" />Green: on track</li>
            <li><i className="dot y" />Yellow: needs attention</li>
            <li><i className="dot r" />Red: at risk</li>
          </ul>
        </div>
        <div className="lb-foot">Secure access for LLG agents and leadership</div>
      </section>
      <section className="login-form">
      <form className="card narrow" onSubmit={submit}>
        {mode === 'link' && <>
          <h2>Sign in</h2>
          <p className="muted">Enter the email your LLG administrator enrolled. We'll email you a one-time sign-in code. No password needed.</p>
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" autoFocus /></label>
          <ErrorText error={err} />
          <button className="primary" disabled={busy}>{busy ? 'Sending…' : 'Email me a sign-in code'}</button>
          <p className="muted small">You'll stay signed in on this device.</p>
        </>}
        {mode === 'sent' && <>
          <h2>Check your email</h2>
          <p className="muted">We emailed a sign-in code to <strong>{email}</strong>. Enter it below. It works once and expires in one hour.</p>
          <label>Sign-in code<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code" autoFocus /></label>
          <ErrorText error={err} />
          <button className="primary" disabled={busy || code.replace(/\s/g, '').length < 6}>Sign in</button>
          <div className="row spread small">
            <button type="button" className="link" onClick={() => go('link')}>Use a different email</button>
            <button type="button" className="link" onClick={() => { setCode(''); go('link') }}>Send a new code</button>
          </div>
          <p className="muted small">Nothing arrived? Check spam, wait a minute and send a new code, or ask your administrator for a sign-in link.</p>
        </>}
        {(mode === 'admin' || mode === 'reset') && <>
          <h2>{mode === 'reset' ? 'Reset administrator password' : 'Administrator sign-in'}</h2>
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
          {mode === 'admin' && <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="current-password" /></label>}
          {mode === 'reset' && resetSent && <>
            <label>Reset code<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required /></label>
            <label>New password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" /></label>
          </>}
          <ErrorText error={err} />
          {msg && <p className="ok">{msg}</p>}
          <button className="primary" disabled={busy}>{mode === 'admin' ? 'Sign in' : resetSent ? 'Set new password' : 'Email me a reset code'}</button>
          <div className="row spread small">
            <button type="button" className="link" onClick={() => go('link')}>Agent sign-in</button>
            {mode === 'admin' ? <button type="button" className="link" onClick={() => go('reset')}>Forgot password?</button> : <button type="button" className="link" onClick={() => go('admin')}>Back</button>}
          </div>
          {mode === 'admin' && <p className="small"><button type="button" className="link" onClick={() => go('setup')}>New administrator? Set up your account</button></p>}
        </>}
        {mode === 'setup' && <>
          <h2>Set up your administrator account</h2>
          <p className="muted small">Enter your email, the 6-digit code from your setup email, and choose a password.</p>
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
          <label>Setup code<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required /></label>
          <label>Choose a password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" /></label>
          <ErrorText error={err} />
          <button className="primary" disabled={busy}>Set password and sign in</button>
          <div className="row spread small">
            <button type="button" className="link" onClick={() => go('admin')}>Administrator sign-in</button>
            <button type="button" className="link" onClick={() => go('reset')}>Need a new code?</button>
          </div>
        </>}
        {mode === 'link' && <p className="small login-admin"><button type="button" className="link" onClick={() => go('admin')}>Administrator sign-in</button></p>}
      </form>
      </section>
    </div>
  )
}
