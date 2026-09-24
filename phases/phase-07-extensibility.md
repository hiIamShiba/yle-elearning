# Phase 07 — Exercise and Course Extensibility

## Objective

Add the abstractions necessary to expand beyond Dictation without rewriting the platform.

## Scope

Implement the exercise registry pattern and at least one additional non-Dictation exercise type as a proof of extensibility.

Suggested first addition:

- multiple choice, or
- gap fill.

## Architecture

```text
Exercise type registry
        │
        ├── dictation
        ├── multiple-choice
        └── gap-fill
```

Each type owns:

- Zod/content schema;
- renderer;
- grading function;
- item type definitions;
- tests.

## Example conceptual contract

```ts
interface ExerciseTypeDefinition {
  type: ExerciseType
  validateItem(input: unknown): Result
  grade(item: unknown, answer: unknown): GradeResult
  render: React.ComponentType<unknown>
}
```

The exact implementation may differ, but the central idea is that type-specific logic stays modular.

## Course extensibility

A new course should require data/configuration such as:

```text
Course
Skill assignments
Exercises
```

not new route trees like:

```text
/pet/...
/ielts/...
/toeic/...
```

Generic learning routes should be parameterized by course/skill/exercise identifiers.

## Acceptance criteria

- existing Dictation behavior does not regress;
- at least one second exercise type works end-to-end;
- generic exercise routing handles both types;
- dashboard can show multiple exercise types;
- adding a new course does not require code changes in the generic domain layer.

## Non-goals

- full IELTS implementation;
- adaptive engine;
- AI evaluation;
- native mobile apps.
