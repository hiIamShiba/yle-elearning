# B1 Preliminary for Schools · Digital test lifecycle

This is the target behavior for future Y.L.E. Reading and Listening tests, based on the supplied screenshots and walkthrough. Use the [Reading specification](reading-exercises/specification.md) (the digital Reading interface reference lives on the separate digital Reading branch) and [Listening](listening-exercises/interface-reference.md) references for layouts. Where earlier practice documents describe a different flow, follow this specification for the digital tests.

**Reading** keeps timing configurable before the paper opens. The first test screen is Question 1. A student can return from confirmation and change answers while the attempt remains editable. **Listening** starts with one Play action. Students can edit while the recording plays and continue from an automatic checkpoint after a refresh or interruption. The end of the recording locks answers and opens confirmation. Both papers require explicit submission before showing results.

Use the separate [Reading plan](reading-exercises/plan.md) (the digital Reading implementation plan lives on the separate digital Reading branch) and [Listening implementation plan](listening-exercises/digital-implementation-plan.md) for sequencing, proposed technical decisions and acceptance checks.

## Screen transitions

| Current screen | Event | What the student sees next |
| --- | --- | --- |
| Before Reading | Choose the timing for a new attempt | The setting applies on opening the paper. Resuming an existing attempt retains its original timing. |
| Reading entry | Open the paper | Part 1, Q1, with instructions and the notice ready to read. |
| Listening entry | Open the paper | Part 1, Q1 behind the [headphones overlay](listening-exercises/interface-reference.md#before-playback). |
| Listening overlay | Select **Play** | The recording starts, the overlay closes and Q1 becomes interactive. |
| Listening interrupted | Refresh or reconnect | Recover the same attempt and continue from the latest valid automatic checkpoint. A locked attempt stays locked. |
| Either paper | Use an arrow, part button or question number | The requested question or part. Answers and bookmarks remain intact. Next at a part boundary moves to the first question of the next part. |
| Reading in progress | Select the checkmark anywhere or **Next** at Q32 | Confirmation. Students can submit or return to the paper. |
| Listening in progress | Select the checkmark anywhere or **Next** at Q25 | Stay on the current question. Display a wait message. Playback continues and all questions remain accessible. |
| Listening in progress | Full recording ends, regardless of the current question | Immediately lock answers and open confirmation. There is no extra checking time and no way back to editing. |
| Reading confirmation | Return to the paper | Restore the previous position, answers and bookmarks. Students may revisit any question. |
| Either confirmation | Confirm submission | Finalize the attempt once. Show one completion screen with the graded result. |

Omit headphone checks, introduction pages, **Start part** screens, a separate pre-submission review page and the four sample header tools. Keep task instructions visible within the paper. Listening retains the speaker control.

## Answering and navigating

- Students may skip questions, jump between parts and revisit any question while the paper is editable. Previous and Next move one question at a time. Previous is disabled at Q1. On a shared passage or list, moving to a question brings its target into view with its context intact.
- A selected radio has a filled circle. Choosing another option in that group moves the fill and replaces the response. Changing one response preserves other answers and bookmarks.
- Distinguish **current**, **unanswered**, **answered** and **bookmarked** in the navigation pane. Use distinct colors plus a shape, mark or accessible label. A bookmarked question can be answered or unanswered. Its mark remains visible when it becomes current or its answer changes. Exact status colors beyond the captures are unspecified.
- Expand the active part into question numbers. Show other parts' answered counts against their totals. Count a selected option, assigned match or nonblank response once. Visiting, bookmarking or highlighting a menu item alone leaves the count unchanged. A replacement keeps the count stable. Clearing a response reduces it.

## Listening playback

One uninterrupted sequence covers all four parts. After **Play**, the only student audio control is a speaker button for volume. Do not expose pause, stop, rewind, seek, replay, speed or track controls. Navigating never changes the recording. The recording never moves the student between questions or parts.

The recording contains the closing instructions. Its natural end is the cutoff for answering, even if the student is still on Q1. An early finish attempt only displays a notice. It does not stop playback, open confirmation or queue a submission.

Suggested wait message — “Please wait until the recording ends. You can keep answering questions while you listen.”

## Reading interactions

| Part | Required interaction |
| --- | --- |
| 1 · Q1–5 | Choose one of three answers for the current notice. Moving to another question changes both the notice and its choices. |
| 2 · Q6–10 | Drag one of eight descriptions to a profile's numbered target. Each description can belong to only one profile. Drop a replacement to release the previous choice. |
| 3 · Q11–15 | Resize the divider within limits that keep both panes usable. Scroll the article and question list independently. Choose one of four answers per question. |
| 4 · Q16–20 | Drag one of eight sentences into a numbered gap. Apply the same one-use and replacement rules as Part 2. |
| 5 · Q21–26 | Open the active gap's four-word picker and select a word in context. Reopen that gap to change the word. |
| 6 · Q27–32 | Type one word directly into each numbered gap. Preserve text and caret position while saving. |

Provide a keyboard and single-pointer alternative to dragging. Enforce one-use matching on the server as well as in the interface. Keep existing answers intact if a drag is cancelled.

## Confirmation and completion

Confirmation asks the student to submit. If any questions are unanswered, show a prominent warning **inside this screen** with the number remaining. Use the latest responses, including the last edit before Listening ended. Omit the warning when all questions are answered. An unanswered question does not block submission.

| Example with two unanswered questions | Actions |
| --- | --- |
| Reading — “You have 2 unanswered questions. You can return to the test or submit now.” | **Return to test** and **Submit test** |
| Listening — “The recording has ended. You have 2 unanswered questions. You can submit your answers now.” | **Submit test** only |

Recompute the warning each time Reading confirmation opens. On Listening confirmation, the student cannot replay audio or return to amend responses. Reaching confirmation alone never grades the paper.

After successful submission, show **You’ve finished the test** and the number correct out of the full question count for every part and the total. Use the server's graded responses. Unanswered questions stay in the denominator. Each learner sees only the paper they completed. These scores illustrate the format.

| Paper | Part 1 | Part 2 | Part 3 | Part 4 | Part 5 | Part 6 | Total |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Listening | 5/7 | 4/6 | 6/6 | 3/6 | — | — | **18/25** |
| Reading | 4/5 | 3/5 | 5/5 | 4/5 | 5/6 | 3/6 | **24/32** |

## Implementation notes for Y.L.E.

These recommendations bridge the confirmed flow and the current code.

- **Playback ownership.** Each [Listening paper](../content/b1-preliminary/listening) references four audio objects. The current [runner](../src/features/exercises/test-runner/TimedTestRunner.tsx) ties playback to the selected part. Use an attempt-level sequence. Verify the approved recordings include the closing instructions and play in order. A track boundary, buffering, network error or signed URL renewal must never trigger the end screen. Update instructions that currently promise per-part playback controls.
- **Answer cutoff.** Capture the last edit at audio end and retain it through any pending save or retry. The [existing lifecycle](../src/features/exercises/test-runner/lifecycle.ts) can finalize expired attempts automatically. Keep audio completion distinct from that path. A failure to save or submit must remain visible and retryable without reopening Listening answers or restarting audio.
- **Results.** Associate each [graded item](../src/features/exercises/grading/grade-item.ts) with its attempt's part by item ID. Count correct responses per part and reconcile against the authoritative total. Keep answer keys private before grading. Retain the saved attempt and avoid duplicate submissions on repeated clicks or retries.
- **Still unspecified.** The action when a timed Reading attempt expires, the Listening checkpoint interval and the exact navigation palette remain implementation decisions. The plans identify provisional choices.

## End-to-end checks

1. Open a fresh Reading paper at Q1. Switch a radio choice, bookmark it, skip another question and cross Q5 → Q6. Jump back and verify the chosen answer, bookmark and counts. Repeat across a Listening boundary while playback continues.
2. Test the Reading interactions above with pointer and keyboard. Replace a match in both banks, resize to each limit, scroll the panes separately, change a chosen word and edit a typed word.
3. Open Reading confirmation with the checkmark while a question is unanswered. Return, fill the gap and open confirmation again with Next at Q32. Verify the warning clears when complete and that neither visit submits.
4. Start Listening once, change volume and jump forward and back across parts. Try both finish controls before audio ends. Each displays the wait message. Verify playback, editing and navigation continue.
5. End the full recording while the student is editing an earlier gap. Verify the final keystroke survives, answers lock immediately, the warning reflects remaining blanks and the only completion action is submission. Exercise a failed save and retry.
6. Submit each paper with a mix of correct, incorrect and unanswered responses. Verify one completion screen, the correct part denominators, totals out of 25 or 32 and one finalized attempt even after a repeated submit.
