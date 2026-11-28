# Spec — Dictation Exercise Flow (Phase 03)

Status: draft (confirm payload names at phase start).  
See the [Dictation engine design](../docs/superpowers/specs/2026-10-12-phase-03-dictation-engine-design.md).

## 1. Routes

| Route | Access | Purpose |
|---|---|---|
| `/learn` | authenticated | course/skill entry (minimal for Phase 03 if needed) |
| `/learn/exercises/[exerciseId]` | authenticated + published | run dictation exercise |
| `/learn/exercises/[exerciseId]/results/[attemptId]` | owner | attempt result (or inline result state) |

Generic paths — no `/pet/...` segment (PET is data).

## 2. Data loaded for the exercise (server)

Permitted payload to client:

```ts
type DictationExercisePayload = {
  id: string;
  title: string;
  instructions: string | null;
  settings: { /* non-secret exercise settings */ };
  items: Array<{
    id: string;
    position: number;
    prompt: string | null;
    segment: {
      mediaSegmentId: string;
      startMs: number;
      endMs: number;
      audioUrl: string;        // short-lived presigned URL
      expiresAt: string;
    } | null;                  // or per-exercise single audio + item range
  }>;
};
```

Forbidden in payload: transcripts, `answer_keys`, normalized expected words, scores.

## 3. Component boundaries

```text
src/features/exercises/dictation/
  DictationExercise.tsx    # client orchestration: items, submission state
  DictationPlayer.tsx      # audio element, play/replay current segment, keyboard controls
  DictationItem.tsx        # accessible textarea/input for one item
  scoring.ts               # pure (server-imported)
  normalization.ts         # pure
  types.ts
```

- Server Component loads payload and renders `DictationExercise` (client boundary for interactivity only).
- Player: play/pause/replay without navigation; respects segment start/end when audio is one file with ranges; keyboard operable (Space/Enter on focused control).
- Text field: native `<textarea>` or `<input>` with label; visible focus.

## 4. Submission contract

Single Server Action for MVP: submit **whole exercise** (all items at once) — simpler state; per-item submit only if UX review demands (confirm at phase start; default = whole exercise).

```ts
// input (Zod)
type SubmitDictationInput = {
  exerciseId: string;
  answers: Array<{ exerciseItemId: string; response: string }>;
};

// output
type SubmitDictationResult = {
  attemptId: string;
  score: number;                 // attempt-level 0..1
  maxScore: number;              // 1 (percentage) — align with scoring spec
  items: Array<{
    exerciseItemId: string;
    score: number;
    isCorrect: boolean;
    diff: DictationGradeResult['diff'];
    expectedNormalized: string[]; // canonical transcript words AFTER grading
    responseNormalized: string[];
  }>;
};
```

Server flow:

1. Resolve session user (never trust client user id).
2. Validate input with Zod; item ids must belong to `exerciseId`; exercise must be published.
3. Load answer keys for items (server-only).
4. Grade each item (`scoring.ts`).
5. Insert `attempts` (started_at ≈ now or earlier, submitted_at now, scores) and `attempt_answers` rows (unique attempt+item).
6. Return result DTO; client renders score + transcript view.

Errors: unauthenticated → redirect; invalid payload → 400-style action error; unpublished/missing → not found.

## 5. Result UX

After submit, student sees:

- overall score (percent) + per-item correct/incorrect;
- structured diff highlighting missing/extra/substituted;
- canonical transcript per item;
- retry affordance (reload/new attempt — history UI is Phase 05).

## 6. E2E scenario (minimum)

```text
login
→ open published dictation exercise
→ play or skip audio (mock/allow without real decode in CI if needed)
→ type answer for each item
→ submit
→ see score and transcript
→ verify attempt row exists for user (DB assertion or API check)
```

## 7. Unit tests (pointer)

Algorithm tests live in `dictation-scoring.md` §5; this flow spec requires: payload never contains transcript keys (serialization test / review), server rejects foreign item ids, double-submit creates expected attempt semantics (define: allow new attempt each submit).

## 8. Non-goals (Phase 03)

Adaptive difficulty, AI feedback, speech recognition, teacher analytics, attempt history UI (Phase 05).
