# Technical specification

## Transcript access

Treat the full transcript as intentionally published study material. The existing [content contract](../../docs/content-spec.md) stores the canonical transcript as a private grading key. Add an explicit, versioned learner-facing study transcript, aligned by exercise item, with optional speaker labels. The publish workflow may copy approved wording into this representation after the author enables study preview and confirms content permission. Require complete coverage and check alignment at publication. Enable the pilot explicitly. Existing exercises without published study text keep their current experience.

The ordinary exercise loader and check responses continue to omit canonical keys, expected tokens and scoring configuration. On the active Full transcript tab, fetch only authorized study lines. A sentence reveal returns only the authorized line after a recorded check. Never preload protected text in hidden markup or inactive tab data. Once a learner has opened the full transcript, hiding it during a check is a learning preference. Record that exposure.

Use a separate exercise or revision for material that teachers intend to assess unseen. A learner with independent access to a published study transcript can remember its contents. In the assignment authoring flow, make that exposure clear and reserve unseen assessment for content without a learner-accessible study copy. Keep the existing assignment submission and review-unlock rules for the pilot. Teacher opt-in requires an explicit assignment setting and corresponding authorization tests in a later release.

## Sessions and server operations

Use the existing [player and grader](../../src/features/exercises/dictation/) and [attempt history](../../src/features/learning/AnswerReview.tsx). Keep independent practice sessions separate from completed assignment attempts. Bind each session to its authenticated owner, exercise and content revision. Track active tab/item, transcript opening time, completion and per-item draft, first checked response and result, latest checked response and result, check count, reveal time and replay since check. An explicit unheard response is a recorded check. A skip alone is not.

| Operation | Contract |
| --- | --- |
| Start or resume | Resolve eligibility on the server. Resume the learner's open session for this revision or create one. A changed revision starts fresh and preserves completed history. |
| Save position or draft | Save on edit with a short debounce and flush before navigation. Indicate when a save fails and retain the typed text for retry. Reject stale writes using a revision counter. |
| Load study transcript | Verify session ownership, publication, course access, revision and preview permission. Record exposure and return ordered study lines. |
| Check sentence | Verify the item belongs to this session's exercise. Grade on the server. Return match status plus response-word spans and gap positions. Replace private expected words with text cues. Give each check a request ID so a network retry cannot consume a second check. |
| Reveal sentence | Verify eligibility and a recorded check for this item. Persist reveal before returning the study line. |
| Finish | Confirm any unresolved lines with the learner. Atomically seal the session and create or reuse one completed independent result. A later review run links to that result and cannot overwrite it. |

Validate external input and derive identity from the authenticated session. New database tables require migrations, explicit grants, owner-scoped RLS and role-based integration tests. Keep answer keys server-only and use the existing short-lived audio URL renewal path. Check publication and access again on privileged reads and mutations.

## Outcomes and history

Use the existing normalization and alignment rules. A practice match requires an alignment with no missing, extra or substituted words. The [existing word-match score](../dictation-scoring.md) can be 100% with an extra word. Preserve historical percentages and distinguish them from exact sentence matches.

Assign one final category per item, in this order: revealed, exact on first check, corrected on a later check, unresolved. Seal an exact check until the learner deliberately begins another run. Record transcript exposure separately from these categories. Label a correction “after replay” only when playback actually started between the failed and successful checks. First-check sentence accuracy uses all exercise items as its denominator, including skipped and revealed items. Show the count alongside the percentage. Legacy results retain their saved grading data without inferred preview or replay activity.
