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

## 3. Architectural invariants

### Application
- Next.js App Router
- TypeScript with strict mode
- React Server Components by default
- Client Components only when interactivity/browser APIs require them
- Server Actions or Route Handlers for server-side mutations and privileged operations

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
Never hard-code PET into generic domain model names.

Good:
- `Course`
- `Skill`
- `Exercise`
- `ExerciseItem`
- `Attempt`
- `Answer`
- `DictationExercise`

Bad:
- `PetExercise`
- `PetDictationTable`
- `CambridgeQuestions`

PET-specific content is data, not architecture.

## 4. Security rules

- Never expose service-role secrets or R2 secret keys to client code.
- Never return answer keys to the student before grading.
- Validate all externally supplied input with Zod or equivalent schema validation.
- Enforce authorization server-side and in RLS where database access is involved.
- Do not trust a client-provided `user_id` for ownership checks.
- Do not build object storage keys from unsanitized arbitrary user input.

## 5. Coding rules

- Prefer small, focused modules.
- Keep domain logic out of visual components where practical.
- Avoid generic `utils.ts` dumping grounds.
- Avoid premature abstractions.
- Do not introduce a new dependency when platform/library functionality already solves the problem.
- Do not change unrelated code.
- Do not delete comments or existing lines unless the active phase explicitly requires it.
- Preserve behavior outside the requested scope.

## 6. Data rules

- Every schema change must have a migration.
- Prefer explicit foreign keys and constraints.
- Use UUIDs for database primary keys unless a strong reason exists otherwise.
- Store timestamps in UTC.
- Use enums only for stable, closed sets. Use text/code columns when future extensibility is expected.
- JSONB is allowed for exercise-type-specific configuration, but core relational relationships must remain relational.

## 7. Testing rules

Every implementation task must include appropriate tests:

- pure scoring/normalization logic -> unit tests;
- database/auth behavior -> integration tests when practical;
- user-facing core flow -> Playwright E2E test;
- regressions -> add a regression test.

A green TypeScript build is not sufficient evidence of correctness.

## 8. Phase discipline

Do not implement future phases unless a small prerequisite is necessary for the current phase.
If a future concern is discovered, record it in `notes/future-work.md` instead of expanding scope.

## 9. Completion report

At the end of a phase, report:

1. files created/changed;
2. database migrations added;
3. commands run;
4. tests and results;
5. known limitations;
6. deviations from the phase specification.
