# Implementation plan

| Order | Deliverable | Exit condition |
| --- | --- | --- |
| 1 | Define and migrate the study transcript, independent session and per-item records. Add validation, author opt-in and a repeatable way to publish the approved B1 pilot. Document the study/assessment distinction in the content and security contracts. | Existing content still loads. Only the opted-in sample exposes a study transcript to eligible learners. |
| 2 | Implement start/resume, save draft, load transcript, check, reveal and finish. Reuse the current normalization, alignment, media authorization and completed-attempt conventions. | Owner/access, grading, stale-write and idempotency tests pass. The check payload contains only safe feedback. |
| 3 | Build the Full transcript and Dictation tabs. Wire ordered playback, focused sentence entry, partial hints, replay, reveal and skip. | A learner completes the worked example on a phone or with a keyboard and returns from either tab without losing their place. |
| 4 | Add the summary, saved history and missed-sentence review. Keep first-check performance and transcript exposure visible. | Counts reconcile to total items. Review leaves the original result intact. |
| 5 | Run the [acceptance suite](acceptance-tests.md) and pilot the three-sentence exercise. Observe whether learners can correct a line after a cue, before revealing it. | End-to-end and access checks pass. Review pilot outcomes separately for sessions that opened the transcript before practice and those that went directly to Dictation. |

**Rollout.** Enable by exercise revision. If the pilot needs to be paused, stop new sessions on that revision and keep stored results readable. Expand to more recordings after validating the sentence practice flow. Teacher-configurable preview, additional recordings and timed automatic replays are later work.
