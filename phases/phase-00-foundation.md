# Phase 00 — Foundation

## Objective

Create a clean, runnable Next.js application with the agreed stack and repository conventions. No student-facing learning functionality is required yet.

## Scope

Implement:

- Next.js App Router;
- TypeScript strict mode;
- Tailwind CSS;
- shadcn/ui base setup where useful;
- ESLint/formatting;
- pnpm;
- environment-variable conventions;
- Supabase client scaffolding;
- project-level route/layout structure;
- test setup;
- basic CI checks.

Prepare, but do not yet use in production:

- R2 server client module;
- database migration directory;
- seed mechanism.

## Suggested files

```text
src/app/layout.tsx
src/app/(public)/page.tsx
src/lib/supabase/client.ts
src/lib/supabase/server.ts
src/lib/env.ts
src/lib/r2/client.ts
src/types/common.ts
supabase/migrations/.gitkeep
scripts/
tests/
.github/workflows/ci.yml
.env.example
```

## Dependencies

Expected categories:

- Next.js
- React
- TypeScript
- `@supabase/supabase-js`
- `@supabase/ssr`
- AWS SDK S3 client for R2
- Zod
- Vitest
- Playwright

Do not install unrelated libraries merely because they may be useful later.

## Environment variables

Define placeholders for:

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
SUPABASE_SERVICE_ROLE_KEY        # server only, later use if required
R2_ACCOUNT_ID                    # server only
R2_ACCESS_KEY_ID                 # server only
R2_SECRET_ACCESS_KEY             # server only
R2_BUCKET_NAME                   # server only
```

Use the current Supabase terminology from the installed SDK/docs; do not hard-code an obsolete key name if the current project uses a publishable key.

## Acceptance criteria

- `pnpm dev` starts successfully.
- `pnpm build` succeeds.
- `pnpm lint` succeeds.
- `pnpm typecheck` succeeds.
- A basic Playwright smoke test can load the home page.
- No secret is referenced by a client component.
- Repository has `.env.example` but no committed real credentials.

## Non-goals

- no auth UI;
- no database tables;
- no audio upload;
- no Dictation implementation;
- no teacher dashboard.
