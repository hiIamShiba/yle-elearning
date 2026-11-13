# English Learning Platform — Implementation Plan

This repository is the implementation specification for an English e-learning platform whose first course is B1 Preliminary (PET), with Dictation as the first exercise type.

## Product principle

For browser testing, run `pnpm dev`, open http://localhost:3000, and sign in with a provisioned account. The [manual testing guide](docs/manual-testing.md) covers student practice, saved progress, teacher content, audio, and imports.

Build a reusable learning platform, not a PET-only website.

Core domain hierarchy:

`Course -> Skill -> Exercise -> Exercise Item -> Attempt -> Answer`

PET is the first course. Future courses may include IELTS, A2, or other English-learning content without changing the core architecture.

## Deployment architecture

- Web app: Next.js App Router + TypeScript
- UI: React + Tailwind CSS + shadcn/ui
- Backend application logic: Next.js Server Actions and Route Handlers
- Auth: Supabase Auth
- Database: Supabase PostgreSQL
- Audio object storage: Cloudflare R2
- Validation: Zod
- Tests: Vitest + Playwright
- Package manager: pnpm
- Source control: Git + GitHub
- Deployment: Vercel Hobby initially

Audio is deliberately stored in Cloudflare R2 instead of Supabase Storage. R2 exposes an S3-compatible API and supports presigned URLs for temporary object access. Browser access requires appropriate CORS configuration. See the official R2 documentation referenced in `docs/architecture.md`.

## Reading order for an AI Agent

1. `AGENTS.md`
2. `docs/architecture.md`
3. `docs/data-model.md`
4. `docs/security.md`
5. `docs/content-spec.md`
6. The current phase document only
7. Existing repository code and tests

Do not start implementation from a phase document alone.

## Phases

| Phase | Goal | Main output | Status |
|---|---|---|---|
| 0 | Project foundation | Runnable Next.js/Supabase/R2-ready repository | Complete |
| 1 | Auth + database | Secure user/session/role/data layer | Complete |
| 2 | R2 audio | Secure audio upload/access pipeline | Complete |
| 3 | Dictation engine | Student dictation, grading and persisted results | [Complete](notes/phase-03-completion.md) |
| 4 | Content management | Teacher/admin content workflow | [Complete](notes/phase-04-completion.md) |
| 5 | Student learning/progress | Dashboard, attempts, progress | [Complete](notes/phase-05-completion.md) |
| 6 | Classroom pilot + deployment | Teacher groups, Dictation assignments, production deployment | [Delivered](notes/phase-06-completion.md) |
| 7 | Expansion preparation | Reusable exercise architecture + future skill/course hooks | Planned |

Per-phase outcomes live in `notes/phase-XX-completion.md`; outstanding work is tracked in
`notes/future-work.md`.

## Phase rule

A phase is complete only when:

- its acceptance criteria are met;
- its tests pass;
- no existing functionality regresses;
- database changes have migrations;
- security-sensitive behavior has been verified;
- the agent records any intentional deviations in a short implementation note.

## Important product constraint

PET/Cambridge source materials must only be imported or published when the project has the right to use them. The implementation must keep content provenance/permission metadata available for future enforcement.
