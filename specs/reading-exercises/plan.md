# Implementation plan

For the Cambridge Digital Sample Test update, use the [digital Reading implementation plan](digital-implementation-plan.md). The plan below covers the earlier practice experience.

The [learner specification](specification.md) and [wireframe guide](wireframe.md) define the six working screens. Open the [interactive reference](wireframe.html) to inspect them. Deliver the content and runner through the existing B1 Reading catalog, import pipeline and timed-test entry point.

## 1. Register and prepare the two papers

Add R05 and R06 to the register in `docs/raw-exercise-plan.md`. The local inputs are `test 5 - pet trainer.pdf` and `test 6 - pet trainer.pdf` under `data/raw/reading/`. Record each file's checksum, page map, permission evidence for text and imagery, attribution, and answer-key verification status. Confirm the scope of rights for these two sources before import or publication. Work on the runner with original fixtures while evidence is pending.

Prepare `reading-test-05.json` and `reading-test-06.json` under `content/b1-preliminary/reading/` following the existing paper contracts and the construction logic in `scripts/build-reading-tests.py`. Proofread transcription against all ten pages of each PDF. Match notices to questions individually. Check headings, word order, option lettering, all gap positions and the printed question numbers. Keep scans and OCR intermediates local. Use selectable text for notices where it conveys the source faithfully.

For each of the 64 new questions, record a stable key, source page and question number. Verify each private key against a documented key source or independent teacher review, including accepted open-cloze variants. Run schema validation and the existing content CLI dry run on each paper before draft import. Unresolved keys or permission evidence keep the paper out of publication.

## 2. Map stored content to the six screens

Inspect `src/features/exercises/contracts/`, the student payload loader and all four existing papers before changing the contract. Add a reading presentation adapter using existing part and item identities. Resolve an individual notice to its question and a bank entry to its stable option ID. Bind each inline gap to exactly one item using its printed number. Keep response storage keyed by exercise item ID.

Cover the existing Part 4 bracket markers and trailing “Sentence bank” paragraph, plus Parts 5–6 parenthesized numbers and underscores. Render a single bank in Part 4. Validate missing, repeated or unmatched gap markers before importing new content. Exercise the adapter against already imported paper shapes and the generic reading fixture. Retain the current renderer as a fallback for other reading layouts. Expect to use existing storage and grading contracts without a database migration.

## 3. Add reading navigation and answer views

In `src/features/exercises/test-runner/TimedTestRunner.tsx`, keep ownership of attempt lifecycle, responses, autosave, timing and submission. Delegate the six-part reading body to focused components under `src/features/exercises/reading/`. Keep listening on its current rendering path. Implement part intros, the question cursor, return-to-question review and per-attempt resume before connecting the six views. Derive answered counts, review labels and occupied Part 2 descriptions and Part 4 letters from the same response map used for saving.

Implement Parts 1–3 as question-at-a-time views with distinct notice, bank and article layouts. Then build the three passage views using the shared gap mapping. For Parts 2 and 4, enforce one assignment per stable option ID within the same part and attempt, both during selection and on the server. Identify the owning question on disabled options and release the previous option on clear or replacement. Serialize conflicting saves for the same attempt or reject stale updates and reload the accepted state. Validate against the complete resulting part state, including saved responses on partial updates. Permit a learner with a legacy duplicate to clear or replace it. Part 5 groups by question. Part 6 renders one inline input per gap. Its exercise body ends with the passage. Preserve existing score normalization, expiry and historical results.

## 4. Verify and release

- Extend `reading-content.test.ts`, which currently asserts four filenames and 128 items. Require six papers, 192 items total, and per-paper counts of 5, 5, 5, 5, 6 and 6. Check option counts and IDs, notice associations, bank membership, numbered gaps, source references and private keys. Grade representative responses from both new papers.
- Unit-test all six presentations, including old marker formats, single-question navigation, reassigning and releasing an option in both Parts 2 and 4, independent Part 5 radio groups, and editing and clearing Part 6 words inline. Assert the passage is the last element of the Part 6 exercise body. Integration-test both unique banks across partial and concurrent saves and confirm the pre-submission student payload excludes keys.
- Extend `tests/e2e/reading.spec.ts` to start every part, review and change earlier choices, reload midway, switch parts with pending edits, submit and open saved results. Exercise an existing and a new paper, timed and untimed behavior, expiry on an introduction, and failed-save recovery. For Part 2, assign B to Question 6, verify its lock in Question 7 after reload, then reassign or clear it through review and use B in Question 7. In Part 6, type a full word across an autosave and edit in the middle without losing focus or caret position. Run the shared timed-test and listening regressions.
- Inspect the longest bank and passage on phone and desktop, in both themes, with keyboard navigation and zoom. Verify prominent prompts in Parts 1–2, full Question labels and spaced A–D rows in Part 5, focus after Next, readable notices and jump links in the stacked layout.
- On Node 22 with the pinned pnpm version, run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:integration` against the test database, and `pnpm test:e2e`. Check reported test counts. With source and key review complete, verify both drafts in the learner preview or test environment before authorized publication. Record final source coverage and verification results in the register.
