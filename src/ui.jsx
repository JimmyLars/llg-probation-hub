import { cap } from './lib.js'

export function ColorBadge({ color, small }) {
  if (!color) return null
  return <span className={`badge c-${color}${small ? ' sm' : ''}`}><i className="dot" />{cap(color)}</span>
}

const STANDING_LABEL = { green: 'On track', yellow: 'Needs attention', red: 'At risk' }
export function StandingBanner({ color, children, aside }) {
  return (
    <div className={`standing-banner sb-${color}`}>
      <div className="sb-main">
        <div className="sb-eyebrow">Current standing</div>
        <div className="sb-title"><span className="sb-color">{cap(color)}</span><span className="sb-label">{STANDING_LABEL[color]}</span></div>
        {children}
      </div>
      {aside && <div className="sb-aside">{aside}</div>}
    </div>
  )
}
export function StatusBadge({ status }) {
  return <span className={`badge s-${status}`}>{cap(status)}</span>
}
export function WarningBadge({ on }) {
  return on ? <span className="badge warn">Formal warning</span> : null
}
export function Progress({ value, max, label }) {
  const pct = max ? Math.min(100, Math.round((value / max) * 100)) : 0
  return (
    <div className="progress" title={label}>
      <div className="bar" style={{ width: pct + '%' }} />
      <span>{label ?? `${value} / ${max}`}</span>
    </div>
  )
}
export function Card({ title, actions, children, className = '' }) {
  return (
    <section className={'card ' + className}>
      {(title || actions) && (
        <header>
          <h3>{title}</h3>
          <div className="actions">{actions}</div>
        </header>
      )}
      {children}
    </section>
  )
}
export function Empty({ children }) {
  return <p className="muted empty">{children}</p>
}
export function ErrorText({ error }) {
  return error ? <p className="error">{String(error.message ?? error)}</p> : null
}
export function Stat({ label, value, tone }) {
  return (
    <div className={'stat' + (tone ? ' t-' + tone : '')}>
      <div className="v">{value}</div>
      <div className="l">{label}</div>
    </div>
  )
}
// TEMPORARY brand mark. Replace /public/logo.svg (and favicon.svg) with the official LLG logo.
export function Logo({ size }) {
  return <img src="/logo.svg" alt="Larsen Life Group" className={'logo' + (size ? ' logo-' + size : '')} />
}
export function Wordmark({ light, sub }) {
  return (
    <div className={'wordmark' + (light ? ' light' : '')}>
      <Logo />
      <div>
        <div className="wm-name">Larsen Life Group</div>
        {sub && <div className="wm-sub">{sub}</div>}
      </div>
    </div>
  )
}
export function PageHeader({ title, eyebrow, actions, children }) {
  return (
    <div className="page-header">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {children}
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  )
}
