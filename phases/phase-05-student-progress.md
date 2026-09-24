# Phase 05 — Student Dashboard and Progress

## Objective

Turn the Dictation engine into a repeatable learning system with history and progress.

## Scope

Implement:

- student dashboard;
- course page;
- skill page;
- exercise list;
- completion state;
- attempt history;
- per-exercise best score;
- recent activity;
- basic aggregate listening/dictation accuracy.

## Progress model

Use attempts as the source of truth.
Do not create a duplicate mutable `progress_percentage` field until there is a measured need.

Derived examples:

```text
completedExercises
bestScorePerExercise
averageScore
recentAttempts
```

## Dashboard target

```text
B1 Preliminary

Listening
  Dictation
    12 completed
    Average: 84%

Recent activity
  Listening Dictation 012 — 92%
  Listening Dictation 011 — 81%
```

## UX rules

- show clear state: not started / in progress / completed;
- make retry obvious;
- do not hide prior attempts;
- do not overload the page with gamification.

## Acceptance criteria

- student can browse published exercises;
- completion state reflects saved attempts;
- best score is correct;
- dashboard survives refresh and re-login;
- one user's progress is never visible to another user;
- no N+1 query pattern is introduced for the main dashboard path.
