# PET Listening dictation implementation plan

## Release goal

An enrolled B1 learner can find the recording from a Listening paper, practise it one sentence at a time, resume later and repeat missed lines. A teacher can assign the same material using the existing whole-exercise flow. Completing dictation never submits a Listening paper or changes its score, timer or checkpoint.

Start with **Test 1, Part 1** in a controlled pilot. Approve it before producing the remaining 15 parts. The proposed default is independent, untimed practice after students have tried the paper. This is a teaching recommendation, not a prerequisite enforced by the site.

**Pilot accepted in the isolated test project.** Test 1 Part 1 revision 510 has 64 clips. The lesson and study transcript are enabled in the isolated test project. The course owner reported that all three B1 learners met the unaided tasks in P5 and at least two finished within 30 minutes. No blockers were reported. Desktop and phone-width browser checks passed. The course owner confirmed playback of clips 1, 32 and 64 in Chrome on a physical phone. The classroom report gives group timing thresholds. Individual completion times were unavailable.

Use the [operator guide](pet-listening-operations.md) to verify each revision. The private release register holds the evidence for the [release criteria](#6-release-criteria) and [definition of done](#7-definition-of-done). The pilot uses a 30-minute classroom budget per section.

### Isolated catalogue as of 29 December 2026

The course owner requested direct publication of Tests 2–4 in the isolated project, skipping the review pages. All 16 lessons and their study transcripts are enabled there. The new lessons received audio and coverage checks by Codex and GPT-6.2 Sol High agents. No teacher sign-off is implied for those checks. The final classroom trial, physical device evidence and production release remain separate milestones.

| Test | Part 1 | Part 2 | Part 3 | Part 4 | Total clips |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 64 | 60 | 32 | 49 | 205 |
| 2 | 70 | 69 | 26 | 46 | 211 |
| 3 | 66 | 61 | 28 | 43 | 198 |
| 4 | 63 | 63 | 31 | 46 | 203 |
| All tests | 263 | 253 | 117 | 184 | 817 |

The private register links each revision to its source and test evidence. Keep the recording, answer keys, timing sheets and student data outside Git.

## 1. Inventory and scope

The four definitions in `content/b1-preliminary/listening/` each have 25 questions and four part audio keys. All 16 keys match entries in the local `data/working/listening/media-manifest.json` and the referenced files match the recorded sizes. The manifest totals about 135 minutes including any instructions and repeats. This check does not establish remote availability or transcript accuracy.

| Part in each test | Source questions | What students practise | How to select lines |
| --- | --- | --- | --- |
| 1 | 1–7 | Distinguishing details and changes of mind | Cover all seven exchanges in order, including corrections and distractors |
| 2 | 8–13 | Following speakers' opinions and reasons | Cover all six dialogues, separating turns where possible |
| 3 | 14–19 | Catching names, times, dates and numbers | Split the talk at natural pauses and include surrounding context |
| 4 | 20–25 | Following longer answers and shifts of opinion | Keep interview questions and responses in order, splitting long turns by meaning |

Target one exercise per part, giving 16 exercises across 4 papers. A question may span many lines. Use titles like **PET Listening Test 1 · Part 1 · Dictation** and stable slugs like `listening-test-01-part-1-dictation`. Keep `b1-preliminary`, `LISTENING` and `dictation` as the course, skill and type. Preserve the existing seed dictation and all original tests.

Cover all unique dialogue and talks. If a part exceeds 200 items or the classroom timing check fails, divide it at conversation or topic boundaries. Give each section an explicit range and a stable suffix. Record the resulting count before batch production.

## 2. Prepare a teacher-reviewed pilot

1. **Confirm permissions.** The paper files say `permission-granted`. Check the source agreement separately for reuse of the recordings, transcription, graded feedback and student-visible study text. Record the reference, attribution, reviewer and permitted uses. Keep uncleared material offline. If study text cannot be shared, withhold study publication and verify that any permitted graded flow respects feedback rights. If necessary, use newly authored recordings clearly labelled as alternative practice.
2. **Resolve the recording.** Match the paper slug and part key to its exact audio object key. Verify the registered asset is ready, has a known duration and plays from private R2. Use the manifest's working copies for Tests 3 and 4 Part 4. Check alignment against the served version, especially near the end. Reuse existing assets without uploading copies. Signed playback grants access to the whole part, so a time range cannot conceal unseen material.
3. **Build a private timing sheet.** Use an approved script or transcribe the audio and have a teacher verify it. The local question OCR and answer keys are insufficient. Record test, part, question or topic, speaker, start and end milliseconds, exact spoken text, inclusion decision and reviewer. Mark directions, examples, silence, repeat announcements and duplicate plays as excluded. Keep one clean occurrence of each passage.
4. **Segment for B1 learners.** Start with one speaker and one sentence or meaningful clause per item, typically 4–12 words and 2–8 seconds. Keep names, phrasal verbs and numbers together. Listen to each clip in isolation and in sequence. Leave enough room for final consonants without revealing the next line. Flag overlapping or ambiguous speech for editorial review.
5. **Set a typing convention.** Preserve contractions and words actually spoken. Ignore case and punctuation using existing scoring. Test contractions, hyphens, spelling, dates and numbers against the current normalizer. Give a short instruction such as “Write numbers in words.” Do not assume digits and words match. Resolve disputed items before release and document any convention in the lesson.
6. **Check coverage.** Map every source exchange to its included item range. Have a second reviewer replay every line, compare text and timing, and sign off any exclusions. Use the pilot's actual line count, preparation time and learner completion time to estimate remaining work.

## 3. Turn approved lines into drafts

Use [the canonical format](../../docs/content-spec.md) and [existing importer](../../src/features/content/import-dictation.ts). For the pilot, prepare one JSON file by hand or export it from the timing sheet. For the remaining parts, add a small offline converter only if it saves repeat work.

- Input the reviewed rows, paper JSON and media manifest. Resolve the key from the paper. Reject mismatched paper, part, asset or duration. Keep review notes and speaker labels outside the grading text.
- Emit one JSON file per lesson with course, skill, type, slug, title, instructions, source, `audio.objectKey` and ordered items. Each item has `position`, `startMs`, `endMs`, `transcript` and `scoring` with `word_accuracy`, `ignoreCase` and `ignorePunctuation` enabled.
- Run the existing import schema plus checks for missing coverage, unreviewed lines, duplicate slugs, increasing non-overlapping times, bounds and 1–200 consecutive items. Flag repeated wording for review since speakers can genuinely repeat words.
- Keep recordings out of Git and PostgreSQL. Keep working transcripts and generated imports in approved private storage outside public assets. Use invented examples in automated tests. Retain a release register mapping source part, approved file version, exercise ID, revision and publication state.

Run these steps against the intended development environment with an authorized staff profile. Replace the placeholders before use.

```sh
pnpm content:validate <lesson.json> --actor <staff-uuid>
pnpm content:import <lesson.json> --actor <staff-uuid>
```

Open the returned draft in `/teacher/exercises/<exerciseId>` and preview the items. Teachers can also import the JSON at `/teacher/import`. Dictation imports are create-only and can leave a partial draft on failure. Inspect and repair that draft in the library before continuing. Never create a second slug just to bypass a duplicate.

After C1–C3 pass, publish in an isolated test course or environment using the editor or `pnpm content:publish <exercise-uuid> --actor <staff-uuid>`. Then explicitly choose **Publish study transcript** for that revision after permission review. Confirm one study line per item. Repeat approval after edits. Verify the independent practice entry appears for an enrolled learner. Lesson publication alone does not enable sentence practice. Follow section 7 before making lessons generally available.

## 4. Student and teacher experience

**Pilot.** Use the existing B1 Preliminary → Listening list and exercise page. The title identifies the matching paper and part. Ask learners to try the paper first, then open practice. They can study the approved transcript or type from audio, replay, check, revise and reveal after checking. Have them leave mid-exercise, resume, finish and review missed sentences.

**Before the full rollout.** Test whether students can find a named part quickly in a list with all lessons. If needed, group dictation by paper and order parts numerically on the [Listening skill page](../../src/app/(protected)/learn/courses/%5BcourseSlug%5D/%5BskillCode%5D/page.tsx). Reuse the exercise list's access, availability and progress handling. Use a tested mapping of stable slugs if available to the loader. Leave unrelated lessons visible. Keep links out of the timed runner. A persistent paper-to-lesson relationship can wait until staff need editable links.

**Scores.** Independent practice reports sentences correct on the first check divided by all sentences, including unresolved ones. A missed-line review preserves the original result. Classroom assignments retain whole-exercise word accuracy and existing review-release rules. Neither percentage is a PET test score. Use different recordings for unseen assessments once students have had study access.

## 5. Verification and release

| Check | Required evidence |
| --- | --- |
| Content | All intended passages represented once, every clip audible from first to last word, transcript and typing conventions approved |
| Unit | If adding a converter, cover wrong keys, out-of-range and overlapping times, gaps in positions, more than 200 items, missing review and deterministic output in `scripts/__tests__/`. Test any grouping under `src/**/__tests__/` |
| Integration | Verify shared media playback authorization, private keys, unpublished study text, revision changes, ownership and enrollment loss with anonymous and authenticated sessions. Ensure a change to a dictation leaves the source paper playable |
| Browser | Extend `tests/e2e/dictation-practice.spec.ts` with a synthetic shared recording and multiple nonzero offsets. Check discovery, replay, seek, URL renewal, save/resume, reveal, finish and review. Verify assignment grading and unchanged Listening history and checkpoints |
| Classroom | On phone and desktop, observe learners find Part 1, complete a dialogue and return to a missed line without assistance. Record confusing feedback, cut words, typing disputes and time to finish |

For implementation changes use Node 22 and pnpm 12.6.0. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration` against a configured test project, `pnpm build` and `pnpm test:e2e`. Enable `E2E_DICTATION=1` and `E2E_AUTH=1` with the required fixtures in an isolated test project. Confirm new tests are discovered and record pass, fail and skip counts. A skipped required scenario leaves the release blocked.

1. **Pilot** — approve Test 1 Part 1 only after editorial, access, playback and classroom checks pass.
2. **Complete Test 1** — prepare Parts 2–4 and resolve number formatting and long-turn issues before repeating the workflow.
3. **Expand** — release Tests 2, 3 and 4 one paper at a time. Validate each batch before import and check every published lesson using a student account.
4. **Correct issues** — pause study preview for a faulty transcript. For a faulty graded lesson, also withdraw the affected lesson from use using available staff controls. Preserve results and shared audio. Repair, revalidate, republish and approve the corrected revision. Pausing cannot undo earlier exposure.

No new exercise type, scoring engine, database migration or audio storage service is expected for the pilot. The outstanding inputs are permission evidence, verified timed transcripts and confirmation of live asset readiness.

## 6. Release criteria

### For every part and each of its sections

| ID | Acceptance criterion | Evidence and owner |
| --- | --- | --- |
| C1 | Recorded permission covers audio playback, transcription, grading, feedback and study display. Required attribution is present. A graded-only lesson or substitute recording cannot count toward the 16 original parts. | Course owner records the permission reference and approved uses before processing the recording. |
| C2 | Every unique passage appears once, in order. Every question maps to a passage and item range. The pilot covers all seven exchanges. No directions, examples or repeated plays enter grading. Every exclusion is explained. | A second teacher signs the coverage sheet and confirms zero unexplained gaps or duplicate passages. |
| C3 | Validation passes. The draft matches the approved source asset and item count. Positions run from 1 to N, with 1–200 items, one private key per item and `0 ≤ startMs < endMs ≤ durationMs`. Adjacent items never overlap. No partial or duplicate draft remains for this slug. | Operator records the validation output and compares the saved draft with the approved sheet. |
| C4 | A second reviewer plays **every** served clip in isolation and sequence. All words are audible, no neighbouring words intrude, and the approved wording matches the speech. Every canonical response passes. Any exceptions to the suggested clip length have a recorded teaching reason. | Teacher records reviewed clips / total, with 100% reviewed and zero unresolved wording, scoring or boundary defects. |
| C5 | Lesson and study publication refer to the same revision. Each item has exactly one ordered study line. An enrolled learner opens the correct part and plays the first, middle and last clips on both phone and desktop. | Operator records revision, device, browser and results per lesson. Repeat on the target site after publication. |

### For the pilot and each release batch

Run the [existing practice acceptance tests A1–A11](acceptance-tests.md) plus the following scenarios. The engineer records results against the tested build. The teacher owns P5.

| ID | Test | Passing result |
| --- | --- | --- |
| P1 | Finish four synthetic lines with one first-check match, one later correction, one reveal followed by a correct answer and one unresolved line. Complete the review. | Summary shows 25%, one in each category. Review contains exactly the last three lines. The original result stays unchanged. |
| P2 | Save a partial line, refresh, interrupt audio renewal, retry a check and finish after simulated lost responses. | The same line and latest saved draft return. Only the selected clip plays. No duplicate check or completed attempt appears. |
| P3 | Try anonymous, unenrolled, revoked and other-student access, a paused study revision and an assignment before review release. Inspect server responses and database reads. | No unauthorized new playback URL, transcript, session or result is issued. Private keys never appear in learner payloads. Start without preview fetches no transcript. Reveal requires a check. Owners retain permitted historical results. |
| P4 | Save a Listening checkpoint, practise dictation, then reopen the paper. Separately assign dictation and submit three matching words out of four expected. | Paper answers, checkpoint, deadline and attempt count are unchanged by practice. The timer follows normal elapsed time. The teacher sees 75% word accuracy. Assignment review respects release settings. |
| P5 | Have three B1 learners try a named part from the Listening list without coaching. Include phone and desktop across the group. Use a planned missed line for review. | All three open the correct part within 30 seconds, complete one exchange, resume a saved draft and find the missed line unaided. At least two finish the assigned section within the teacher's lesson time budget recorded before testing. Record anonymous timings and blockers. |

If discovery fails, revise grouping or labels and retest with the full planned list. If timing fails, split the section and repeat coverage, playback and classroom checks. Keep all unique speech.

## 7. Definition of done

Use a private release register with one row per lesson revision. Record paper, part, section, exercise ID, revision, environment, build, test date, reviewer names, criterion results, evidence links and open defects. Use **Pending**, **Pass** or **Fail**. Missing evidence means Pending. Keep credentials, signed URLs and student identities out of the register.

- [x] **Ready for content work.** The course owner approves C1 and the operator verifies the exact playable asset and duration. The teacher records the class time budget and typing convention.
- [x] **Pilot accepted.** Test 1 Part 1 passes C1–C5 in the test environment, A1–A11, P1–P5 and the engineering checks in section 5. The teacher and engineer sign the tested revision. Record actual preparation and completion times before scaling.
- [ ] **Paper accepted.** All four parts and any split sections pass C1–C5. The coverage sheet accounts for questions 1–25. The batch passes A1–A11 and P1–P5. The operator verifies that pausing a study revision blocks new study access while preserving history and source paper playback.
- [ ] **Released.** Publish only approved revisions to the target course. Repeat C5 there and verify that an enrolled test account can save, resume and finish each lesson. Confirm the original paper still opens. Record publication dates and results. Apply the same checks if releasing the pilot separately.
- [ ] **Project complete.** All 16 source parts across four papers are released, covering 100 question references. Any split sections are included in the register. Repeat P5 against the complete catalogue. The teacher and engineer sign the final register with no failed or pending required checks.

**Stop at the current stage** if any check due at that stage is failed or pending. If a live check fails, contain the affected lesson as described in section 5, record the defect and owner, and verify containment. Recheck the corrected revision and repeat affected regression tests before restoring access. A shared player, scoring or authorization defect blocks every affected lesson.
