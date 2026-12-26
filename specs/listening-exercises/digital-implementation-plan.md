# Digital Listening implementation plan

**Goal** — Deliver the [four sample layouts and Play overlay](interface-reference.md) for all four B1 Listening papers. Follow the [digital test lifecycle](../digital-test-lifecycle.md). One Play action starts continuous audio. Navigation is independent, interruptions recover from automatic checkpoints, and only the end of the full recording locks the answers and opens confirmation.

**Delivery order** — Start L1 and L2 together. Prove L3–L4 with four short test tracks before integrating the L5 question views. L6 handles the cutoff and submission. Complete L7 before enabling the new flow. Listening has its own release decision. Share the frame, navigation, confirmation and score components described in [Reading step R2](../reading-exercises/digital-implementation-plan.md) (`src/features/exercises/test-runner/paper-navigation.ts`, `PaperConfirmation.tsx` and `PaperResult.tsx`). Keep playback and Reading timing independent.

## Confirmed Implementation Decisions

These decisions settle the open Listening choices in the shared lifecycle, interface reference and implementation stages below. They apply to new digital Listening attempts only.

| Interaction | Decision |
| --- | --- |
| Checkpoint cadence | Persist playback checkpoints every 5 seconds while playing (coalesced; never on every `timeupdate` tick), plus immediate durable updates on Play start, track transitions, question navigation, bookmark changes, loss of visibility (`hidden`), interruption/stall and final audio end. |
| Sustained stall editing | Keep answers editable with a save warning while buffered audio continues offline. During a sustained playback stall, suspend answer editing and show a recoverable stall state with a retry action (never opening confirmation). Resume editing once playback recovers. |
| Navigation states & part selection | Mirror digital Reading — teal `#007E86` / `#D9F1F2` for the current question, and distinct accessible colors plus non-color indicators and labels for answered, unanswered and bookmarked states (independent and composable). Clicking a part returns to the last question visited in that part, or its first question on the first visit; clicking a question number jumps directly there. Navigation never alters audio, and audio never changes the visible question. |
| Server-side timing, lock & progress guards | Digital Listening attempts set `durationMinutes = null` and `expires_at = null`, disabling the 30-minute deadline. The server rejects direct early finalization before lock and rejects post-lock answer writes or replacement finalization payloads. The lock transaction validates the final track identity against the paper's ordered media sequence and checks plausible progress bounds (acknowledging that playback reports are client evidence). |
| Part-score receipts | Store a server-computed per-part score summary (`7 / 6 / 6 / 6`, total `25`) in the submission receipt mapped by item ID in the same paper revision, while preserving backward compatibility for legacy receipts and existing history and review-release checks. |
| Rollout & manual audio audit gate | Gate new digital Listening starts behind a server-checked slug allowlist (`DIGITAL_LISTENING_SLUGS`) so each paper is enabled only after its four tracks pass human listening audit. Rollback disables new digital starts while keeping checkpoint resume, locked confirmation and receipts working for attempts already underway. |

## Definition of Done

Each stage includes passing tests for its acceptance checks. Release all four papers only when the following evidence is recorded.

- [ ] **Content, media audit & entry** — All 100 items, 84 pictures and 16 recordings map completely across the four papers. Missing required audio blocks Play. The legacy two-part fixture and prior practice attempts keep the generic runner. Each paper has a signed-off human listening audit across joins and endings before its slug is enabled.
- [ ] **Continuous playback & checkpoints** — One Play gesture starts a four-track sequence with speaker volume control only and no pause, seek, replay, speed or track controls. Navigation never alters audio. Checkpoints persist on the 5-second cadence plus immediate events, with a single active tab owner and stale-tab/duplicate-start rejection.
- [ ] **Recovery & resilience** — Mid-track reload, reconnect after offline edits or stalls, expired URL renewal / simulated 403 recovery, locked-attempt resume and offline final-end lock retry all recover without restarting or grading early.
- [ ] **Four question layouts (L5)** — Desktop layouts match `1920 × 1080` and the Play overlay matches `1919 × 910`. Late Part 1 image URL renewal works. Part 2 respects authored breaks. Part 3 renders inline numbered gaps with the centered number never stored, preserving Paper 3's non-gap line and Papers 1–2 website/email fragments. Part 4 scrolls targets into view clear of the footer and arrows. Both early finish controls show the wait notice.
- [ ] **Atomic cutoff, lock & submission (L6)** — Final track end synchronously captures the latest response snapshot including pending edits and cleared fields, disables editing immediately, commits the lock idempotently in one transaction, rejects early/post-lock mutations, displays omissions only when unanswered > 0, and grades once on explicit **Submit test** with part scores (`7/6/6/6`) and total out of `25`.
- [ ] **Access, RLS & compatibility** — Checkpoint reads are owner-only and writes are server-managed, enforcing ownership, enrollment, assignment scope, revision and media bounds. Answer keys remain private before grading. RLS is tested as `anon` and `authenticated`. Saves past minute 30 succeed while playing. Generic timed tests and Reading retain their behavior.
- [ ] **Automated evidence, accessibility & rollout** — Verify desktop, `375 px`, `320 px`, `200%` zoom, keyboard, touch, visible focus and screen-reader notices. Pass `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:integration` and `pnpm test:e2e` on Node 22 and pnpm 12.6.0 with an isolated configured project and `E2E_AUTH=1`. Record collected, passed and skipped counts. Pilot one verified paper and verify rollback before expanding to all four.

## L1 · Audit the recordings and question model

The four [local papers](../../content/b1-preliminary/listening) each reference four separate recordings. The local preparation manifest at `data/working/listening/media-manifest.json` gives these durations when matched by object key. These are metadata sums. Verify actual playback before release.

| Paper | Tracks | Combined length | Beyond current 30-minute default |
| --- | --- | --- | --- |
| 1 | 4 | 30:13.37 | 0:13.37 |
| 2 | 4 | 30:59.99 | 0:59.99 |
| 3 | 4 | 36:54.85 | 6:54.85 |
| 4 | 4 | 37:20.26 | 7:20.26 |

- [ ] Verify all 16 approved assets in part order. Listen across each join and through each ending. Record start cues, repeats, long silences, closing instructions, mismatches and missing media by stable asset ID. Check whether a track already includes a checking interval. Never add an extra interval. Resolve content issues with authorized sources before enabling an affected paper.
- [ ] Remove obsolete per-part playback instructions from the digital presentation. Do not edit private keys, rewrite published papers in place, commit recordings or expose storage credentials. Keep private R2 delivery and the existing permission checks.
- [ ] Add a validated Listening presentation model under [listening](../../src/features/exercises/listening) using the existing [structured loader](../../src/features/exercises/structured/loader.ts). Order parts and items by position. Bind Q1–25 to item IDs, counts 7/6/6/6, three choices in Parts 1, 2 and 4, and six short answers in Part 3. Build a separate ordered list of the four media IDs and durations.
- [ ] Apply the new flow only to eligible B1 papers. Retain the existing generic runner for the [two-part fixture](../../src/features/exercises/contracts/fixtures/listening-test.example.json) and prior practice attempts. An eligible paper with missing required audio must surface an error before Play.

**Exit check** — Account for 100 items, 84 picture options and 16 recordings. Verify that every mapping is complete. No digital Listening attempt uses the existing 30-minute deadline.

## L2 · Persist an automatic checkpoint

Use [dispatch-runner](../../src/features/exercises/dispatch-runner.tsx), [actions](../../src/features/exercises/test-runner/actions.ts), [lifecycle](../../src/features/exercises/test-runner/lifecycle.ts) and [types](../../src/features/exercises/test-runner/types.ts) to start or recover a single authorized attempt. Derive eligibility on the server. Set the digital Listening duration to null and use the audio lifecycle instead of the general countdown.

**Proposed storage design** — Add a migration for one checkpoint per attempt linked by its UUID. Keep the existing timed-test ownership and answer tables. Store the current playback state separately from the visible question. Avoid storing signed URLs or duplicating answer keys.

| Checkpoint field group | Purpose |
| --- | --- |
| Attempt, paper revision or ordered media identity, revision counter, server update time | Prevent applying old data to another learner, attempt or changed recording. Reject stale writes. |
| Phase, track index, media ID, offset in milliseconds | Restore the exact track and last saved position. Distinguish waiting for Play, in progress, interrupted and locked for confirmation. |
| Current question ID, bookmarked item IDs, volume | Restore the independent question view, flags and volume. Never infer audio position from the active part. |
| Last accepted answer revision and lock time | Associate progress with durable answers and prevent post-cutoff edits. Use the existing submission receipt for completion. |

- [ ] Enable RLS and grant only the needed privileges in the migration. Provide owner-only reads and server-managed writes. Use authenticated server actions, validated input, ownership, enrollment, assignment, item membership, media bounds and allowed transition checks. Protect save, lock and finalization with the same attempt lock and revision checks. Regenerate [database types](../../src/lib/supabase/database.types.ts).
- [ ] Keep the current 350 ms answer autosave. Propose a playback checkpoint every five seconds plus immediate updates on track transitions, navigation, bookmark changes, loss of visibility, interruption and final audio end. Coalesce frequent events. Commit the newest answer revision and checkpoint consistently. Avoid a database write on every playback tick.
- [ ] Keep an attempt-scoped local recovery copy for unacknowledged edits and playback progress. Restrict it to the signed-in learner and current paper revision. Clear on acknowledgement, sign-out or completion as appropriate. Validate it against the last server revision on reconnect. Never let an older tab roll audio backward, overwrite newer edits or reopen a locked attempt.
- [ ] Use one active playback owner per attempt. Reject stale writers after a tab takeover. If the revision changes underneath a recovery attempt, reload the authoritative phase and preserve pending edits for reconciliation. Keep interrupted attempts discoverable on the existing learner entry route.

**Exit check** — A second learner cannot read or change the checkpoint. A duplicate start, late network response or old tab cannot create a second sequence. An acknowledged end state always resumes in confirmation.

## L3 · Implement the playback controller

Create an attempt-level controller under [listening](../../src/features/exercises/listening). Mount it above the question renderer. Reuse [audio-state helpers](../../src/features/exercises/test-runner/audio-state.ts) and authorized renewal from [PartAudioPlayer](../../src/features/exercises/test-runner/PartAudioPlayer.tsx). Keep that player's manual controls limited to the legacy flow.

| Event | Action | Invariant |
| --- | --- | --- |
| Fresh entry | Load Q1 behind the dimmed overlay with white headphones, warning and one teal **Play** button. Prepare the authorized attempt and first source before enabling Play. | No audio or answering before the deliberate action. |
| Play | Start from the user gesture. Disable repeated activation. Wait for successful playback before removing the overlay and revealing active controls. | A rejected start stays recoverable without consuming a second attempt. |
| Playing | Show real playback status and a labelled speaker volume control. Keep the audio owner mounted across all navigation. | No student pause, seek, replay, rewind, speed or next-track action. A question jump leaves audio unchanged. |
| Track 1, 2 or 3 ends | Start the next prepared source automatically and checkpoint its identity. Ignore duplicate events from older sources. | The question does not move. No confirmation or new Play screen between tracks. |
| Checkmark or Next at Q25 while playing | Show the wait notice in an accessible status region. | Playback, navigation and editing continue. No submission is queued. |
| Final track ends | Run the L6 cutoff once, even when an earlier question is visible. | No checking interval, no replay and no automatic grading. |

Refresh each protected source as needed before use, including after a long wait on the overlay. Prepare the next recording ahead of the join. Keep the current audio running during URL rotation whenever possible. Where a reload is necessary, restore the same media ID and offset. Guard callbacks by attempt and track generation. A failed request, decode error, network stall or stale end event must never advance the queue.

**Exit check** — Run all four sources in order while jumping Q1 → Q25 → Q8. Change volume across a join. Confirm one audio stream, no duplicated material and no unintended question movement. Measure join delays on representative devices.

## L4 · Recover after refresh or disconnection

1. [ ] On entry, authenticate and load the active attempt, answers, phase and latest valid checkpoint before mounting the fresh Play overlay. A submitted attempt uses its saved result. A locked attempt goes straight to confirmation.
2. [ ] For interrupted playback, renew access to the saved track, wait for media readiness and restore the saved offset, volume, question and bookmarks. Resume automatically where possible. If the device requires a gesture, offer a single **Continue listening** action at the saved offset. Never present a restart or position selector.
3. [ ] If the connection drops but buffered audio continues, retain new edits and updated position locally. Show a save warning. If playback stalls, use a recovery state with a retry action and preserve the position. Proposed policy is to suspend editing during a sustained stall and resume it with playback. An interruption cannot open confirmation.
4. [ ] On reconnection, reconcile pending changes in revision order and refresh media access. If audio ended offline, keep the terminal snapshot locked locally and retry the server lock before submission. If both local and server recovery fail, offer a recoverable error rather than silently restarting or grading.

**Exit check** — Refresh mid-track after jumping to another part, disconnect during a save, expire a URL at a join, reopen a locked attempt and repeat with a stale tab. Measure recovery against the last acknowledged checkpoint. A hard interruption can lose progress since the last durable write. Record that gap and refine the proposed cadence as needed.

## L5 · Render four question layouts

Build a proposed `ListeningPaperWorkspace.tsx` under [listening](../../src/features/exercises/listening). Present the academy header, instructions, one current bookmark, lower-right arrows and four-section footer. Match the [measurements](interface-reference.md) at 1920 × 1080 and the start overlay at 1919 × 910. Omit unrelated header tools. Prevent the surrounding [AppShell](../../src/components/app-shell.tsx) from taking focus or narrowing the paper.

| Part | Work | Regression check |
| --- | --- | --- |
| 1 · Q1–7 | Show one prompt, three uncropped illustrations and centered radios underneath. Keep accessible descriptions, tap targets and source order. Stack on narrow screens. Renew expired picture URLs when returning late to an unseen question. | Three images visible per question, 21 across the part. Select, change and return without restarting audio. |
| 2 · Q8–13 | Show one situation and prompt above three selectable text rows. Respect authored breaks. Keep necessary labels consistent with instructions. | Q7 → Q8 and Q13 → Q14 replace the task and instructions only. |
| 3 · Q14–19 | Render title, contextual prose and all six inline fields once. Bind by printed gap number to stable item ID. Preserve the extra non-gap line in paper 3 and website/email fragments in papers 1 and 2. | Jump to Q17, type through autosave and clear. The centered number is never stored. Test all 24 fields across the four papers. |
| 4 · Q20–25 | Render the interview introduction once above six three-choice groups. Scroll a numbered target into view with sufficient space above footer and arrows. | Reach Q25 by keyboard, verify early finish is blocked, return to Q20 and preserve both selections. |

Use the same response counts, focus rules and independent bookmark styling as Reading. Previous is disabled at Q1. Test Q7/8, Q13/14 and Q19/20 in both directions. The player remains mounted throughout.

**Exit check** — Traverse Q7↔Q8, Q13↔Q14 and Q19↔Q20 in both directions without interrupting audio or changing the active track. Verify all 24 Part 3 fields never persist their centered gap number, test late Part 1 image URL renewal, and verify Part 4 Q25 scrolls clear of the footer and arrows on desktop, `375 px` and `320 px`.

## L6 · Lock the last answer, then submit

- [ ] On the valid final end event synchronously capture the latest response map including pending text and cleared values. Disable editing immediately. Cancel the debounce, order in-flight saves and commit the final snapshot plus lock in one transaction. Handle retries idempotently. A late autosave cannot replace that snapshot.
- [ ] In the migration, guard the existing timed save and submit paths for digital Listening attempts. Reject direct early finalization and writes after lock, including finalization payloads containing replacement responses. Check expected media sequence and plausible progress server-side. Playback reports are client evidence and cannot prove that the learner listened.
- [ ] Show confirmation immediately, with a warning only for unanswered items. Offer no return to editing. Disable submission while the lock is pending. Show retry on failure. On explicit **Submit test**, grade the locked responses server-side once. Reuse the existing receipt, release checks and history. Show one completion screen with correct counts out of 7, 6, 6 and 6 plus the total out of 25.

**Exit check** — Type the last character in Q14 just before the final track ends while another save is in flight. Simulate a failed lock, retry, reload, then double-click Submit. Verify the last character, warning count, four scores, total and one saved result.

## L7 · Verify and release Listening independently

- [ ] Extend [content tests](../../src/features/exercises/listening/__tests__/listening-content.test.ts) and [runner tests](../../src/features/exercises/test-runner/__tests__) for model validation, checkpoint reconciliation, track sequencing, stale callbacks, URL rotation, count rules, lock races and part scores. Use controlled audio events for deterministic tests.
- [ ] Extend [integration coverage](../../src/features/exercises/test-runner/__tests__/timed-test.integration.test.ts) for ownership, duplicate starts, stale tabs, lock retries and explicit finalization. Exercise RLS as anonymous and authenticated users. Verify the server still accepts answers past minute 30 while the final recording is playing.
- [ ] Update [listening.spec.ts](../../tests/e2e/listening.spec.ts) with four distinguishable short test tracks. Replace manual Play/Pause/Stop and simultaneous-image expectations. Exercise both early finish controls, recovery, a simulated 403, one real final end, failed saves, submission and history. Keep [generic timed tests](../../tests/e2e/timed-test.spec.ts) and [Reading regressions](../../tests/e2e/reading.spec.ts) green.
- [ ] Verify desktop, 375 px and 320 px widths, 200% zoom, keyboard, touch, visible focus and screen-reader notices. Run a full-length approved paper through minute 30 and every join. Check volume, backgrounding, media renewal, the final spoken cue and the exact transition to confirmation.
- [ ] On Node 22 and pnpm 12.6.0 run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:integration` and `pnpm test:e2e`. Use an isolated configured project with `E2E_AUTH=1`. Record collected, passed and skipped counts. A skipped authenticated test does not verify playback or recovery.

Deploy compatible checkpoint storage and server guards before enabling new starts. Pilot one verified paper, then expand to all four after their media audits pass. For rollback, disable new digital Listening starts while retaining checkpoint resume, locked confirmation and receipt support for attempts already underway.
