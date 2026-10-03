# Future Work

Discovered during Phase 00; not in current phase scope.

- **Supabase project**: **done.** Hosted project `hbnnihfhhrouwtuicvfs` created and linked; `.env.local` populated with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
- **Rotate the service role key**: `sb_secret_…` was shared in a chat transcript during setup. Regenerate in Project Settings → API once Phase 01 is underway and update `.env.local`. Nothing consumes the current value yet.
- **`auto_expose_new_tables` parity**: `supabase/config.toml` leaves this unset, which falls back to `true` — the opposite of the hosted setting. Must be set to `false` before any local-stack RLS test, or a policy can pass locally and fail hosted.
- **Docker daemon**: Docker CLI 29.7.2 is installed but the daemon is not running. `supabase start` requires Docker Desktop to be started first.
- **Cloudflare R2**: create account + private bucket + CORS before Phase 02; fill `R2_*` server env vars.
- **GitHub remote**: `gh auth login` interactively, then create private repo and push `main`; confirm CI runs green on GitHub.
- **Vitest config ESM warning**: rename `vitest.config.ts` → `vitest.config.mts` (or set `"type": "module"`) when convenient.
- **Playwright in CI**: add E2E job in Phase 06 (browser install + build + start + test).
- **Content provenance**: keep `permissionStatus` metadata ready for enforcement (see README product constraint).
- **Sample dictation audio**: decide source (user-provided vs generated) before Phase 03 seeding.
- **Proxy session-refresh cost**: `src/proxy.ts` adds roughly 220ms per matched request for the `auth.getUser()` round trip. Revisit in Phase 06 if it shows up in real use; Supabase's strict-JWT mode replaces the network call with a local signature check.
