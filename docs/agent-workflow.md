# AI Agent Workflow

## Before implementation

1. Read mandatory docs.
2. Inspect repository state.
3. Determine what already exists.
4. Identify the smallest implementation that meets the request.
5. Write or update tests alongside the implementation.

## During implementation

Keep changes within the requested scope.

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

Run these checks before reporting completion.

```text
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Run Playwright for changes to user-facing flows.

## Completion report

Include the following in the completion report.

- summary;
- files changed;
- migrations;
- tests run;
- deployment/config changes;
- known limitations;
- follow-up items.
