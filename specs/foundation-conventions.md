# Spec — Foundation Conventions (Phase 00)

Status: active for Phase 00. Scope otherwise defined by `phases/phase-00-foundation.md`.

## 1. Stack

- Next.js (App Router) + React + TypeScript **strict mode**
- Tailwind CSS + shadcn/ui (base primitives only in Phase 00)
- ESLint (Next.js core-web-vitals + TypeScript rules)
- pnpm as package manager
- Vitest (unit), Playwright (E2E)
- Zod (validation), `@supabase/supabase-js` + `@supabase/ssr`, AWS SDK S3 client (R2)

No other runtime dependencies unless a later phase doc requires them.

## 2. Folder layout

```text
src/
  app/
    layout.tsx              # root layout, metadata
    (public)/page.tsx       # public home
    globals.css
  lib/
    env.ts                  # Zod-validated environment access
    supabase/
      client.ts             # browser client
      server.ts             # server client (cookie-based SSR)
    r2/
      client.ts             # server-only S3 client (prepared, unused)
  types/
    common.ts
supabase/
  migrations/.gitkeep       # every schema change = one migration
scripts/                    # seed/content stubs; no secrets
tests/                      # Playwright e2e (or e2e/ colocated per config)
specs/                      # feature specifications
phases/                     # phase documents (scope source of truth)
docs/                       # architecture, data model, security, content, plan
notes/                      # phase completion notes, future-work.md
.github/workflows/ci.yml
.env.example
```

Domain logic later lives under `src/features/...` or `src/lib/<domain>/`, not in visual components.

## 3. npm scripts

| Script | Command intent |
|---|---|
| `pnpm dev` | Next.js dev server |
| `pnpm build` | Production build |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | Vitest run (CI: non-watch) |
| `pnpm test:integration` | Vitest run of `*.integration.test.ts`; needs live Supabase credentials |
| `pnpm test:e2e` | Playwright |
| `pnpm seed` | Seed skills, course, and dev test users (service role) |

## 4. Environment variable rules

- Names match `phases/phase-00-foundation.md` (current Supabase naming: `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`).
- Only `NEXT_PUBLIC_*` may be referenced from client components.
- `SUPABASE_SERVICE_ROLE_KEY`, `R2_*` are server-only; never imported by client components.
- `.env.example` is committed; `.env.local` / `.env*.local` are gitignored; real credentials never committed.
- `src/lib/env.ts` validates required variables with Zod at access time; Phase 00 build must succeed with placeholder values (no real accounts required).
- Secrets must never be logged.

## 5. TypeScript rules

- `strict: true`; no `any` in exported signatures.
- Path alias `@/*` -> `src/*`.
- Shared minimal types in `src/types/common.ts`; feature types next to features.

## 6. Test layout

- Unit: Vitest, colocated as `__tests__/` next to the module under test (e.g. `src/features/**/__tests__/`).
- Integration (database-backed): same tree, named `*.integration.test.ts`. The Vitest unit
  config excludes this pattern so CI — which runs `pnpm test` with placeholder credentials —
  stays green. Run explicitly via `pnpm test:integration`. They stay in the documented tree
  so they cannot be silently skipped.
- E2E: Playwright under `tests/e2e/` (or Playwright default `e2e/`), config at repo root (`playwright.config.ts`).
- Phase 00 minimum: one unit test that proves Vitest runs; one Playwright smoke test that loads `/`.

## 7. CI (`.github/workflows/ci.yml`)

Jobs on push/PR to main:

1. checkout + pnpm setup + Node LTS
2. `pnpm install --frozen-lockfile`
3. `pnpm lint`
4. `pnpm typecheck`
5. `pnpm test`
6. `pnpm build`

E2E may be a separate job (Playwright browser install); it is required before Phase 03 completion, optional-but-attempted in Phase 00.

## 8. Phase 00 acceptance (reference)

- All scripts above succeed locally.
- No secret referenced by a client component.
- `.env.example` present; no real credentials in the repository.
