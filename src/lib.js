import { createClient } from '@supabase/supabase-js'
import config from './config.js'

export const supabase = createClient(config.supabaseUrl, config.supabaseKey)
export const configured = !!config.supabaseUrl && !config.supabaseUrl.includes('YOUR_')

export const BRAND = {
  org: 'Larsen Life Group',
  program: '100 Days to Success',
}

export const COLORS = ['green', 'yellow', 'red']
export const STATUSES = ['active', 'graduated', 'released']
export const CATEGORIES = ['training', 'licensing', 'contracting', 'fast_start', 'activity', 'compliance', 'milestone']
export const SEASONS = ['prelicensing', 'onboarding', 'training']
export const SEASON_LABEL = { prelicensing: 'Prelicensing', onboarding: 'Onboarding', training: 'Training', enrollment: 'All agents upon enrollment', all: 'All seasons' }
// Monday (YYYY-MM-DD) of the week containing date d
export const mondayOf = (d) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toLocaleDateString('en-CA') }
export const RESOURCE_CATEGORIES = ['Onboarding', 'Training calls', 'Scheduling', 'Branding', 'Documentation']

// Mirrors public.ghl_desired_tags in the database (the contract with GHL).
export const ALL_TAGS = ['Probation - Active', 'Probation - Green', 'Probation - Yellow', 'Probation - Red',
  'Probation - Warning', 'Probation - Graduated', 'Probation - Released']
export function desiredTags(a) {
  if (a.status === 'graduated') return ['Probation - Graduated']
  if (a.status === 'released') return ['Probation - Released']
  const t = ['Probation - Active', 'Probation - ' + cap(a.color)]
  if (a.warning) t.push('Probation - Warning')
  return t
}

export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '')
export const fmtDate = (d) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '')
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
// LLG runs on Eastern time: "today" for tasks and reports is the Eastern date.
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
export const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000)
export const weekdayName = (d) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })

export function dayNumber(agent) {
  const start = new Date(agent.start_date + 'T00:00:00')
  const now = new Date(today() + 'T00:00:00')
  const d = Math.floor((now - start) / 86400000) + 1
  return Math.max(0, Math.min(d, agent.program_days || 100))
}
export function dueDate(agent, dueDay) {
  const d = new Date(agent.start_date + 'T12:00:00')
  d.setDate(d.getDate() + dueDay - 1)
  return d.toLocaleDateString('en-CA')
}
export function weekStart() {
  const d = new Date(); d.setDate(d.getDate() - 6)
  return d.toLocaleDateString('en-CA')
}

export async function callFunction(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (error) {
    let msg = error.message
    try { const j = await error.context.json(); msg = j.error || msg } catch { /* ignore */ }
    throw new Error(msg)
  }
  return data
}

// Weekly accountability cycle. Reporting window for the week starting Monday m: Saturday (m-2) through Friday (m+4).
export const addDays = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA') }
export const currentMonday = () => mondayOf(addDays(today(), 2))        // Sat/Sun belong to the coming week
export const lastCompletedMonday = () => mondayOf(addDays(today(), -5))
export const windowDays = (m) => [-2, -1, 0, 1, 2, 3, 4].map((n) => addDays(m, n))
export const shortDay = (d) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
export const dialStandard = (employment) => employment === 'full_time'
  ? { daily: 200, weekly: 1000, label: 'Full-time: 200+ dials on each of 5 dialing days (1,000+ per week)' }
  : { daily: 100, weekly: 500, label: 'Part-time: 100+ dials on each of 5 dialing days (500+ per week)' }
