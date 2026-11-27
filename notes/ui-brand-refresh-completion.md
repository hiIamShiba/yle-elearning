# Academy UI refresh

Delivered on 14 November 2026 as a standalone appearance change. The planned phase-07 exercise extensibility work is outside this change.

## Design audit and palette

The existing UI used Geist, an evergreen primary color, neutral cards, an EL placeholder mark, and a responsive workspace sidebar. Its routes, navigation labels, form order, closed-registration messaging, and learning/teaching flows were retained. The refresh replaces the placeholder branding and green palette, strengthens heading hierarchy, and gives shared controls more comfortable spacing.

Sampled the supplied `logo.jpg`: plum `#993598`, pink `#fc65b6`, and blush `#f5bace`. The original file is untouched; `public/logo.jpg` is an identical copy verified by SHA-256.

| Role | Color | Use |
| --- | --- | --- |
| Primary | `#873086` | Darkened logo plum for readable buttons, links, and navigation |
| Secondary | `#f5bace` | Blush accents and supporting surfaces |
| Accent | `#fc65b6` | Course-card hover accents and restrained decoration |
| Background | `#fcf8fc` | Pale reading canvas |
| Surface | `#ffffff` | Forms, cards, and navigation |
| Text | `#34263b` | Body copy and headings |
| Muted text | `#756279` | Supporting copy |

Existing dark-theme tokens were harmonized with the brand. No theme-switching feature was added. Motion remains limited to short interaction transitions, with reduced-motion support.

## Files created or changed

- Branding: `public/logo.jpg`, `src/components/brand.tsx`, `src/app/layout.tsx` (browser icon metadata).
- Shared appearance: `src/app/globals.css`, `src/components/app-shell.tsx`, `src/components/app-nav.tsx`, `src/components/ui/button.tsx`, `src/components/ui/card.tsx`, `src/components/ui/input.tsx`.
- Screens: `src/app/(auth)/login/page.tsx`, `src/app/(public)/about/page.tsx`, `src/app/(protected)/dashboard/page.tsx`, `src/app/(teacher)/teacher/page.tsx`, `src/features/learning/components.tsx`.
- Browser coverage: `tests/e2e/appearance.spec.ts` (five new tests).
- Completion record: this file.

## Database migrations

None. No schema, query, authentication, authorization, audio, scoring, or persistence implementation changed. No dependencies or lockfiles changed.

## Commands and verification

Verified with pnpm 12.6.0 and Node 22.23.0 from `.tmp/node22/node.exe`.

- `pnpm lint`: passed.
- `pnpm typecheck`: passed, including `next typegen` and the new browser test types.
- `pnpm test`: 282 tests passed in 24 files. Unit count is unchanged because the new appearance coverage belongs in Playwright.
- `pnpm build`: passed with all 25 routes compiled.
- `E2E_AUTH=1 E2E_MEDIA=1 E2E_DICTATION=1 pnpm test:e2e --workers=1`: 41 passed, 2 skipped. Includes five new appearance checks, authentication, teacher content publication, playback, grading, saved progress, and ownership regressions. The skipped cases were the separately gated classroom rehearsal and optional seeded-teacher login.
- `E2E_CLASSROOM=1 pnpm test:e2e tests/e2e/classroom.spec.ts --workers=1`: the classroom rehearsal passed separately; teacher assignments, independent student submissions, retries, and mobile layout were verified.
- `git diff --check`: passed.
- Visually inspected login at 360px, 768px, and 1440px; mobile about; desktop/mobile student dashboards; teacher classroom results; and dark-theme login with entered text. No horizontal document overflow was observed in the responsive checks.
- Independent source review found no actionable issues.

The sandbox initially blocked localhost browser access and Turbopack worker connections. Browser tests and the final standard production build passed outside the sandbox. Vitest required workspace-local `TEMP` and `TMP` paths to avoid sandbox cache failures; the build used its normal temporary directory. No repository tooling configuration was changed to work around these local restrictions.

Visual captures are local ignored artifacts in `.tmp/qa/`, including `ui-preview.png`, `ui-login-{360,768,1440}.png`, `ui-login-dark.png`, `student-desktop.png`, `student-mobile.png`, and `classroom-teacher.png`.

## Limitations and deviations

- Local implementation only; no deployment was requested or performed.
- The optional seeded-teacher login remains unrun because its dedicated credentials are not configured. Provisioned teacher login passed.
- Test cleanup completed. Its existing warning about one creator-less media row remains; that pre-existing row was left untouched.
- No deviations from the requested appearance-only scope. Routes, navigation labels, input names/order, and core application behavior are preserved.
