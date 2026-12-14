import { useCallback, useEffect, useState } from 'react'
import { supabase, today, mondayOf } from '../lib.js'

// Loads the signed-in agent (RLS limits rows to their own) and their tasks due today or earlier.
export function useAgentData() {
  const [state, setState] = useState({ loading: true })
  const load = useCallback(async () => {
    const { data: agent, error } = await supabase.from('agent_overview').select('*').maybeSingle()
    if (error || !agent) return setState({ loading: false, error: error ?? new Error('No enrollment found.') })
    const { data: tasks, error: e2 } = await supabase.rpc('agent_task_list', { p_agent_id: agent.id })
    if (e2) return setState({ loading: false, error: e2 })
    setState({ loading: false, agent, tasks: tasks ?? [] })
  }, [])
  useEffect(() => { load() }, [load])
  return { ...state, reload: load }
}

// "11:00 AM ET" -> minutes after midnight, for ordering today's list by time.
const mins = (t) => { const m = /(\d+):(\d+)\s*(AM|PM)/i.exec(t ?? ''); return m ? ((+m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0)) * 60 + +m[2] : 9999 }

export function splitTasks(tasks) {
  const t = today()
  const byDue = (a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || Number(b.mandatory) - Number(a.mandatory) || a.title.localeCompare(b.title)
  const open = tasks.filter((x) => !x.done)
  const pastDue = open.filter((x) => x.mandatory && x.due_date && x.due_date < t).sort(byDue)
  const dueToday = open.filter((x) => x.due_date === t).sort((a, b) => mins(a.time_label) - mins(b.time_label) || a.title.localeCompare(b.title))
  const upcoming = open.filter((x) => x.kind !== 'recurring' && (!x.due_date || x.due_date > t)).sort(byDue)
  const doneToday = tasks.filter((x) => x.done && (x.due_date === t || (x.kind === 'requirement' && x.status === 'submitted') || (x.kind === 'weekly' && x.due_date >= mondayOf(t))))
  return { pastDue, dueToday, upcoming, doneToday }
}

// Completing a task: one-time requirements are submitted for admin review; recurring tasks are checked off for that date.
export async function setTaskDone(task, agentId, done, note) {
  if (task.kind === 'requirement') return supabase.rpc('agent_set_requirement', { p_id: task.ref_id, p_done: done, p_note: note ?? null })
  // Weekly tasks are logged once per day; recurring tasks are checked off for their date.
  const date = task.kind === 'weekly' ? today() : task.due_date
  if (done) return supabase.from('task_completions').insert({ agent_id: agentId, recurring_task_id: task.ref_id, task_date: date })
  return supabase.from('task_completions').delete().match({ agent_id: agentId, recurring_task_id: task.ref_id, task_date: date })
}
