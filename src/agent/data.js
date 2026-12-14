import { useCallback, useEffect, useState } from 'react'
import { supabase, weekStart } from '../lib.js'

// Loads everything the Agent Portal needs for the signed-in agent (RLS limits rows to their own).
export function useAgentData() {
  const [state, setState] = useState({ loading: true })
  const load = useCallback(async () => {
    const { data: agent, error } = await supabase.from('agent_overview').select('*').maybeSingle()
    if (error || !agent) return setState({ loading: false, error: error ?? new Error('No enrollment found.') })
    const [reqs, types, logs, events] = await Promise.all([
      supabase.from('agent_requirements').select('*, requirements(*)').eq('agent_id', agent.id),
      supabase.from('activity_types').select('*').order('sort'),
      supabase.from('activity_logs').select('*').eq('agent_id', agent.id).order('activity_date', { ascending: false }).order('created_at', { ascending: false }).limit(200),
      supabase.from('standing_events').select('*').eq('agent_id', agent.id).order('created_at', { ascending: false }).limit(20),
    ])
    const requirements = (reqs.data ?? []).sort((a, b) => a.requirements.due_day - b.requirements.due_day || a.requirements.sort - b.requirements.sort)
    setState({ loading: false, agent, requirements, types: types.data ?? [], logs: logs.data ?? [], events: events.data ?? [] })
  }, [])
  useEffect(() => { load() }, [load])
  return { ...state, reload: load }
}

export function weekTotals(types, logs) {
  const since = weekStart()
  return types.map((t) => ({ ...t, done: logs.filter((l) => l.activity_type === t.key && l.activity_date >= since).reduce((s, l) => s + Number(l.quantity), 0) }))
}
