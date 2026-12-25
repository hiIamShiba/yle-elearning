# Digital Reading implementation plan

**Goal** — Deliver all six B1 Reading papers, 32 questions each, in the [sample layouts](interface-reference.md) with the [confirmed test behavior](../digital-test-lifecycle.md). This plan supersedes the introduction, single-profile, single-question comprehension and review flows in the [earlier practice plan](plan.md) for digital Reading. It requires no new paper transcription.

**Delivery order** — R1 establishes the content and attempt boundaries. R2 builds a working Q1-to-confirmation path. R3–R5 complete the six parts. R6 verifies submission, recovery and results. R7 covers release. Each stage should land with its tests. The [Listening plan](../listening-exercises/digital-implementation-plan.md) can proceed independently, especially its media audit.

## Confirmed Implementation Decisions

These decisions settle the open Reading questions in the shared lifecycle and interface reference. They apply to new digital Reading attempts only.

| Interaction | Decision |
| --- | --- |
| Timer expires | Lock editing at the server deadline and open confirmation with **Submit test** only. Use the last answers accepted by the deadline. Reloading, resuming or retrying keeps the paper locked. Grade only after explicit submission. Legacy timed attempts keep automatic finalization. |
| Select a part | Return to the last question visited in that part, or its first question on the first visit. Selecting a question number always goes directly there. |
| Reuse an assigned choice | Reject the duplicate, identify the owning question and leave both responses intact. Clearing or replacing the original answer releases the choice within that part. |
| Dismiss the Part 5 picker | Escape and **×** close the picker without changing the saved word. Return focus to the gap. Provide a separate labelled clear action. |
| Navigation states | Keep the reference teal for the current question. Distinguish answered, unanswered and bookmarked states with accessible colors and non-color indicators, including when states overlap. |
| Part 3 divider | Start near a 54/46 split. Set limits based on readable minimum widths and verify them during responsive testing. Stack the panes with jump links when both cannot fit. |

## Definition of Done

Each stage includes passing tests for its acceptance checks. Release all six papers only when the following evidence is recorded.

- [ ] **Content and entry** — All 192 questions across six papers validate and render in order. Invalid papers cannot start. Default, custom and untimed starts open Q1 exactly once. Resume restores the same attempt and deadline.
- [ ] **Student journey** — All six interactions pass R3–R5. Navigation works both ways across every boundary. Answers, bookmarks, position and accurate counts survive navigation and reload. Timed expiry follows the confirmed lock and submission rule.
- [ ] **Submission and recovery** — Confirmation reports the current omissions. Return works while editable. Pending saves, rejected updates, retries and repeated clicks preserve accepted answers and yield one finalized attempt. Released part scores reconcile to the server total out of 32.
- [ ] **Access and compatibility** — Verify ownership, enrollment, assignment scope, review release, private answer keys and server-enforced matching. Test RLS as anonymous and authenticated users. Prior attempts, saved results, previews, generic exercises and Listening retain their behavior.
- [ ] **Visual and accessible use** — Capture and compare the R7 screens at 1920 × 1080. Verify keyboard, touch, 320 px width, 200% zoom and dark theme. Check visible focus, independent scrolling, non-color indicators and access to the last answer.
- [ ] **Automated evidence** — Pass all six R7 commands on Node 22 and pnpm 12.6.0 with an isolated test project and authenticated browser coverage. Record counts, skips and limitations. A skipped required flow remains unverified.
- [ ] **Rollout** — Pilot one legacy and one newer paper. Verify rollback routes new starts to the prior flow while preserving in-flight attempts. Record pilot results before enabling all six.

## R1 · Protect the existing paper and attempt contracts

- [ ] Add characterization tests around [presentation.ts](../../src/features/exercises/reading/presentation.ts), [parsing.ts](../../src/features/exercises/reading/parsing.ts) and [validate-paper.ts](../../src/features/exercises/reading/validate-paper.ts). Run all [six papers](../../content/b1-preliminary/reading) through the model. Check 5/5/5/5/6/6 items, exact numbers 1–32, notice associations, both eight-choice banks, unique gap mappings and stable option IDs.
- [ ] Select digital Reading only for a validated B1 model. Respect the existing generic layout override. Keep the three-part fixture, other skills, teacher preview and already-submitted attempts on their existing paths. Report malformed B1 content before starting an attempt. Never silently omit an unmatched question.
- [ ] Trace [dispatch-runner](../../src/features/exercises/dispatch-runner.tsx) through [TimedTestRunner](../../src/features/exercises/test-runner/TimedTestRunner.tsx) and [lifecycle](../../src/features/exercises/test-runner/lifecycle.ts). Keep authentication, enrollment, assignment context, answer ownership and grading in the existing server flow. Derive the paper type and allowed duration there.
- [ ] **Keep timing configurable before opening the paper.** Extract the existing timed/untimed controls into a launch panel outside the paper. Connect the [course list](../../src/features/learning/components.tsx), [dashboard](<../../src/app/(protected)/dashboard/page.tsx>), direct links and retries to the same launcher. For a new attempt show the configured default (currently 45 minutes), editable whole minutes within the paper's limit, or untimed practice. Changing the setting or cancelling must not start the clock.
- [ ] On the launch action, validate with [the existing duration rules](../../src/features/exercises/test-runner/constants.ts) and server checks. Start once, then open Q1 immediately without another setup, introduction or Start button. Avoid starts during prefetch, preview or repeated rendering. A failed start offers retry. Resume bypasses timing selection and retains the original server deadline, even after a reload or second-tab launch.
- [ ] Show remaining time in timed mode and keep the existing milestone announcements. Untimed attempts have no countdown. Apply the confirmed expiry rule consistently in the timer, resume and server expiry branches. Verify the last accepted save at the deadline and automatic finalization for legacy timed attempts.

**Exit check** — Try the default, custom, invalid and untimed choices before entry. Opening the paper lands directly on Q1. A reload restores the same attempt and answers. Generic fixtures still use the existing timer controls.

## R2 · Build the full-window workspace and navigation

Use [ReadingPaperWorkspace](../../src/features/exercises/reading/ReadingPaperWorkspace.tsx) as the Reading coordinator. Reuse the [runner](../../src/features/exercises/test-runner) for responses, save status and finalization. Proposed shared files below belong there. If Listening lands first, adopt its equivalents.

| Proposed shared file | Responsibility | Reading supplies |
| --- | --- | --- |
| `DigitalPaperShell.tsx` | Header, instructions, bounded scrolling area, arrow controls, footer, accessible status messages | Academy identity, instruction text, active part body and no audio controls |
| `paper-navigation.ts` | Ordered item lookup, adjacent targets, answered counts and bookmark state | Part and item IDs, global numbers, current target and responses |
| `PaperConfirmation.tsx` | Unanswered warning, pending and failure states, submit and optional return action | Return to the current question while editable |
| `PaperResult.tsx` | Render released per-part scores and overall total | Six rows and a denominator of 32 |

- [ ] Give only the digital paper a viewport-sized layout. Account for the existing [AppShell](../../src/components/app-shell.tsx) sidebar and page padding. Keep unrelated pages unchanged and prevent focus reaching obscured shell links. Retain a skip link and visible focus. Use Y.L.E. branding and an appropriate learner identifier without exposing internal IDs.
- [ ] Match the reference at 1920 × 1080. Begin with the 72 px header, 16 px inset, bordered instruction panel, pale work area and 53 px footer. Use the measured arrow placement and six equal part sections plus checkmark. Let instructions wrap. Reserve enough scroll padding for controls and the last answer. Omit the sample utility icons.
- [ ] Replace the scattered part cursors, first-entry flags and review targets in [view-state.ts](../../src/features/exercises/reading/view-state.ts) with a versioned, attempt-scoped position and bookmark set for the digital flow. Map valid older positions to an item, ignore stale IDs and default to the first unanswered item on resume. Keep answer text in the existing response store. Clear view data on completion. Cross-device bookmarks are outside the confirmed requirement.
- [ ] Keep a single current item. Derive its part and footer highlight. Restore the last visited question in a part or its first question on first visit. An explicit number always wins. Next and Previous move one global position, including across parts. Disable Previous at Q1. Selecting an answer never jumps to the next question.
- [ ] Mark answered, unanswered, current and bookmarked states independently. Use the measured teal current state, distinct accessible colors for the other states and non-color markers with accessible names. Count trimmed nonempty responses once. Keep the bookmark next to the current question or gap. A bookmark alone never increments progress.

**Exit check** — Exercise every boundary in both directions, including Q5/6, Q10/11, Q15/16, Q20/21 and Q26/27. Bookmark an answered and an empty question, switch parts with a pending save and return. Verify values, counts, focus, marks and position. Repeated navigation does not duplicate saves or submissions.

## R3 · Notices and comprehension

| Work | Implementation | Acceptance test |
| --- | --- | --- |
| [Part 1 · Q1–5](../../src/features/exercises/reading/PartOneNotices.tsx) | Show one notice above its numbered question and three full-width radio rows. Preserve author formatting and any sentence starter needed to understand the choices, including paper 1 Q2. Remove redundant question prefixes only. Keep option letters where authored instructions require them. | Select, replace, advance and return. The notice and choices change together. Only one radio remains filled. |
| [Part 3 · Q11–15](../../src/features/exercises/reading/PartThreeComprehension.tsx) | Render the article once beside all five four-choice groups. Begin near the captured 54/46 split. Give each pane its own scroll position. Bound divider movement by readable minimum widths. Support pointer drag, keyboard arrows and a labelled separator. Stack panes with jump links when both cannot fit. | Scroll one pane without moving the other. Resize to both limits. Jump from Q11 to Q15 and back with the article position intact. Keep the focused choice clear of the arrows. |

Use [ReadingSharedParts](../../src/features/exercises/reading/ReadingSharedParts.tsx) and [the cursor helpers](../../src/features/exercises/reading/useReadingQuestionCursor.ts) selectively. Remove duplicated local navigation in the digital views. Focus a destination on an explicit jump. Avoid moving focus on autosave or ordinary scrolling.

## R4 · Implement one matching interaction for Parts 2 and 4

1. [ ] Render [Part 2](../../src/features/exercises/reading/PartTwoMatching.tsx) with five profiles and dashed Q6–10 targets at left, eight titled descriptions at right. Support the current text-only data. Use portraits only if approved assets are supplied.
2. [ ] Render [Part 4](../../src/features/exercises/reading/PartFourGappedText.tsx) with Q16–20 inside the passage and eight individually sized sentence choices at right. Strip a legacy trailing bank only once. Preserve bylines, punctuation, paragraph order and the three distractors.
3. [ ] Route drag-and-drop and the accessible alternative through the same operation on target item ID and option ID. Offer select-target then select-choice for keyboard and touch. Announce placement, replacement and rejection. Cancelled or out-of-bounds drops leave answers intact.
4. [ ] Reuse the ownership lookup. Keep occupied options visible in source order with their owning question. Reject duplicate assignments and identify the owner. Replacing a target with a free choice releases its old choice in the same update. Clearing sends an explicit empty response.
5. [ ] Keep the [existing unique-bank enforcement](../../supabase/migrations/20261211211016_reading_timed_attempt_rls_and_unique_bank_scope.sql). Exercise partial updates, stale tabs, duplicate rejection, release and legacy duplicate cleanup. Reconcile a rejected save with accepted server answers and explain the conflict.

**Exit check** — Place B in Q6, try B in Q7, replace Q6 with C, then use B in Q7. Reload and verify both assignments. Repeat at Q16/17 with keyboard controls. Using B in one part must not reserve it in the other.

## R5 · Put both cloze tasks inside the passage

- [ ] [Part 5 · Q21–26](../../src/features/exercises/reading/PartFiveMcCloze.tsx) — Replace the six answer groups below the passage with one anchored picker for the active gap. Render four words in source order, initially above the target. Flip or wrap within the viewport as needed. Highlighting never commits. Selecting commits that option ID, closes the picker and returns focus. Use Escape and **×** to dismiss without changing a saved answer. Give clearing a separate labelled action.
- [ ] [Part 6 · Q27–32](../../src/features/exercises/reading/PartSixOpenCloze.tsx) — Show the one-word instruction once and six inline inputs. Display the number only as an empty-field cue with a persistent accessible label. Keep inputs keyed by item ID, retain the multi-word warning and preserve the caret, typed text and focus through autosave. Keep the existing server normalization.

**Exit check** — At Q26 near the edge, open, cancel and change a word without affecting Q25. Type into Q27 across the save interval and edit its middle. Clearing restores the number and decreases progress. Answering Q32 alone leaves the passage open.

## R6 · Confirm, submit and report

- [ ] Route both the checkmark from any part and Next at Q32 to the same confirmation. Bypass [ReadingFinalReview](../../src/features/exercises/reading/ReadingFinalReview.tsx) for digital papers. Preserve the current position. Show a singular or plural warning for unanswered questions only when needed. Returning restores the editable paper and recomputes the count on the next visit.
- [ ] Capture the latest response revision, including cleared fields. Coordinate pending, in-flight and failed saves with manual submission. Use the existing retry and conflict paths. Prevent repeated clicks from creating another result. Never grade on navigation or while opening confirmation.
- [ ] Reuse the [server result contract](../../src/features/exercises/test-runner/types.ts). Map graded item IDs to their part in the same paper revision. Prefer a server-generated part summary stored with the submission receipt when historical grouping is needed. Respect review release and ownership. Preserve legacy receipts and history links. Show one completion screen with correct counts out of 5, 5, 5, 5, 6 and 6 and the total out of 32.

**Exit check** — Open confirmation with two omissions, return and answer both, then submit. Repeat with blank answers, a rejected save and a lost submission response. Verify exactly one attempt, correct part sums and a consistent saved result.

## R7 · Verify and release Reading independently

| Coverage | Required evidence |
| --- | --- |
| Unit and component | Extend [Reading tests](../../src/features/exercises/reading/__tests__) and [runner tests](../../src/features/exercises/test-runner/__tests__). Cover all 192 items, combined navigation states, keyboard interactions, malformed models, deadlines and score grouping. |
| Integration | Extend [timed attempt tests](../../src/features/exercises/test-runner/__tests__/timed-test.integration.test.ts) for start/resume, save ordering, both unique banks, submission retries, time policy and isolation. Verify RLS as anonymous and authenticated users. |
| Browser | Update [reading.spec.ts](../../tests/e2e/reading.spec.ts). Replace introduction, single-profile, below-passage choice and review assertions with the new journeys. Keep reload, failure recovery, keyboard, saved grades and draft-preview coverage. Run [generic timed tests](../../tests/e2e/timed-test.spec.ts) and Listening regressions. |
| Visual | Capture all six parts, combined flag states, open picker, confirmation with and without omissions and results. Compare at 1920 × 1080. Test 320 px width, 200% zoom, dark theme, touch and keyboard. Check the longest text in every bank. |

On Node 22 and pnpm 12.6.0 run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:integration` and `pnpm test:e2e`. Use an isolated configured test project with `E2E_AUTH=1` for browser coverage. Record counts and skips. A skipped authenticated suite leaves the corresponding flow unverified.

Pilot a legacy paper and a newer paper before enabling all six. Keep the existing runner available for incompatible shapes and prior active attempts. Roll back by routing new starts to the prior flow while preserving in-flight attempt rules. No content migration is expected for layout work. Any database change for timing or saved results requires a forward migration, updated types and integration coverage.
