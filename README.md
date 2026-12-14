# LLG 90-Day Probationary Hub

Standalone app that is the source of truth for new-agent probation standing (Green/Yellow/Red, formal warning, Active/Graduated/Released). GoHighLevel receives tags only, one way, and live sync is **disabled**.

- Frontend: Vite + React SPA (this folder), deployed on Vercel.
- Backend: Supabase project `llg-probation-hub` (Postgres + Auth + Edge Functions).
- `supabase/001_schema.sql`, `002_seed.sql`: schema, rules, row level security, placeholder program content.
- `supabase/functions/ghl-sync`: GHL boundary (dry run unless `GHL_SYNC_ENABLED=true`, settings flag on, and `GHL_PRIVATE_TOKEN` + `GHL_LOCATION_ID` secrets set).
- `supabase/functions/admin-users`: admin-only login creation and password resets (sign-up is invite-only).

Vercel environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (publishable key is public by design).

## Deploying

Push to `main`. Vercel (team "Jim Larsen's projects", project `llg-probation-hub`) builds and deploys automatically; the result appears as the "Vercel" commit status on GitHub.
