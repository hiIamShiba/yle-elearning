# Spec — Dictation Scoring (Phase 03)

Status: draft (confirm final edge-case table at phase start; algorithm below is normative).  
See the [Dictation answer rules](../docs/content-spec.md#dictation-answer-rules) and [Dictation engine design](../docs/superpowers/specs/2026-10-12-phase-03-dictation-engine-design.md).

## 1. Principles

- Canonical transcript in `answer_keys.answer` is the source of truth.
- Grading runs **server-side only**; client score is never authoritative.
- Score and structured diff are reproducible from saved `attempt_answers.response` + answer key.
- Scoring is a pure function: no I/O, deterministic, unit-tested.

## 2. Per-item scoring config

```ts
type DictationScoringConfig = {
  mode: 'word_accuracy';            // MVP only
  ignoreCase: boolean;              // default true
  ignorePunctuation: boolean;       // default true
};
```

Stored in `answer_keys.scoring_config` and/or item content; config travels with the grade call server-side (never required by the client to fake a score).

## 3. Normalization pipeline (ordered)

Input: raw string (expected transcript or student response).

1. Unicode normalization: `NFC`.
2. Trim leading/trailing whitespace.
3. Collapse internal runs of whitespace to a single space.
4. If `ignoreCase`: case-fold (use `toLowerCase()` after Unicode normalize; document locale-independence — default Unicode behavior).
5. If `ignorePunctuation`: remove punctuation. Normative rule:
   - Strip Unicode punctuation categories (e.g. `\\p{P}`) plus trailing punctuation.
   - Preserve apostrophes **inside** contractions/possessives when they are between word characters (`don't`, `John's`); apostrophes at word edges may be stripped. Final rule table below is normative for tests.
6. Split on whitespace → `string[]` words. Empty result → `[]`.

## 4. Comparison and score

Let `E` = normalized expected words, `R` = normalized response words.

- Compute an alignment (word-level LCS or simple diff) classifying each position as:
  - `correct` — words match
  - `substituted` — expected word at position replaced by a different word
  - `missing` — expected word with no counterpart
  - `extra` — response word with no expected counterpart
- MVP score (Phase 03):

```text
wordAccuracy = correctCount / expectedWordCount
```

- `expectedWordCount = 0`: define score as `1` if response also empty else `0` (normative; test it).
- Round for display only (e.g. 2 decimal places percent); store full numeric score.
- Return `isCorrect`: policy proposal — `wordAccuracy === 1` for per-item boolean (confirm at phase start; can become threshold in config later).

### Structured result (per item)

```ts
type DictationGradeResult = {
  score: number;                 // 0..1
  isCorrect: boolean;
  expected: string[];            // normalized expected words
  response: string[];            // normalized response words
  diff: Array<{
    type: 'correct' | 'missing' | 'extra' | 'substituted';
    expected?: string;           // present for correct/missing/substituted
    response?: string;           // present for correct/extra/substituted
    expectedIndex?: number;
    responseIndex?: number;
  }>;
};
```

Attempt-level score: mean of item scores (equal weight MVP), persisted on `attempts.score` / `attempts.max_score = 1` scaled as agreed (or sum of item scores with max = item count — pick one at phase start and test it; proposal: percentage 0..1).

## 5. Normative edge cases (unit test table)

| # | Case | Expected behavior |
|---|---|---|
| 1 | Exact match | score 1, all `correct` |
| 2 | Case differences (`The Cat` vs `the cat`) with ignoreCase | score 1 |
| 3 | Case differences with `ignoreCase: false` | substitution per word |
| 4 | Trailing/leading/double spaces | normalized away |
| 5 | Missing word | one `missing`; score = (n-1)/n |
| 6 | Extra word | one `extra`; score = correct/n (extra does not increase denominator) |
| 7 | Substituted word | one `substituted` |
| 8 | Empty response, non-empty expected | all `missing`; score 0 |
| 9 | Empty response, empty expected | score 1 |
| 10 | Punctuation stripped when configured (`cat.` vs `cat`) | match |
| 11 | Punctuation kept when not configured | mismatch on punctuated token |
| 12 | Contractions (`don't` vs `dont`) with ignorePunctuation | match (apostrophe rule) |
| 13 | Possessive (`John's` vs `Johns`) with ignorePunctuation | match |
| 14 | Unicode composed vs decomposed (`é` NFC/NFD) | match after NFC |
| 15 | Curly vs straight quotes | match when ignoring punctuation |

## 6. Security constraints

- Client never receives `answer_keys` rows or canonical transcripts before submit.
- Server loads answer key by `exercise_item_id` after authz check.
- Saved `attempt_answers.response` stores the raw student text (and optionally normalized form); re-grading uses answer key from DB.

## 7. File placement

```text
src/features/exercises/dictation/
  normalization.ts
  scoring.ts
  types.ts
  __tests__/
```

No type-specific scoring in a shared `exercise.ts` dumping ground (`docs/content-spec.md`).
