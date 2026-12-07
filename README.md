# English Learning Platform

A classroom web application for B1 Preliminary English practice. Students can listen to a recording, submit a transcription and see which words they missed. Teachers can assign the same lesson to a class and see who has submitted it.

## Learning and teaching

- **Dictation** offers transcript-first study and sentence-by-sentence checks on exercises with a published study transcript. Learners can replay, revise, reveal a sentence, and revisit difficult lines. Classroom assignments keep their whole-exercise grading flow.
- **B1 practice** includes vocabulary flashcards, grammar exercises and reading and listening papers with configurable time limits.
- **Classroom management** lets teachers create groups, assign published dictation exercises and review outstanding work and scores.
- **Content authoring** lets teachers prepare drafts, attach recordings and validate lessons before publication. Imported exercises carry source and permission metadata.

## Engineering

The application uses Next.js App Router, React and TypeScript. Server-side code grades submissions and saves attempts in PostgreSQL. The dictation scorer uses a longest common subsequence to align a response with the transcript, so an omitted word does not shift the rest of the comparison.

Supabase Auth identifies each user, and PostgreSQL row-level security restricts access to learner records. Recordings live in a private Cloudflare R2 bucket. The application issues short-lived signed URLs for playback.

## Local development

Use Node.js 22 and pnpm 12.6.0. A working classroom requires a Supabase project, a private R2 bucket and a provisioned account.

1. Install dependencies with `pnpm install --frozen-lockfile`.
2. Copy `.env.example` to `.env.local` and enter credentials for your development services. Choose a unique password if provisioning seed accounts.
3. Apply the migrations in `supabase/migrations` to your development database and configure R2 CORS for your local origin. The [deployment guide](docs/pilot-deployment.md) covers service setup.
4. Start the app with `pnpm dev`, open <http://localhost:3000> and sign in. Follow the [classroom walkthrough](docs/manual-testing.md) to publish a lesson and complete a student attempt.

## Verification

| Command | Coverage |
| --- | --- |
| `pnpm lint` and `pnpm typecheck` | Lint rules and route-aware TypeScript checks |
| `pnpm test` | Vitest unit and operator-script tests |
| `pnpm test:integration` | Database-backed checks, including access policies, with a configured test project |
| `pnpm build` | Production build |
| `pnpm test:e2e` | Playwright browser flows, with opt-in suites for live services |

## Technical documentation

- [Architecture](docs/architecture.md) and [data model](docs/data-model.md)
- [Authentication and authorization](docs/security.md)
- [Exercise content specification](docs/content-spec.md)
