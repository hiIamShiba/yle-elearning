# PET Listening dictation operator guide

Keep timing sheets, keys, review notes and exports in private storage. Use the [release criteria](pet-listening-plan.md#6-release-criteria) for every revision. The teacher preview works before publication. It does not create a practice session or record a score.

## Review the pilot

Open the unpublished lesson from the teacher library, choose Preview, then Show grading key. Play each numbered clip and compare it with the original exchange. Check adjacent items for lost consonants and words from the next speaker. The same segment player handles teacher and student playback. Only one clip plays at a time.

The private pilot workspace is under `data/working/pet-dictation/` on the authoring computer. Open `teacher-review.html` there to compare local clips with surrounding audio and record decisions. Export the report before changing browsers. Every reported fix needs a new check against the saved revision. The report records observations only. It does not authorize publication.

## Prepare an import from a reviewed sheet

Use a JSON timing sheet for one complete part. The synthetic examples in [the converter tests](../../scripts/__tests__/build-listening-dictation.test.ts) show the exact field types. The following rules apply.

1. Copy `paperSlug`, `partKey`, `objectKey` and `durationMs` from the paper and corresponding audio manifest entry. Check the actual registered asset against both. Specify the typing convention in `instructions`.
2. Record the permission reference, reviewer, attribution and all five uses in `permission`. The converter appends attribution to the instructions. Only record permission supported by the course owner's evidence.
3. In `rows`, account for every millisecond from zero through the recording duration. Each interval has `startMs`, `endMs`, `reviewer` and `include`. An excluded interval needs a reason. An included interval needs a speaker, transcript, passage ID and consecutive position beginning at 1. Keep speaker names outside the transcript. Optional notes are private.
4. In `passages`, map each source question to an ordered range of included positions. Parts 1 and 2 use one exchange per question. Parts 3 and 4 can include contextual passages with no question. If splitting, define consecutive `sections` by first and last passage IDs. Every section must fit within 200 items.
5. Record the independent reviewer's name in `coverageReviewer` only after coverage review. Review any repeated wording flagged by the converter. Structural validation cannot establish what is audible or prove permission.

Run from the repository root under Node 22. Supply an existing private parent folder and a new output directory outside the checkout.

```powershell
node --import ./scripts/content-loader.mjs scripts/build-listening-dictation.ts $sheet $paper data/working/listening/media-manifest.json $output
pnpm content:validate $lesson --actor $staffId
```

The output contains one canonical file per lesson plus a private `review.json`. Never import the review file. For a **new** lesson use `pnpm content:import $lesson --actor $staffId`. For the existing pilot, compare the approved export to the saved draft and repair discrepancies in the editor. Imports do not overwrite a draft.

## Verify the site

Use an isolated project. On PowerShell, scope these environment settings to the test session. Supply a unique, unused test email prefix ending in a hyphen, with no real accounts under it. The test teardown removes accounts and media using that prefix.

```powershell
$env:RUN_INTEGRATION = "1"
pnpm test:integration
$env:E2E_EMAIL_PREFIX = "e2e-pet-$([guid]::NewGuid().ToString('N').Substring(0,8))-"
$env:E2E_AUTH = "1"
$env:E2E_DICTATION = "1"
$env:E2E_MEDIA = "1"
$env:E2E_CLASSROOM = "1"
$env:E2E_PET_PREVIEW = "1"
pnpm test:e2e --workers=1
```

The opt-in preview scenario needs the seeded staff credentials and the unsplit Test 1 Part 1 draft. It checks the first, middle and last offsets at 360 and 1280 pixels. Set `E2E_PET_ALL_CLIPS=1` for a full desktop pass. A successful seek and stop cannot establish spoken accuracy. The shared-recording browser fixture uses synthetic content to test learner checks, recovery, scoring and paper isolation. Always check the actual published revision separately as an enrolled learner.

## Classroom observation

After content approval and isolated study publication, use three B1 learners across phone and desktop. Give each learner the same task without demonstrating navigation. Start at the Listening list, find Test 1 Part 1, complete the first exchange, resume a saved draft and return to a planned missed line. Allow 30 minutes to finish the section. Record anonymous learner codes, device, seconds to open, unaided outcomes, minutes to finish and any confusing wording. All three must open the correct part within 30 seconds and complete the navigation tasks unaided. At least two must finish within budget. Retest failures before expanding.
