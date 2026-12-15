# 100 Days to Success Hub: accepted production baseline (2026-12-15)

Accepted by the COO for initial operational use on 2026-12-15. Future development is driven by real staff and agent usage.

## Hosting
- App: https://llg-probation-hub.vercel.app (Vercel). Deploys automatically when code is pushed to `main` of JimmyLars/llg-probation-hub.
- Database, auth and functions: Supabase project `llg-probation-hub` (ref fyhclstxrxmzxsmbqjxh).
- Auth email: Resend through Supabase custom SMTP, sent from no-reply@notifications.larsenlifegroup.com ("Larsen Life Group"). Branded templates are in `supabase/email-templates/`: magic-link (agent sign-in code), reset-password (admin reset code) and invite-admin (admin setup code).

## Access
- Sign-up is by invitation only.
- **Agents**:
  - Agents are enrolled by an admin (first name, last name, email, optional onboarding checklist).
  - They sign in with a 6-digit email code and have no password. Sessions persist.
- **Admins**:
  - Admins sign in with email and password.
  - New admins are added under Users with "Send setup email". They set their own password with the emailed code.
  - A forgotten password is reset with an emailed code.
- Admins have full access: enrollment, agent records, daily reports, weekly commitments, scoring and interventions, program requirements and settings.

## Agent experience
- **First sign-in**: the registration questionnaire, then the optional "Let's Get You Started" checklist (6 items).
- **Tabs**: My Dashboard, Activity Tracker, Resources, LLG Staff, HELP (human support plus the AskJimLarsen AI Mentor, 20 messages per agent per day).
- **Dashboard**: season track, weekly standing with reasons, Daily Activity Tracker and Weekly Commitment Form, this week's progress, today's plan, open onboarding items and foundational milestones.

## Program and scoring
- **Program**: 100 days in three seasons: Prelicensing, Onboarding and Training.
- **Weekly evaluation**:
  - Runs every Saturday at 11:00 UTC (6 AM ET) over Saturday to Friday activity.
  - Scores the Daily Activity Tracker, Weekly Commitment Form (due Monday 9 AM ET), training calls, MACC Room, and dialing days and volume once dialing applies.
  - Any Red standard makes the week Red; otherwise any Yellow makes it Yellow.
  - Standing holds until the next evaluation unless an admin records a correction.
- **Formal interventions (ACTIVE)**:
  - Triggers: two consecutive Red weeks, three Red weeks in total, two consecutive missed commitment forms, or four missed forms in total.
  - When a trigger fires, the formal warning is issued automatically and the intervention is flagged for a mentorship conversation, with its outcome recorded.
  - Admins can also issue or clear warnings manually.
  - Graduation and release are always manual admin decisions.
- **Onboarding checklist**: separate from scoring, milestones and interventions.

## Off until accepted
- GHL synchronization stays OFF (settings.ghl_sync_enabled = false, no GHL secrets set).
- Standing changes are queued but not sent. Manus owns the integration; turning it on needs executive acceptance.
- No communication workflows or production automations were activated or changed.

## Data at baseline
- The Demo Agent and the four fictional test agents were removed, with all their activity.
- No genuine agent records existed at baseline.
