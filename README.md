# English Learning Platform

This repository contains an English e-learning platform whose first course is B1 Preliminary (PET), with Dictation as the first exercise type.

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
6. Existing repository code and tests

## Project records

The [completion reports](notes/) document previous work. [Future work](notes/future-work.md) records follow-up items.

## Important product constraint

PET/Cambridge source materials must only be imported or published when the project has the right to use them. The implementation must keep content provenance/permission metadata available for future enforcement.
