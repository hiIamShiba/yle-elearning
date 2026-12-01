# Website improvement plan

30 November 2026. This plan covers the customer review and the [loading audit](website-loading-audit.md). Targets below are proposed acceptance criteria on the audit setup. Production latency needs a separate baseline.

## 1. Make navigation feedback immediate

The listening link took 9.2–10.6 seconds on desktop and 9.1–10.0 seconds on simulated mobile before the destination heading appeared. A visible loading status was absent in all six samples. Dashboard → History already showed feedback within 9–12 ms.

- Start with course and exercise links. Inspect transitions that cross the authenticated layout and the admin route group. Reuse existing route loading UI where it appears promptly. For uncovered transitions, show a pending state at the activated link and retain the current screen until destination content is ready.
- Cover slow form actions, including submitting answers, publishing, importing and sending reports. Show the action in progress, prevent duplicate submissions, and restore controls on error. For uploads, distinguish transfer from finalizing the recording when those phases are observable.
- Verify with keyboard, screen reader status announcements, back navigation, failed requests and rapid changes of destination. On a deliberately slow transition, target visible feedback within 100 ms of activation on desktop and mobile. Check the existing History transition for regressions.

## 2. Reduce actual listening and preview load times

The published listening paper used 50 media-table reads for 25 assets. Its document load took 9.11 seconds at the median. Staff preview of the same paper used 26 reads. Implement this alongside navigation feedback so each change can be measured independently.

- In the structured exercise loader, collect distinct media IDs. Fetch visible metadata in one session-scoped query, then fetch private object keys server-side for the authorized IDs. In staff preview, reuse the existing staff exercise authorization and scope media to that exercise. Generate short-lived URLs with bounded concurrency and preserve ordering, expiry, renewal and current missing-asset handling.
- Add integration coverage for accessible and inaccessible assets, mixed visibility, duplicate references and expired URLs. Verify that every returned URL belongs to an authorized asset.
- Repeat the same 25-asset paper with the audit settings. Target at most two media-table reads and a desktop median under two seconds from click to heading. Compare staff preview before and after. Record click to first playable audio separately on desktop and simulated mobile so a faster heading cannot hide a playback delay.

## 3. Correct About navigation for every role

- About currently sends both its primary button and its logo to login. Resolve the current profile on the server and use the existing role-home mapping for both links. Keep About publicly accessible.
- Guests see **Sign in**. Signed-in users see **Back to workspace** and go directly to the student dashboard, teacher workspace or admin workspace. Test all four states, including a direct visit to About and returning there after signing out.

## 4. Put saved results next to the exercise

- Add **View latest result** beside **Practice again** in the exercise list. Reuse the completion and attempt IDs already loaded. Check each exercise workspace and align the label and placement of existing review links.
- Link to the learner’s latest completed, reviewable attempt for the exercise version. When a newer attempt is in progress, keep its continue action available alongside the previous result. For a legacy completion, use an owned, verified matching attempt when available. Study-only completion has no scored result.
- Test a first attempt, multiple completions, an unfinished retry, a revised exercise, assignment context and study-only progress. Opening the result must leave the attempt count and draft answers unchanged. The result route must enforce ownership on direct access.

## 5. Explain each answer in its original context

- On the saved result page, present items in exercise order. Show the original question and relevant stimulus, the learner’s response, the correct or accepted answer and the authored explanation when available. Resolve option IDs into their original labels, including picture choices where relevant. For self-check, show model answers and rubric. For dictation, preserve the word-level diff and identify the relevant segment.
- First check what each grading path already persists, including generated vocabulary rounds. Use the exact exercise version or saved item context. If existing data cannot reconstruct the original question, store the minimum required context atomically with new graded reviews. Add a migration only if this requires changing the database schema. Never store expiring signed URLs as historical references.
- For older results, display the verified fields that remain available and explain any missing question or rationale. Audit representative content across all six exercise types for missing explanations. Prioritize authoring the missing explanations on published scored items. Use a teacher or content reviewer to verify them.
- Keep answer keys and explanations behind the existing server-side review unlock. Check the returned payload as well as the screen. Test correct, incorrect and blank responses, edited or unpublished exercises, unavailable media, locked attempts and another learner’s attempt.

## 6. Show unresolved report counts to teachers

- Display an accessible count beside **Reports inbox** on desktop and mobile. Count reports addressed to the signed-in teacher whose status is **open** or **acknowledged**. Hide the badge at zero. Use a count-only query under the teacher’s session and RLS.
- Refresh the badge after acknowledgment or resolution and when the teacher returns to the workspace after an admin sends a report. Keep the inbox and navigation consistent without blocking the workspace shell on the badge.
- Verify with two teacher accounts. Sending a report increases only the recipient’s count, acknowledging leaves the count unchanged, and resolving reduces it. Confirm that resolving the final report hides the badge and measure the effect on teacher navigation.

## 7. Profile remaining slow operations and validate release

- Instrument persistence, revalidation and editor rendering separately for publishing, saving an exercise item, importing and sending a report. Audit samples were about 3.95 seconds for publish and 2.9 seconds for item save, import and report submission. Repeat before selecting an optimization. Narrow expensive refreshes or repeated reads where the measurements support it, then verify saved state across sessions.
- Benchmark History and the dashboard with a long attempt history. The new-learner History navigation took about 0.37 seconds. Use the larger fixture to decide whether to split the shared catalog loader, paginate History or reduce repeated profile reads. Preserve access to older attempts.
- Run the repository gates under Node 22: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e`. Run `pnpm test:integration` for data access, media visibility, report counts and answer release. Use disposable fixtures and verify cleanup.
- On deployment, repeat cold and warm journeys with desktop and mobile connections. Compare click to feedback, click to usable content, time to playable audio and action completion. Report sample counts, median and p95 once enough samples exist. Keep account identifiers, responses and signed URLs out of timing records.

## Delivery order

Start navigation feedback and the listening loader together. About, the results shortcut and the inbox badge can ship independently. Ship the expanded result view after verifying historical data and release rules. Re-run the relevant baseline after each change, then use the deployed measurements to prioritize remaining performance work.

## Implementation verification

On Node 22.23.5, the final workspace passed `pnpm lint`, `pnpm typecheck`, `pnpm test` (360 unit tests), `pnpm test:integration` with live fixtures (87 tests), `pnpm build`, and `pnpm test:e2e --workers=1` against that build (59 browser tests). The live browser run covered authentication, classroom assignments, dictation, media upload and playback, saved results, About, and report-count changes across roles. The repository cleanup finished successfully.

Saved review context uses the existing private feedback JSON and atomic grading writes. No database migration was required. Local performance results are in the [loading audit](website-loading-audit.md). Production rollout and teacher approval of draft content remain separate release steps. The [content inventory](future-work.md#saved-result-explanation-review-30-november-2026) lists the remaining explanation gaps.
