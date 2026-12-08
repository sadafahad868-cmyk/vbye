# Supabase setup

Run the SQL files in the Supabase SQL Editor in this order:

1. `phase2.sql`
2. `phase3.sql`
3. `phase4_to_8.sql`
4. `phase9_grants_and_hardening.sql`
5. `phase10_stories_backend.sql`
6. `phase11_snaps_and_streaks.sql`

The later migrations depend on tables and functions from the earlier phases. Phase 9
removes direct API execution privileges from trigger-only functions; Phases 10 and 11
create the Stories, Highlights, Snaps, and Streaks backends used by the app.

The migrations are designed to be re-run. Review each SQL file before applying it to
an existing production project, and take a database backup first. Do not grant the
Supabase service-role key to the client or add it to GitHub Actions.

After applying the migrations, configure `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY` in the app's local `.env` or deployment environment.
