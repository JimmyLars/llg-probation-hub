import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib.js'

// "Let's Get You Started" checklist. Separate from weekly scoring, milestones and interventions.
export const ANNOUNCE_NUMBER = '540-340-6938'
export const BOOKS = [
  { key: 'selling-security', title: 'Selling Security', author: 'Jim Larsen', url: 'https://www.amazon.com/clp/B0G7SS3GXZ', cover: '/books/selling-security.jpg' },
  { key: 'fanatical-prospecting', title: 'Fanatical Prospecting', author: 'Jeb Blount', url: 'https://www.amazon.com/clp/1119144752' },
  { key: 'go-for-no', title: 'Go for No!', author: 'Richard Fenton and Andrea Waltz', url: 'https://www.amazon.com/clp/0966398130' },
]
export const ONBOARDING_ITEMS = (cfg = {}) => [
  { key: 'save_number', title: 'Save our number', body: `Save ${ANNOUNCE_NUMBER} in your phone. We use it for agency-wide announcements.`, copy: ANNOUNCE_NUMBER },
  { key: 'join_slack', title: 'Join our Slack', body: 'Join the Larsen Life Group Slack workspace.', url: 'https://larsenlifegroup.slack.com/join/shared_invite/zt-3qvfv6w2d-jTvVs1mYkmvDAlqjpGwNkA#/shared-invite/email', cta: 'Join Slack' },
  { key: 'headshot', title: 'Submit your headshot', body: 'Send us a picture for leaderboards and promotions.', url: 'https://form.jotform.com/241263652915053', cta: 'Submit headshot' },
  { key: 'masterclass', title: 'Attend a New Agent Masterclass', body: 'Wednesday at 6 PM Eastern in the MACC Room. Find it on the Training Call Schedule in Resources.', url: 'https://www.larsenlifegroup.com/callschedule', cta: 'Training Call Schedule' },
  { key: 'schedule', title: 'Master your schedule', body: 'You can’t master sales until you’ve mastered your schedule.', url: cfg.mastery_url || 'https://www.larsenlifegroup.com/mastery', cta: 'Start here' },
  { key: 'book', title: 'Get a book that will help', body: 'Choose at least one.', books: true },
]

export function useOnboarding() {
  const [s, setS] = useState({ loading: true })
  const load = useCallback(async () => {
    const { data: ag } = await supabase.from('agent_overview').select('id').maybeSingle()
    if (!ag) return setS({ loading: false, assigned: false })
    const [a, done, cfg] = await Promise.all([
      supabase.from('agents').select('onboarding_checklist').eq('id', ag.id).maybeSingle(),
      supabase.from('agent_onboarding').select('item_key').eq('agent_id', ag.id),
      supabase.from('settings').select('value').eq('key', 'onboarding').maybeSingle(),
    ])
    const items = ONBOARDING_ITEMS(cfg.data?.value ?? {})
    const doneKeys = new Set((done.data ?? []).map((r) => r.item_key))
    setS({ loading: false, agentId: ag.id, assigned: !!a.data?.onboarding_checklist, items, done: doneKeys, error: a.error || done.error })
  }, [])
  useEffect(() => { load() }, [load])
  const toggle = async (key) => {
    const on = !s.done.has(key)
    const q = supabase.from('agent_onboarding')
    const { error } = on ? await q.insert({ agent_id: s.agentId, item_key: key }) : await q.delete().match({ agent_id: s.agentId, item_key: key })
    if (error) setS((x) => ({ ...x, error })); else await load()
  }
  return { ...s, reload: load, toggle }
}
