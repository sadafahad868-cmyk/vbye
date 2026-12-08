# VYBE project audit

## Overview

- The GitHub repository contains the Vite/React application in `vybe/`; GitHub Actions workflows live in the repository-level `.github/workflows/`.
- The app uses React Router and Supabase. Its source is organized under `vybe/src/` into pages, components, hooks, and libraries.
- The app includes posts, Reels, Stories, chat, Snaps, and Streaks. The Android wrapper is Capacitor-based; the web build remains available separately.
- Build-time Supabase configuration uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The anon key is intended for client use; never put the Supabase service-role key in the app or a client-side workflow variable.

## Build and CI

- `npm run build` creates the Vite production bundle.
- `npm ci` uses the committed lockfile; Capacitor core, Android, CLI, and runtime plugins are declared in `package.json`.
- Node.js 22 or newer is required. The Capacitor CLI uses a patched `tar` release through a scoped npm override.
- Debug and release APK workflows are in `.github/workflows/`. The release workflow requires a private Android signing keystore and passwords stored as repository Actions secrets.
- The current package scripts define development, build, and preview commands; no test or lint script is declared.

## Database migration status

Stories and Snaps client code expected backend migrations that were missing. The repository now includes `vybe/supabase/phase10_stories_backend.sql` and `vybe/supabase/phase11_snaps_and_streaks.sql` for their tables, policies, storage buckets, and RPCs. Phase 9 revokes direct API execution from trigger-only functions.

Apply the SQL files in the order documented in `vybe/supabase/README.md`. These SQL migrations have not been run against the project's hosted Supabase database in this workspace; review them and back up the database before applying them in production.
