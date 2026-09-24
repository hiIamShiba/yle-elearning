# AI Agent Workflow

## Before implementation

1. Read mandatory docs.
2. Inspect repository state.
3. Determine what already exists.
4. Identify the smallest implementation satisfying the current phase.
5. Write or update tests alongside the implementation.

## During implementation

Keep changes scoped to the active phase.

For each logical change:

```text
schema/types
    ↓
server/domain logic
    ↓
UI
    ↓
tests
```

When uncertain, prefer established project conventions already present in the repository over introducing a new pattern.

## Database workflow

For every schema change:

```text
create migration
    ↓
apply locally
    ↓
verify constraints/RLS
    ↓
run tests
```

Never modify production schema manually as the only record of a change.

## Verification workflow

At minimum before a phase is marked complete:

```text
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Run Playwright for phases containing user-facing flows.

## Completion note

Create `notes/phase-XX-completion.md` with:

- summary;
- files changed;
- migrations;
- tests run;
- deployment/config changes;
- known limitations;
- follow-up items.
