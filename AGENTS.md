# AGENTS.md — Engineering Contract

## 1. Role

You are an implementation agent working on an English e-learning platform.
You must implement the current phase without redesigning unrelated parts of the system.

## 2. Mandatory reading

Before changing code, read:

- `README.md`
- `docs/architecture.md`
- `docs/data-model.md`
- `docs/security.md`
- `docs/content-spec.md`
- the active file in `phases/` (when it exists)

Then inspect the existing repository. Do not assume files or APIs that are not present.

### Delegation

When subagent delegation is available and permitted, prefer `explorer` to locate existing code, `implementer` for scoped implementation, and `reviewer` for an independent review of implementation changes. Use `bug-fixer` for difficult bugs or failed fixes. Provide each agent the task, relevant context, and boundaries; inspect its results and retain responsibility for final verification. Delegate independent work in parallel only when it will not conflict, and follow any higher-priority restrictions on delegation.

## 3. Architectural invariants

### Application
- Next.js App Router
- TypeScript with strict mode
- React Server Components by default
- Client Components only when interactivity/browser APIs require them
- Server Actions or Route Handlers for server-side mutations and privileged operations
- Request interception uses `src/proxy.ts` exporting `proxy`; Next.js 16 renamed Middleware to Proxy and `middleware.ts` is deprecated. Only one proxy file is allowed.
- Proxy performs optimistic cookie/session refresh only. It is never the authorization boundary — enforce identity and role in Server Components, Server Actions, and RLS.

### Backend
- Supabase PostgreSQL is the system of record for application data.
- Supabase Auth is the identity system.
- Supabase RLS is the database authorization boundary.
- Cloudflare R2 is the system of record for audio objects.
- R2 credentials must never reach the browser.

### Storage
- Audio is not stored in Git.
- Audio is not stored in PostgreSQL.
- Store only R2 object keys and relevant metadata in PostgreSQL.
- Use short-lived presigned URLs for private audio access when required.

### Domain
Use generic domain model names.

Good:
- `Course`
- `Skill`
- `Exercise`
- `ExerciseItem`
- `Attempt`
- `Answer`
- `DictationExercise`

## 4. Security rules

- Never expose service-role secrets or R2 secret keys to client code.
- Never return answer keys to the student before grading.
- Validate all externally supplied input with Zod or equivalent schema validation.
- Enforce authorization server-side and in RLS where database access is involved.
- Do not trust a client-provided `user_id` for ownership checks.
- Do not build object storage keys from unsanitized arbitrary user input.
- Read environment variables only through `getPublicEnv()` / `getServerEnv()` in `src/lib/env.ts`; never read `process.env` directly. Only `NEXT_PUBLIC_*` may be referenced in client components.
- Commit `.env.example` with placeholders only. `.env.local` and all `.env.*` files stay gitignored; real credentials are never committed.
- Only import or publish content the project has the right to use. Keep provenance and permission metadata (`permissionStatus`) available for enforcement.

## 5. Coding rules

- Prefer small, focused modules.
- Keep domain logic out of visual components where practical.
- Avoid generic `utils.ts` dumping grounds.
- Avoid premature abstractions.
- Do not introduce a new dependency when platform/library functionality already solves the problem.
- Do not change unrelated code.
- Do not delete comments or existing lines unless the active phase explicitly requires it.
- Preserve behavior outside the requested scope.
- Import across the project with the `@/*` alias, which maps to `src/*`; never hand-write relative `../../../` paths.
- shadcn/ui CSS is ejected into `globals.css`. Do not add the `shadcn` CLI as a project dependency; run it as `pnpm dlx shadcn <command>`.

## 6. Data rules

- Every schema change must have a migration.
- Prefer explicit foreign keys and constraints.
- Use UUIDs for database primary keys unless a strong reason exists otherwise.
- Store timestamps in UTC.
- Use enums only for stable, closed sets. Use text/code columns when future extensibility is expected.
- JSONB is allowed for exercise-type-specific configuration, but core relational relationships must remain relational.
- Every migration that creates a table must enable RLS on it in that same migration (`alter table <table> enable row level security;`).
- Grant table privileges explicitly per migration. Do not rely on the Supabase project setting "automatically expose new tables".
- Grant `anon` only on genuinely public content. Never grant `anon` on user-owned or privileged tables such as `answer_keys`, `attempts`, or `profiles`.
- A table with RLS enabled and no policy denies all access. That fails closed, but treat it as a bug rather than a valid end state.
- Verify RLS as the `anon` and `authenticated` roles, never `service_role`. `service_role` bypasses RLS, so tests written against it pass regardless of whether the policies are correct.

## 7. Testing rules

Every implementation task must include appropriate tests:

- pure scoring/normalization logic -> unit tests;
- database/auth behavior -> integration tests when practical;
- user-facing core flow -> Playwright E2E test;
- regressions -> add a regression test.

A green TypeScript build is not sufficient evidence of correctness.

Test placement is fixed by the runner globs:

- unit tests live at `src/**/__tests__/**/*.test.{ts,tsx}`, and operator-script tests live at `scripts/**/__tests__/**/*.test.{ts,tsx}`. Both are in `vitest.config.mts`'s `include`, so both run under `pnpm test`. A test outside those globs is silently skipped and reported as a pass, so confirm the reported test count increased after adding tests. The second glob exists because `scripts/` lives outside `src/` by necessity — Node cannot resolve the `@/*` alias, so those scripts build their own Supabase and R2 clients — and they carry safety rules worth testing, the `E2E_EMAIL_PREFIX` guard and the cleanup order being the two that matter. They are imported as siblings (`../cleanup-e2e-all`), since `@/*` maps to `src/*` and cannot reach `scripts/`;
- E2E tests live in `tests/e2e/`; the two sets are mutually exclusive by design;
- database-backed integration tests live at `src/**/__tests__/**/*.integration.test.ts`. They match the unit glob, so the Vitest unit config excludes them explicitly — otherwise CI, which runs `pnpm test` with placeholder credentials, would fail on every database test. Run them with `pnpm test:integration`. They deliberately stay inside the documented tree rather than being moved elsewhere, because the one thing worse than a failing database test is one that never runs;
- `pnpm test:e2e` starts its own dev server on port 3000 unless `PLAYWRIGHT_BASE_URL` is set, so do not expect a second manually started server to be used.

Before reporting any task or phase complete, run and pass the full gate:

```text
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e   # for phases containing user-facing flows
```

## 8. Phase discipline

Do not implement future phases unless a small prerequisite is necessary for the current phase.
If a future concern is discovered, record it in `notes/future-work.md` instead of expanding scope.

A phase is not complete until `notes/phase-XX-completion.md` has been written, in addition to the report required by section 9.

## 9. Completion report

At the end of a phase, report:

1. files created/changed;
2. database migrations added;
3. commands run;
4. tests and results;
5. known limitations;
6. deviations from the phase specification.

## 10. Tooling and commands

### Package manager

- pnpm is the only package manager. `package.json` pins `packageManager` to pnpm 12.6.0, and both CI and the Playwright web server assume it.
- Never run `npm install`, `npm ci`, `yarn`, or `bun`, and never hand-edit `pnpm-lock.yaml`. That produces a competing lockfile and breaks CI's `pnpm install --frozen-lockfile`.
- Verify `pnpm -v` reports 12.6.0 before installing anything.
- Use `pnpm dlx <tool>` for one-off tools so they never enter the dependency tree.

### Commands

| Command | Runs |
|---|---|
| `pnpm dev` | Next.js dev server on http://localhost:3000 |
| `pnpm build` | production build |
| `pnpm start` | serve the production build |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | `next typegen && tsc --noEmit` |
| `pnpm test` | Vitest, single run |
| `pnpm test:watch` | Vitest, watch mode |
| `pnpm test:e2e` | Playwright |

- `pnpm typecheck` is `next typegen && tsc --noEmit` and must not be replaced with a bare `tsc --noEmit`, which fails on generated route types. Re-run `next typegen` after adding or renaming routes.
- Use `pnpm test`, never `pnpm test:watch`, when verifying.
- CI runs Node 22. A higher local Node version can mask incompatibilities, so verify against Node 22 before declaring a phase complete.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
