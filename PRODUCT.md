# English Learning Platform

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- Students practise English independently and complete work assigned by their teacher.
- Teachers prepare learning content, manage class groups, assign exercises, and review submissions.
- Administrators provision accounts and manage application content.

## Product Purpose

Provide structured English practice with a repeatable listen, write, review, and retry workflow. Students receive word-by-word feedback and can return to saved results to understand their progress. Teachers can prepare lessons and follow classroom participation in the same platform.

The first course is B1 Preliminary (PET), with listening dictation as the first exercise type. The platform must remain reusable across courses and exercise types.

## Operating Context

- Access is managed by staff. Students sign in with provisioned credentials; public self-registration is closed.
- Independent practice starts from a course and skill. Students listen to audio segments, type what they hear, submit, review feedback, and practise again.
- Class practice starts from an assignment. Teachers review submitted results and learners awaiting submission; students can revisit saved results and intentionally retry.
- Teachers create drafts, attach recordings, check content permission and validity, and publish exercises. Existing content can also be imported through the documented JSON workflow.
- The browser interface supports desktop and mobile use. Product copy is currently English.

## Capabilities and Constraints

- Learning includes a course library, dictation practice, saved attempts, progress summaries, and assignment results. Teacher workflows include content editing, audio upload, imports, groups, and assignments.
- Scores are computed on the server. Answer keys remain private until grading, and students can access only their own learning records.
- Audio lives in private Cloudflare R2 storage and is played through temporary authorized URLs. Application records and identity use Supabase.
- Preserve the generic domain hierarchy: Course → Skill → Exercise → Exercise Item → Attempt → Answer. PET is course content, not a special application architecture.
- Preserve content provenance and permission metadata. Publishing requires the right to use the material; publicly accessible exam content alone is not evidence of permission.
- Additional exercise types are planned work, not existing capabilities. Follow the active phase and [AGENTS.md](AGENTS.md) for implementation boundaries.
- Architecture, security, data relationships, and content formats remain authoritative in [docs/architecture.md](docs/architecture.md), [docs/security.md](docs/security.md), [docs/data-model.md](docs/data-model.md), and [docs/content-spec.md](docs/content-spec.md).

## Brand Commitments

- Preserve the supplied Y.L.E academy identity. The current interface uses “English Learning” and “Y.L.E Skill Academy”; the supplied logo identifies Y.L.E Foreign Language Skill Academy.
- Keep the supplied artwork intact. `public/logo.jpg` is the application asset, rendered by `src/components/brand.tsx`.
- Existing copy emphasizes focused practice, clear feedback, confidence, and incremental improvement. Use direct, supportive language that helps learners and teachers take the next step.
- An existing branded interface is present. Initialization records product context; later visual work must consider the incumbent interface and the requested scope.

## Evidence on Hand

- [docs/manual-testing.md](docs/manual-testing.md) describes the implemented student, teacher, audio, import, and classroom workflows.
- `content/` contains exercise content; `tests/e2e/` contains browser coverage for application flows.
- [notes/ui-brand-refresh-completion.md](notes/ui-brand-refresh-completion.md) records the supplied identity assets and prior appearance verification. It is historical evidence, not a new verification of the current checkout.
- No testimonials, outcome benchmarks, institutional endorsements, or certification claims have been supplied for this product record.

## Product Principles

1. Make the next practice or teaching action clear.
2. Treat feedback and saved learning history as part of the practice loop.
3. Keep learning records private and grading trustworthy.
4. Expand through reusable courses, skills, and exercise types.
5. Preserve the academy identity and the rights attached to learning content.

## Accessibility & Inclusion

Preserve keyboard-operable controls, labelled inputs, visible focus, responsive layouts, and reduced-motion support. Feedback must communicate word errors through text or markers as well as color. These are existing interface requirements; no formal accessibility conformance certification is claimed.

## Open Decisions

Learner age range, target geography, additional interface languages, and product-specific accessibility needs have not been confirmed. Do not infer them from the repository name or the initial exam course.
