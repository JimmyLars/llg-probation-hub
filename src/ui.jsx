import { cap } from './lib.js'

export function ColorBadge({ color, small }) {
  if (!color) return null
  return <span className={`badge c-${color}${small ? ' sm' : ''}`}>{cap(color)}</span>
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
export function Logo() {
  // Placeholder brand mark; replace /public/logo.svg with the real LLG logo.
  return <img src="/logo.svg" alt="Larsen Life Group" className="logo" />
}
