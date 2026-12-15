import { useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, NavLink, Navigate, useNavigate } from 'react-router-dom'
import { supabase, configured, BRAND } from './lib.js'
import { Wordmark, ErrorText } from './ui.jsx'
import Login from './Login.jsx'
import AgentHome from './agent/AgentHome.jsx'
import AgentActivity from './agent/AgentActivity.jsx'
import Resources from './Resources.jsx'
import Account from './Account.jsx'
import Staff from './Staff.jsx'
import Registration from './agent/Registration.jsx'
import Commitment from './agent/Commitment.jsx'
import Help from './Help.jsx'
import GetStarted from './agent/GetStarted.jsx'
import AdminDashboard from './admin/AdminDashboard.jsx'
import AdminAgent from './admin/AdminAgent.jsx'
import AdminEnroll from './admin/AdminEnroll.jsx'
import AdminProgram from './admin/AdminProgram.jsx'
import AdminResources from './admin/AdminResources.jsx'
import AdminIntegration from './admin/AdminIntegration.jsx'
import AdminUsers from './admin/AdminUsers.jsx'
import AdminReports from './admin/AdminReports.jsx'

export default function App() {
  const [session, setSession] = useState(undefined)
  const [profile, setProfile] = useState(null)
  const [err, setErr] = useState(null)
  const [needsReg, setNeedsReg] = useState(false)

  useEffect(() => {
    if (!configured) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) { setProfile(null); return }
    supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle()
      .then(async ({ data, error }) => {
        if (error) setErr(error)
        if (data?.role === 'agent') {
          // First login: the registration questionnaire comes before anything else.
          const { data: ag } = await supabase.from('agent_overview').select('registered, status').maybeSingle()
          setNeedsReg(!!ag && ag.status === 'active' && !ag.registered)
        }
        setProfile(data ?? { role: 'none', email: session.user.email })
      })
  }, [session])

  if (!configured) return <div className="center"><div className="card narrow"><Wordmark /><h2>{BRAND.program}</h2><p>The app is not connected to its database yet.</p></div></div>
  if (session === undefined || (session && !profile)) return <div className="center muted">Loading…</div>
  if (!session) return <Login />

  return (
    <BrowserRouter>
      <Shell profile={profile}>
        <ErrorText error={err} />
        {profile.role === 'admin' ? (
          <Routes>
            <Route path="/" element={<AdminDashboard />} />
            <Route path="/agents/new" element={<AdminEnroll />} />
            <Route path="/agents/:id" element={<AdminAgent />} />
            <Route path="/reports" element={<AdminReports />} />
            <Route path="/program" element={<AdminProgram />} />
            <Route path="/resources" element={<AdminResources />} />
            <Route path="/integration" element={<AdminIntegration />} />
            <Route path="/users" element={<AdminUsers />} />
            <Route path="/account" element={<Account />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        ) : profile.role === 'agent' && needsReg ? (
          <RegGate onDone={() => setNeedsReg(false)} />
        ) : profile.role === 'agent' ? (
          <Routes>
            <Route path="/" element={<AgentHome />} />
            <Route path="/activity" element={<AgentActivity />} />
            <Route path="/resources" element={<Resources />} />
            <Route path="/staff" element={<Staff />} />
            <Route path="/register" element={<Registration />} />
            <Route path="/commit" element={<Commitment />} />
            <Route path="/help" element={<Help />} />
            <Route path="/start" element={<GetStarted />} />
            <Route path="/account" element={<Account agent />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        ) : (
          <div className="card narrow">
            <h2>You're signed in, but not enrolled yet</h2>
            <p>Your account ({profile.email}) isn't linked to a 100 Days to Success enrollment. Ask your LLG administrator to enroll you with this exact email address, then sign in again.</p>
          </div>
        )}
      </Shell>
    </BrowserRouter>
  )
}

function Shell({ profile, children }) {
  const nav = useNavigate()
  const links = profile.role === 'admin'
    ? [['/', 'Agents'], ['/agents/new', 'Enroll agent'], ['/reports', 'Daily reports'], ['/program', 'Program'], ['/resources', 'Resources'], ['/integration', 'GHL integration'], ['/users', 'Users']]
    : profile.role === 'agent'
      ? [['/', 'My Dashboard'], ['/activity', 'Activity Tracker'], ['/resources', 'Resources'], ['/staff', 'LLG Staff'], ['/help', 'HELP', 'nav-help']]
      : []
  return (
    <div className="shell">
      <aside>
        <Wordmark light sub={BRAND.program} />
        <div className="portal-label">{profile.role === 'admin' ? 'Admin Portal' : profile.role === 'agent' ? 'Agent Portal' : ''}</div>
        <nav>{links.map(([to, label, cls]) => <NavLink key={to} to={to} end className={({ isActive }) => [cls, isActive && 'active'].filter(Boolean).join(' ')}>{label}</NavLink>)}</nav>
        <div className="me">
          <NavLink to="/account">{profile.full_name || profile.email}</NavLink>
          <button className="link" onClick={async () => { await supabase.auth.signOut(); nav('/') }}>Sign out</button>
        </div>
      </aside>
      <main>{children}</main>
    </div>
  )
}

// After the first-login questionnaire, agents go to "Let's Get You Started" (it sends them home if not assigned).
function RegGate({ onDone }) {
  const nav = useNavigate()
  return <Registration required onDone={() => { onDone(); nav('/start', { replace: true }) }} />
}
