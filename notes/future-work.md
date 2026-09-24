# Future Work

Discovered during Phase 00; not in current phase scope.

- **Supabase project**: create free project before Phase 01; replace placeholder `NEXT_PUBLIC_*` values in `.env.local`.
- **Cloudflare R2**: create account + private bucket + CORS before Phase 02; fill `R2_*` server env vars.
- **GitHub remote**: `gh auth login` interactively, then create private repo and push `main`; confirm CI runs green on GitHub.
- **Vitest config ESM warning**: rename `vitest.config.ts` → `vitest.config.mts` (or set `"type": "module"`) when convenient.
- **Playwright in CI**: add E2E job in Phase 06 (browser install + build + start + test).
- **Content provenance**: keep `permissionStatus` metadata ready for enforcement (see README product constraint).
- **Sample dictation audio**: decide source (user-provided vs generated) before Phase 03 seeding.
