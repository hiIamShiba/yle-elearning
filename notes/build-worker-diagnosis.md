# Windows Turbopack worker startup diagnosis

Investigated on 14 November 2026 after `pnpm build` repeatedly failed while processing `src/app/globals.css`.

## Failure and cause

The observed error was:

```text
[project]/src/app/globals.css [app-client] (css)
creating new process
node process exited before we could connect to it with exit code: 0
```

The failure occurs before the PostCSS worker connects to Turbopack. A temporary harness in the ignored `.tmp/diagnostics/` directory started a loopback TCP listener and launched the actual generated PostCSS worker with that listener's port. It exercised the same worker entry without the rest of the Next.js build.

With Node 22.23.0, the identical harness produced:

| Execution context | Result |
| --- | --- |
| Restricted agent sandbox | Worker exited before connecting, code 0 |
| Outside the sandbox | Worker connected to `127.0.0.1` successfully |

A restricted full build also reported `Access is denied. (os error 5)` while creating a dependency junction under `.next/node_modules/`. The same standard build succeeded outside the sandbox. These results locate the reproducible failure at the execution-permission boundary. The sandbox's internal reason for returning exit code 0 is not exposed by the worker logs.

## Recovery

Moved generated `.next` output to an ignored diagnostic backup and regenerated it outside the sandbox with Node 22.23.0 and pnpm 12.6.0. A fresh build and subsequent ordinary builds passed without the diagnostic preload. The default Node 24 runtime also completed an unrestricted build, so changing the runtime alone was not the cause or fix; Node 22 remains the supported project runtime.

Application source, PostCSS configuration, dependencies, and bundler selection required no changes. The lasting repository change documents the execution context and recovery in `docs/manual-testing.md`.

## Regression verification

The actual worker handshake and a fresh `pnpm build` are the regression checks for this environment failure. An application unit test cannot change or faithfully model the host sandbox's process and junction permissions, so no synthetic Vitest test was added. The existing application test count should remain unchanged.

Final checks used Node 22.23.0 and pnpm 12.6.0:

| Command or check | Result |
| --- | --- |
| Actual PostCSS worker handshake outside the sandbox | Passed |
| Fresh production build outside the sandbox | Passed |
| `pnpm lint` | Passed; 93 warnings in vendored Impeccable JavaScript, zero errors |
| `pnpm typecheck` | Passed, including Next.js route type generation |
| `pnpm test` | 282 tests passed in 24 files; workspace-local `TEMP` and `TMP` avoided the sandbox's temporary-cache issue |
| `pnpm build` | Passed outside the sandbox without diagnostic instrumentation |
| `pnpm test:e2e` | 9 passed, 34 skipped; live-service suites remained behind their existing opt-in gates |
| `git diff --check` | Passed |

The temporary Node preload was removed and `NODE_OPTIONS` was confirmed unset. Ignored diagnostic artifacts remain under `.tmp/diagnostics/`. No migration was needed. The sandbox still restricts the worker and directory junctions; future builds in this agent environment need the same execution-permission escalation. This recovery does not change the sandbox policy.
