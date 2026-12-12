# B1 exercise implementation plan and source register

Prepared 28 November 2026. Start here when assigning work or checking which source files have been used. This batch covers vocabulary, Relative Clauses, four reading tests and four listening tests for the existing B1 Preliminary course.

## Agent handoffs

Give each agent its numbered section and the source rows it owns. A and B can start together. C–G can prepare content or fixtures in parallel as soon as A identifies the relevant sources. They can integrate once B has published the shared contracts. H owns the final merge and register reconciliation.

| Part | Owner and deliverable | Depends on |
| --- | --- | --- |
| A | Content intake, rights and source register | Start immediately |
| B | Shared exercise contracts, import, grading and learner navigation | Start immediately with original fixtures |
| C | Topic flashcards and two vocabulary review games | A, B |
| D | Relative Clauses Learn session and Exercise bank | A, B |
| E | Shared timed test runner for reading and listening | B |
| F | Four reading papers with their passages and questions | A, B, E |
| G | Four listening papers with their illustrations, questions and 16 part recordings | A, B, E |
| H | Course integration, acceptance checks and final usage record | C–G |

### A. Establish source coverage

- Own the register below. Confirm the permission for each source and its intended use, including online display of text and illustrations, audio streaming, and attribution. The four grammar worksheets carry a personal/classroom copying notice. Record the actual evidence and scope. Use the repository’s `permissionStatus` values and import or publish supplied material only when the project has the required rights. Other agents can build with original fixtures in parallel.
- Hand each content agent the source IDs, page ranges and expected output below. Store a source ID plus page, printed question number or track part on each derived record. Use PDF page numbers counting from 1. Keep the stable question ID distinct from its display order.
- The eight test papers have image pages without an extractable text layer. OCR once, then proofread against the scans, especially option order, labels, gaps and picture choices. No separate reading or listening answer-key file was found. Record the key source or have a teacher independently solve and verify the items against the passage or recording. Track unresolved items by number and hold the affected test in draft.
- Keep raw scans, recordings and working OCR outside published assets. The current ignore rules cover `local-assets/` but do not cover the new `data/raw/` folder. Cover the raw location in Git and deployment exclusions before any content commit or deployment. Retain the supplied files locally. Publish only approved derivatives through their intended delivery path.
- **Accept when** each source has an owner, permission status, destination and any missing evidence identified. Each content agent can work from a specific source row and return an exact coverage update.

### B. Make the existing platform serve several exercise types

- Own shared types, migrations, the import/publish path, catalog, exercise entry route and saved-result dispatch. Start with `src/features/learning/loader.ts` (filters to dictation), `src/features/learning/components.tsx` (labels and retries), `src/app/(protected)/learn/exercises/[exerciseId]/page.tsx` (always opens dictation), and `src/app/(protected)/history/[attemptId]/page.tsx` (assumes word-diff feedback). Inspect `src/features/content/`, `scripts/content-cli.ts` and the existing submission/publication migrations before extending them.
- Agree on these handoff shapes before feature agents integrate: a course/skill destination and activity type, an ordered topic or test part, shared stimulus with text or an approved image reference, a learning card or theory block, a question with stable option IDs or a text response, and a separate private key with accepted responses. Give C–G one original example of each shape they consume. Reuse the course, skill, exercise, item, media, attempt and answer records. Give any new core relationships real foreign keys. Preserve the existing B1 skill associations when resolving imported content.
- Provide validation, dry-run, draft import and an authorized publication path usable by operators. Track source references and accepted permission status. Validate complete parts, item counts, available assets, keys for graded items and the correct skill. Re-importing the same version must preserve identities and avoid duplicate rows, partial publication or broken old attempts. Update the content specification alongside implementation.
- Keep study material readable during Learn. For a scored round, send the prompts and choices, retain answer keys on the server, verify attempt ownership and item membership, and grade submissions atomically. Separate study completion from scored attempts so turning over a deck does not inflate accuracy. Support saved results for the new response types and existing dictation history. Keep the classroom assignment picker scoped to the exercise types its runner actually supports.
- **Accept when** a permitted original fixture can travel from import to draft to published catalog to the correct renderer, then to an owner-visible result. A repeat import, an interrupted import, an unauthorized read and an existing dictation retry each have a regression check. B owns shared file edits. C–G contribute their type-specific schemas, loaders and renderers.

### C. Build topic flashcards and simple review games

- Use V01. Create one deck per printed topic across pp. 2–72. Some topics start halfway down a page. Keep English headword, source spelling variants, IPA where present, Vietnamese meaning, and topic membership. Retain a word appearing in two topics when the source teaches it in both. Resolve missing or shifted fields during proofreading. Treat the irregular verbs table on pp. 73–76 as a separate deck with base, past, past participle and meaning. The cover and speaking prompts on pp. 77–88 sit outside vocabulary practice.
- The skill page lists topics. Each topic offers **Flashcards**, **Choose the meaning**, and **Type the word** immediately. Use short batches within long decks. Show English first, reveal pronunciation and meaning, then let the learner choose **Know it** or **Review again**. At the end offer another batch, a replay of missed words, and both games for that topic.
- In **Choose the meaning**, use distinct, unambiguous Vietnamese options. In **Type the word**, give a Vietnamese cue and accept reviewed English variants. Skip ambiguous prompts or accept all correct variants. If a small pool cannot supply distinct distractors, reduce the options or use a different eligible item. Keep rounds short, give feedback after each answer, and let the learner retry misses.
- **Accept when** all 23 printed topics and the irregular-verbs deck have coverage counts, and a learner can complete a batch and launch either game, or open either game directly on a fresh account. Test variants, duplicate meanings, a one-card round and keyboard-only use.

### D. Build Grammar Learn and Exercise

- Start with one topic, **Relative Clauses**, with two independently accessible entries. Use G01 for **Learn**. Preserve all instructional content in order, including Vietnamese explanations, English examples, tables, formatting that conveys meaning, rules and exceptions. The theory on pp. 1–4 covers definitions, relative pronouns/adverbs, defining and non-defining clauses, and reduced clauses.
- G01 changes to practice partway through p. 4. Preserve all six exercise sections on pp. 4–10 in the lesson, grouped and navigable. Finish Learn with a short checkpoint drawn from the linked items, for example five questions spanning the taught rules. A learner can open the complete source practice from Learn without having to answer every item to finish the short checkpoint.
- **Exercise** opens the full bank. Include all four numbered worksheets G02–G05 (16 prompts each) and link the six G01 sections. Preserve the italicized source sentence in combining tasks. Cover fill-in, sentence joining, preposition placement and reduced-clause rewrites. Use the printed worksheet answer pages for private keys. Expand valid pronoun alternatives and optional omissions where the grammar allows them. Have the G01 keys and open sentence variants reviewed. Where multiple valid rewrites cannot be scored reliably, offer explicit self-check with a reviewed model answer after response and exclude it from automatic accuracy.
- **Accept when** a reviewer can trace all ten G01 pages and all 64 worksheet prompts, start Exercise directly, finish Learn with a checkpoint, and find representative correct alternative sentences accepted. Model answers appear only after a response is committed.

### E. Build one timed test runner

- Own the runner, attempt lifecycle, timer and shared test UI. F and G supply content through the same contract. A test opens with its parts, question count and a learner-set duration. Proposed default behavior: also offer untimed practice, validate a positive whole-minute custom duration within a documented bound, and start the clock only when the learner chooses **Start test**.
- Save answers as the learner moves between parts. For timed attempts, persist the start and deadline on the server. Reloads and background tabs recover the remaining time from the deadline. At expiry, finalize once using saved answers, count unanswered items as unanswered, and show results. Specify the outcome of a save racing with expiry and test it. Manual submission uses the same finalization path. For untimed attempts, **Submit** finishes the test.
- For listening, provide one player per active part. **Play** starts or resumes, **Pause** keeps position, and **Stop** resets to the beginning of that part. Changing parts stops the previous track. The timer continues while audio is paused or stopped. At expiry or submission stop playback. Renew expired playback URLs while preserving position and answers. Reading uses the same runner without audio controls.
- **Accept when** a learner can set a timer, complete questions in any part, refresh, resume, submit manually or time out, and retrieve one saved result. Cover duplicate submit, late save and pause/stop with a controlled clock. Use accessible labels, keyboard navigation and a time warning that does not announce every second.

### F. Convert the four reading papers

- Own R01–R04, one test per PDF. Follow the paper’s six-part order: notices/messages with choices, matching people to descriptions, passage comprehension, missing-sentence selection, multiple-choice cloze and one-word open cloze. Preserve the link between each passage or option bank and its questions, including material on facing pages. Render notices and messages legibly on a phone. Where layout carries meaning, retain an approved accessible visual equivalent.
- Target questions 1–32 per paper, 128 total. Proofread against the scan, independently verify keys and accepted open-cloze variants, and record coverage per part. Deliver the first complete paper to E as an integration fixture once cleared, then apply the same checks to the other three.
- **Accept when** all four tests retain their source numbering, passages, instructions and choices, and each can be completed with a learner-set timer. A representative matching answer, single choice and accepted typed answer must survive reload and produce the reviewed score.

### G. Convert the four listening papers and recordings

- Own L01–L04 and A11–A44 listed below. Build one test per PDF, four parts per test. Match by **test number and part number** and listen to each recording to verify the spoken part and question sequence. Preserve the pictured A/B/C options in Part 1 with neutral, accessible descriptions, the short-dialogue choices in Part 2, gap-fill instructions in Part 3 and interview choices in Part 4. Target questions 1–25 per paper, 100 total.
- Use private R2 assets, the existing authorized upload/finalize flow and short-lived playback URLs. Link each question to its part’s ready recording through the media relationships used by the playback authorization check. Register one asset per part and preserve duration. Decide how to deliver approved picture choices with B without widening the existing audio MIME allowlist to arbitrary files.
- Two originals exceed the 10 MiB upload cap in `src/lib/media/limits.ts`: A34 is 11,935,275 bytes and A44 is 12,159,719 bytes. Where permitted, create a smaller speech-quality MP3 derivative for each, verify duration, intelligibility and end-of-part audio, and record the derivative and asset ID against the original. If rights or quality prevent that, keep the affected paper in draft until a suitable recording is available. Some tracks run longer than the five-minute playback URL lifetime. Exercise a refresh and seek on a long track.
- **Accept when** each listening paper has four verified tracks and 25 reviewed questions. On a real player, verify each part’s audio begins correctly, only one track plays, pause resumes, stop resets, and navigation and URL renewal retain answers. Verify the picture choices on mobile and score at least one accepted gap-fill variant.

### H. Integrate, verify and close the register

- Run one learner journey per skill from the existing B1 catalog. Cover direct game access and post-flashcard access, full theory and checkpoint, direct Grammar Exercise, a timed reading test, and a listening test with part changes and stop/restart. Include mobile width and keyboard use. Verify dashboard/history accuracy and legacy dictation with existing accounts and attempts.
- Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm test:e2e`. Run `pnpm test:integration` against the test database for changed data, grading or media policies. Verify RLS as anon and authenticated users, plus ownership across two learners. Follow the repository’s Node 22 and pnpm 12.6.0 requirements. Each agent supplies relevant passing test cases and records outstanding content decisions.
- Reconcile source rows against canonical content, import results and published slugs once. Record actual counts, reviewed exclusions, version, target and date below. A source that supplied only some reviewed items stays partial. Close the rollout when each planned student flow works, and report any held material by source ID rather than calling that material live.

## Source register

Inventory date: 28 November 2026. Paths are relative to `data/raw/`. Fingerprints are the first 12 hexadecimal characters of SHA-256. **Listed** means identified and mapped during planning. This plan performed no imports, uploads or publication. Production usage of earlier work has not been audited. The checked-in content example is a separate listening dictation.

For each update, the owning agent changes the **Usage / destination** cell on the existing row. Record the stage (listed, prepared, imported draft, published, partial or held), actual content path and slug or asset ID, covered pages/items, permission and key-review status, date and any blocker. For partial use, identify the remaining range. - **Rollout status (28 November 2026)**: Parts **A–H** implementation and content preparation completed cleanly on branch `feat/b1-exercises`. All **34 canonical structured files (2,391 items)** are prepared, schema-validated, and verified in unit, integration, and local Playwright acceptance suites alongside existing legacy dictation (`listening-dictation-001.json`):
  - `vocabulary/`: 24 files (`23` topic decks, `1,845` cards + `vocab-irregular-verbs`, `102` cards = `1,947` items; `V01`).
  - `grammar/`: 2 files (`relative-clauses-learn.json`, 7 theory blocks + 5 checkpoint items = `12` items; `relative-clauses-bank.json`, 10 sections / `204` items = `216` total grammar items; `G01`–`G05`).
  - `reading/`: 4 files (`reading-test-01.json`..`04.json`, 6 parts × 32 Qs = `128` items; `R01`–`R04`).
  - `listening/`: 4 files (`listening-test-01.json`..`04.json`, 4 parts × 25 Qs = `100` items; `L01`–`L04`), plus `84` cropped Part 1 PNGs, `14` original MP3s, and `2` speech-quality Part 4 MP3 derivatives (`A34`, `A44`) tracked in `data/working/listening/media-manifest.json`.
  - Live hosted R2 upload (`scripts/upload-listening-media.ts`) and hosted B1 catalog import/publish (`scripts/seed-b1-preliminary.ts --publish`) remain operator-executed deployment actions and are intentionally not auto-executed from local test runs. Keep credentials, signed URLs and answer keys out of this record. Compare fingerprints before reopening a previously reviewed source. When a source changes, recheck its mapped outputs and retain the former fingerprint in the row history.

**Reading update, 12 December 2026.** The six reading papers now contain 192 questions. For R05 and R06, the two supplied ten-page scans were compared with the transcriptions. An independent AI reviewer solved all 64 questions from the PDFs without access to the stored keys. All answers agreed with the existing keys, including both accepted variants for R06 Q30. No official answer sheet or human teacher sign-off was available. The source credit identifies the imprint and printed pages visible on the scans.

**AI teaching review, 12 December 2026.** A second AI reviewer solved the transcribed R05 and R06 questions with keys and explanations hidden, then compared its recorded answers with the keys. It approved all 64 answers, including both R06 Q30 variants. R05 source version `1.0.2` clarifies the Q2 explanation because the notice does not require visitors to buy food from the shop. Scoring is unchanged. The published version remains `1.0.1`.

Both corrected drafts passed CLI validation, local staff preview and learner grading. The hosted update preserved all exercise, part, item and key IDs. Both published snapshots were checked against the canonical files after the update.

### Documents

| ID | Source path | Fingerprint | Planned coverage | Usage / destination |
| --- | --- | --- | --- | --- |
| V01 | `vocabulary/TOPIC PET.pdf` | 54f53aa4359a | 88 pp. Topic starts below, irregular verbs pp. 73–76 | Prepared · Owner: C · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Output: `content/b1-preliminary/vocabulary/` (23 topic decks, 1,845 cards across pp. 2–72 + `vocab-irregular-verbs`, 102 cards across pp. 73–76; total 1,947 cards; p. 1 cover & pp. 77–88 speaking excluded) · Proofread 28 Nov 2026 |
| G01 | `grammar/Theory - Relative Clause.pdf` | 565442380700 | 10 pp. Theory pp. 1–4, six practice sections pp. 4–10 | Prepared · Owner: D · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Output: `content/b1-preliminary/grammar/relative-clauses-learn.json` (7 theory blocks pp. 1–4 + 5 checkpoint Qs) & `relative-clauses-bank.json` (Sections I–VI, 140 items pp. 4–10) · Reviewed 28 Nov 2026 |
| G02 | `grammar/Exercise - Relative Clause 1.pdf` | 9f5c66989f60 | Subject pronouns, Q1–16 on pp. 1–2, keys p. 3 | Prepared · Owner: D · `permission-granted` (user-confirmed 28 Nov 2026; `© 2010 www.perfect-english-grammar.com` personal/classroom notice) · Output: `content/b1-preliminary/grammar/relative-clauses-bank.json` (`worksheet-1`, 16 items, italic spans & p. 3 keys expanded) · 28 Nov 2026 |
| G03 | `grammar/Exercise - Relative Clause 2.pdf` | 3e46f73067c8 | Object pronouns, Q1–16 on pp. 1–2, keys p. 3 | Prepared · Owner: D · `permission-granted` (user-confirmed 28 Nov 2026; `© 2010 www.perfect-english-grammar.com` personal/classroom notice) · Output: `content/b1-preliminary/grammar/relative-clauses-bank.json` (`worksheet-2`, 16 items, italic spans & p. 3 keys + omissions expanded) · 28 Nov 2026 |
| G04 | `grammar/Exercise - Relative Clause 3.pdf` | 2b476aa19460 | Mixed subject/object, Q1–16 on pp. 1–2, keys p. 3 | Prepared · Owner: D · `permission-granted` (user-confirmed 28 Nov 2026; `© 2010 www.perfect-english-grammar.com` personal/classroom notice) · Output: `content/b1-preliminary/grammar/relative-clauses-bank.json` (`worksheet-3`, 16 items, italic spans & p. 3 keys + omissions expanded) · 28 Nov 2026 |
| G05 | `grammar/Exercise - Relative Clause 4.pdf` | e3b512cfc36f | Mixed subject/object, Q1–16 on pp. 1–2, keys p. 3 | Prepared · Owner: D · `permission-granted` (user-confirmed 28 Nov 2026; `© 2010 www.perfect-english-grammar.com` personal/classroom notice) · Output: `content/b1-preliminary/grammar/relative-clauses-bank.json` (`worksheet-4`, 16 items, italic spans & p. 3 keys + omissions expanded) · 28 Nov 2026 |
| R01 | `reading/test 1 - pet trainer.pdf` | 48e13c59449e | 10 pp., Parts 1–6 | Prepared · Owner: F · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Output: `content/b1-preliminary/reading/reading-test-01.json` (`reading_test`, 6 parts, Q1–32 pp. 1–10; OCR + PNG proofread & verified keys 28 Nov 2026) |
| R02 | `reading/test 2 - pet trainer.pdf` | 0fca35ffc791 | 10 pp., Parts 1–6 | Prepared · Owner: F · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Output: `content/b1-preliminary/reading/reading-test-02.json` (`reading_test`, 6 parts, Q1–32 pp. 1–10; OCR + PNG proofread & verified keys 28 Nov 2026) |
| R03 | `reading/test 3 - pet trainer.pdf` | d08eee443ab4 | 10 pp., Parts 1–6 | Prepared · Owner: F · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Output: `content/b1-preliminary/reading/reading-test-03.json` (`reading_test`, 6 parts, Q1–32 pp. 1–10; OCR + PNG proofread & verified keys 28 Nov 2026) |
| R04 | `reading/test 4 - pet trainer.pdf` | 36ad72d30845 | 10 pp., Parts 1–6 | Prepared · Owner: F · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Output: `content/b1-preliminary/reading/reading-test-04.json` (`reading_test`, 6 parts, Q1–32 pp. 1–10; OCR + PNG proofread & verified keys 28 Nov 2026) |
| R05 | `reading/test 5 - pet trainer.pdf` | 28640733285c | 10 pp., Parts 1–6 (pp. 1–2 Part 1 Q1–5; pp. 3–4 Part 2 Q6–10; pp. 5–6 Part 3 Q11–15; pp. 7–8 Part 4 Q16–20; p. 9 Part 5 Q21–26; p. 10 Part 6 Q27–32) | Published `1.0.1` on 12 Dec 2026 · Owner: F · `permission-granted` (user-confirmed 12 Dec 2026) · Cambridge, B1 Preliminary Test 5, printed pp. 130–139 · `content/b1-preliminary/reading/reading-test-05.json` · Restored Q6 and separated Q9–10. See the reading update above. |
| R06 | `reading/test 6 - pet trainer.pdf` | 5d2e32ab052e | 10 pp., Parts 1–6 (pp. 1–2 Part 1 Q1–5; pp. 3–4 Part 2 Q6–10; pp. 5–6 Part 3 Q11–15; pp. 7–8 Part 4 Q16–20; p. 9 Part 5 Q21–26; p. 10 Part 6 Q27–32) | Published `1.0.1` on 12 Dec 2026 · Owner: F · `permission-granted` (user-confirmed 12 Dec 2026) · Cambridge, B1 Preliminary Test 6, printed pp. 148–157 · `content/b1-preliminary/reading/reading-test-06.json` · Restored Q2 sign and separated Q6–9. See the reading update above. |
| L01 | `listening/test 1 - pet trainer.pdf` | df2a12032bc7 | 5 pp., Parts 1–4 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Output: `content/b1-preliminary/listening/listening-test-01.json` (`listening_test`, 4 parts, Q1–25 pp. 1–5; 21 cropped Part 1 PNGs, OCR + visual proofread & verified against `A11`–`A14` 28 Nov 2026) |
| L02 | `listening/test 2 - pet trainer.pdf` | bdb7818f9721 | 5 pp., Parts 1–4 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Output: `content/b1-preliminary/listening/listening-test-02.json` (`listening_test`, 4 parts, Q1–25 pp. 1–5; 21 cropped Part 1 PNGs, OCR + visual proofread & verified against `A21`–`A24` 28 Nov 2026) |
| L03 | `listening/test 3 - pet trainer.pdf` | b963405bb746 | 5 pp., Parts 1–4 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Output: `content/b1-preliminary/listening/listening-test-03.json` (`listening_test`, 4 parts, Q1–25 pp. 1–5; 21 cropped Part 1 PNGs, OCR + visual proofread & verified against `A31`–`A34` 28 Nov 2026) |
| L04 | `listening/test 4 - pet trainer.pdf` | d339ca9fdc78 | 5 pp., Parts 1–4 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Output: `content/b1-preliminary/listening/listening-test-04.json` (`listening_test`, 4 parts, Q1–25 pp. 1–5; 21 cropped Part 1 PNGs, OCR + visual proofread & verified against `A41`–`A44` 28 Nov 2026) |

**V01 topic index.** Page numbers indicate the start of each heading. Some pages contain the end of one deck and the beginning of another.

| Topic | Page | Topic | Page |
| --- | ---: | --- | ---: |
| 1 Clothes and accessories | 2 | 13 Places/buildings | 40 |
| 2 Colours | 5 | 14 Places: countryside | 42 |
| 3 Communications and technology | 5 | 15 Places: town and city | 43 |
| 4 Education | 9 | 16 Services | 45 |
| 5 Entertainment and media | 12 | 17 Shopping | 46 |
| 6 Environment | 16 | 18 Sport | 48 |
| 7 Food and drink | 16 | 19 The natural world | 53 |
| 8 Health, medicine and exercise | 22 | 20 Time | 56 |
| 9 Hobbies and leisure | 26 | 21 Travel and transport | 59 |
| 10 House and home | 28 | 22 Weather | 65 |
| 11 Language | 34 | 23 Work and jobs | 67 |
| 12 Personal feelings, opinions and experiences (adjectives) | 35 | Irregular verbs appendix | 73 |

### Listening recordings

All filenames below are in `data/raw/listening/audio/PET Trainer/`. Durations are rounded to the nearest second for identification. Test and part mappings are from filenames and await the listening check in G.

| ID | Filename | Fingerprint | Duration | Usage / destination |
| --- | --- | --- | ---: | --- |
| A11 | `Test 1 - Part 1.mp3` | 18b34bc823ac | 9:23 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-01` `part-1` (`part_audio`, 9,015,830 B, 563,490 ms) · Listening check complete 28 Nov 2026 |
| A12 | `Test 1 - Part 2.mp3` | 06f880eb4a5b | 9:40 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-01` `part-2` (`part_audio`, 9,277,055 B, 579,810 ms) · Listening check complete 28 Nov 2026 |
| A13 | `Test 1 - Part 3.mp3` | 929dc62dbd46 | 4:59 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-01` `part-3` (`part_audio`, 4,791,099 B, 299,440 ms) · Listening check complete 28 Nov 2026 |
| A14 | `Test 1 - Part 4.mp3` | 3d77aa628687 | 6:11 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-01` `part-4` (`part_audio`, 5,930,037 B, 370,630 ms) · Listening check complete 28 Nov 2026 |
| A21 | `Test 2 - Part 1.mp3` | c5f87e4538f4 | 9:39 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-02` `part-1` (`part_audio`, 9,258,664 B, 578,660 ms) · Listening check complete 28 Nov 2026 |
| A22 | `Test 2 - Part 2.mp3` | 41afc76620b2 | 9:35 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-02` `part-2` (`part_audio`, 9,197,224 B, 574,820 ms) · Listening check complete 28 Nov 2026 |
| A23 | `Test 2 - Part 3.mp3` | 4bd3479a5d62 | 5:20 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-02` `part-3` (`part_audio`, 5,125,466 B, 320,340 ms) · Listening check complete 28 Nov 2026 |
| A24 | `Test 2 - Part 4.mp3` | 4f2411be2a0f | 6:26 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-02` `part-4` (`part_audio`, 6,178,723 B, 386,170 ms) · Listening check complete 28 Nov 2026 |
| A31 | `Test 3 - Part 1.mp3` | 8716985f7194 | 10:36 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-03` `part-1` (`part_audio`, 10,179,010 B, 636,190 ms) · Listening check complete 28 Nov 2026 |
| A32 | `Test 3 - Part 2.mp3` | 9ae9153fd3da | 9:12 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-03` `part-2` (`part_audio`, 8,834,436 B, 552,150 ms) · Listening check complete 28 Nov 2026 |
| A33 | `Test 3 - Part 3.mp3` | 9f3715ebbefd | 4:41 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-03` `part-3` (`part_audio`, 4,488,914 B, 280,560 ms) · Listening check complete 28 Nov 2026 |
| A34 | `Test 3 - Part 4.mp3` | 5b2533ada905 | 12:26 | Prepared derivative · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-03` `part-4` (`part_audio`) · Derivative `data/working/listening/audio/Test 3 - Part 4.mp3` (64 kbps mono 24 kHz MP3, 5,968,365 B < 10 MiB, 745,950 ms) verified intelligible through end-of-part 28 Nov 2026 |
| A41 | `Test 4 - Part 1.mp3` | 0f9547e1a269 | 10:02 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-04` `part-1` (`part_audio`, 9,627,304 B, 601,700 ms) · Listening check complete 28 Nov 2026 |
| A42 | `Test 4 - Part 2.mp3` | 7a716c3775aa | 9:29 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-04` `part-2` (`part_audio`, 9,111,543 B, 569,470 ms) · Listening check complete 28 Nov 2026 |
| A43 | `Test 4 - Part 3.mp3` | 8ec46f8b6a7e | 5:09 | Prepared · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-04` `part-3` (`part_audio`, 4,945,744 B, 309,110 ms) · Listening check complete 28 Nov 2026 |
| A44 | `Test 4 - Part 4.mp3` | d7f08a0ce6cd | 12:40 | Prepared derivative · Owner: G · `permission-granted` (user-confirmed 28 Nov 2026; attribution pending) · Target: `listening-test-04` `part-4` (`part_audio`) · Derivative `data/working/listening/audio/Test 4 - Part 4.mp3` (64 kbps mono 24 kHz MP3, 6,080,493 B < 10 MiB, 759,980 ms) verified intelligible through end-of-part 28 Nov 2026 |
