# Dictation practice upgrade

**Status — implemented for the local B1 pilot.** Learners can read and listen to the full conversation first, or go straight to transcribing one sentence at a time. After a check, they can replay the difficult line and revise it before revealing the words. The [walkthrough](../../docs/manual-testing.md#student-learning) covers both entry points.

| Document | Use it to |
| --- | --- |
| [Learner experience](learner-experience.md) | Design the two tabs, feedback, navigation, and results. |
| [Technical specification](technical-spec.md) | Implement session persistence, server-side checks, transcript access, and history. |
| [Implementation plan](plan.md) | Sequence the work and define the first release. |
| [Acceptance tests](acceptance-tests.md) | Verify the learner journey, access boundaries, and recovery paths. |

The pilot covers independent practice with the [three-sentence B1 sample](../../content/b1-preliminary/listening-dictation-001.json). Existing assigned dictations use their current submission flow. Teacher-enabled preview is a subsequent opt-in. The design reference is the sentence-level interaction in [DailyDictation](https://dailydictation.com/exercises/english-conversations/8-no-questions.406/listen-and-type). Use the platform's own content and academy design.
