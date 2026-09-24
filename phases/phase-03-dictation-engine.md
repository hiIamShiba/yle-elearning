# Phase 03 — Dictation Engine

## Objective

Deliver the first complete learning experience: a student can open a Dictation exercise, play each audio segment, type the transcript, submit, receive server-computed feedback, and have the attempt stored.

## Scope

Implement:

- exercise loader;
- Dictation renderer;
- segment audio player;
- replay controls;
- text input;
- submission flow;
- server-side normalization;
- word-level comparison;
- scoring;
- result model;
- attempt persistence;
- result page.

## Suggested component boundaries

```text
features/exercises/dictation/
├── DictationExercise.tsx
├── DictationPlayer.tsx
├── DictationItem.tsx
├── scoring.ts
├── normalization.ts
├── types.ts
└── __tests__/
```

## Scoring MVP

Normalize according to item scoring config:

1. Unicode normalization;
2. trim leading/trailing whitespace;
3. collapse repeated whitespace;
4. case folding if configured;
5. remove punctuation if configured;
6. split into words.

Then compute:

```text
wordAccuracy = correctExpectedWordPositions / expectedWordCount
```

Return a structured diff:

```text
correct
missing
extra
substituted
```

Do not use the client score as authoritative.

## UX requirements

Student must be able to:

- play the current segment;
- replay without leaving the page;
- type into a normal accessible text field;
- submit one item or the whole exercise according to exercise UX design;
- see score and errors after grading;
- see the canonical transcript after submission.

Keyboard accessibility should be supported for the primary controls.

## Security

The client receives:

- exercise prompt/content necessary to answer;
- audio URL;

but not the answer key.

The server loads the answer key and performs grading.

## Unit tests

At minimum:

- punctuation normalization;
- capitalization normalization;
- whitespace normalization;
- exact match;
- missing word;
- extra word;
- substituted word;
- empty response;
- apostrophe/contraction cases;
- Unicode normalization.

## E2E

Create at least one complete test:

```text
login
→ open exercise
→ play/skip playback if mocked
→ enter answer
→ submit
→ see score
→ verify attempt exists
```

## Acceptance criteria

- a real exercise can be loaded from DB;
- a real R2 audio segment can be played;
- a real answer can be submitted;
- grading is server-side;
- result is persisted;
- result is reproducible from the saved response + answer key;
- tests pass.

## Non-goals

- adaptive difficulty;
- AI feedback;
- speech recognition;
- teacher analytics.
