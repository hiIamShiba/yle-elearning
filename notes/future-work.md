# Future Work

Live list of outstanding work. Items removed as they land. Phase outcomes are recorded in
`notes/phase-XX-completion.md`.

## Security

- **Rotate the service role key.** The `sb_secret_…` value was shared in a chat transcript
  during Phase 01 setup. Regenerate in Project Settings → API and update `.env.local`. It
  bypasses RLS entirely, so this is the one credential worth rotating.
- **Leaked-password screening is Pro-gated.** The toggle in Supabase Auth → Email refuses to
  save on the Free plan, so it is not active. It stays off deliberately rather than appearing
  enabled while enforcing nothing. Revisit if the project moves to Pro. The rest of the
  password policy is documented in `docs/security.md`.

## Phase 02 prerequisites

- **Cloudflare R2**: create account + private bucket + CORS before Phase 02; fill `R2_*`
  server env vars. `getServerEnv()` throws until all four exist.
- **Sample dictation audio**: decide source (user-provided vs generated) before Phase 03
  seeding.

## Local development

- `supabase start` requires Docker Desktop. The stack replays every migration from scratch,
  so it doubles as a check that migrations are portable — a migration that only works
  against hosted will fail here.
- The RLS integration suite is ~7x faster locally than hosted. Iterate locally, sign off
  against hosted.
- Set `auto_expose_new_tables = false` in `supabase/config.toml` if it is ever reset, or the
  local stack grants `anon`/`authenticated` on new tables and a policy can pass locally
  while failing hosted.

## Later phases

- **Playwright in CI**: add an E2E job in Phase 06 (browser install + build + start + test).
  CI currently runs lint → typecheck → unit → build only, so the E2E and integration suites
  are locally verified only.
- **Content provenance**: keep `permissionStatus` metadata ready for enforcement (see the
  README product constraint).
- **Teacher-facing account creation**: replace the manual `pnpm seed` path. Registration is
  closed on the project, so this becomes the only way to create accounts (Phase 04).
- **Re-enable email confirmation** before shipping password reset. The free-tier email quota
  is currently exhausted, which would block it.
- **Proxy session-refresh cost**: `src/proxy.ts` adds roughly 220ms per matched request for
  the `auth.getUser()` round trip. Revisit in Phase 06 if it shows up in real use; Supabase's
  strict-JWT mode replaces the network call with a local signature check.

## Resolved

- Supabase project created and linked; `.env.local` populated.
- `auto_expose_new_tables = false` set in `supabase/config.toml` to match the hosted
  project, so local and hosted RLS behave identically.
- GitHub private repo created; `main` pushed and CI green.
- `vitest.config.ts` renamed to `vitest.config.mts` (ESM warning resolved).
- `public.rls_auto_enable()` revoked from PUBLIC by migration
  `20261003100000_revoke_rls_auto_enable`. The automatic-RLS toggle does not remove that
  function, so it stayed callable by `anon` until this migration.
- **Password policy decided and documented** in `docs/security.md`: minimum length 8 in both
  Supabase Auth and the Zod schema, no composition rules, no rotation. Composition rules were
  considered and rejected on the NIST SP 800-63B grounds recorded there. Confirmed the admin
  API enforces the minimum, so provisioning would break if the policy is ever tightened.
- MCP `apply_migration` corrupts migration versions — use `supabase db push` instead.
- Local/hosted parity verified: same 12 tables, same RLS flags, identical `anon` grants,
  19/19 RLS tests green on both.
