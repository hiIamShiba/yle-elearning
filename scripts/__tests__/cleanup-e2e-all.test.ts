import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STEPS } from "../cleanup-e2e-all";

/**
 * The cleanup order is the one invariant in this repository that cannot be recovered from when it
 * breaks, so it is pinned here rather than in a comment.
 *
 * `media_assets.created_by` is `ON DELETE SET NULL`. Deleting an auth account does not delete the
 * media rows that account created; it deletes the only thing that made them findable. Once that has
 * happened `scripts/cleanup-media.ts` cannot identify those rows -- it counts them and leaves them
 * alone, deliberately -- and the objects behind them stay in a private bucket that nothing in this
 * project can list. So the rule is "media first, accounts second, and stop if media did not
 * finish", and both halves of it are asserted below.
 *
 * **The behavioural half is the one that matters**, so the process spawner is mocked and the tests
 * check what was actually launched rather than what a comment claims. A test asserting only the
 * contents of `STEPS` would still pass if the loop over it were reordered, or if the failure branch
 * stopped returning early -- both of which are exactly the edit that reintroduces the orphan.
 *
 * The module under test runs `main()` at load time, so each test re-imports it with
 * `vi.resetModules()` rather than calling an exported entry point. That means these tests exercise
 * the real entry path, including the `process.exitCode` the runner sets for a shell.
 *
 * Console output is muted rather than asserted: the banner text is an operator affordance, not the
 * invariant -- except for the two failure messages, whose entire content is that they differ by
 * step, which the tests below do assert.
 */
const spawnSync = vi.hoisted(() =>
  vi.fn<
    // The signature is declared as a type parameter rather than as unused parameters, so the calls
    // can be read back out of the mock (`spawnedScripts` needs `args[1]`) and a failure result
    // type-checks. `status` is optional because that is what a spawn that never started returns,
    // and the runner distinguishes that from `status: 1`.
    (command: string, args: string[], options?: unknown) => { status?: number; error?: Error }
  >(() => ({ status: 0 })),
);

vi.mock("node:child_process", () => ({ spawnSync }));

// A successful spawn by default, so importing the module under test at the top of this file -- which
// runs its `main()` -- is safe. Tests that need a specific outcome override it in their own body.
//
// Console is muted: the step banners are an operator affordance, not the invariant. `error` is kept
// as a handle because the two failure messages are asserted -- their entire content is that they
// differ by step, which is the point of the last two tests.
vi.spyOn(console, "log").mockImplementation(() => {});
const error = vi.spyOn(console, "error").mockImplementation(() => {});

/** The repository root, resolved from this file rather than from `process.cwd()`. */
const REPO_ROOT = join(import.meta.dirname, "..", "..");

/** What `spawnSync` was asked to run: the script path is the last argument. */
function spawnedScripts(): string[] {
  return spawnSync.mock.calls.map((call) => String((call[1] as string[]).at(-1)));
}

/** The absolute path of one of the two cleanup scripts. */
function scriptPath(name: string): string {
  return join(REPO_ROOT, "scripts", name);
}

/**
 * Loads the runner fresh, which runs its `main()` against the current mock.
 *
 * `resetModules` first so each test sees a module whose module-level `main()` has not already run
 * against a previous test's mock. `STEPS` is imported statically above instead -- it is data, not
 * behaviour, and the fresh instance has the same contents.
 */
async function runCleanup(): Promise<void> {
  vi.resetModules();
  await import("../cleanup-e2e-all");
}

beforeEach(() => {
  spawnSync.mockReset();
  spawnSync.mockReturnValue({ status: 0 });
  // The default is that every step succeeds. Each test overrides the one step it is about.
  process.exitCode = 0;
});

afterEach(() => {
  // The runner sets `process.exitCode` to fail a shell. Left set, it would leak into the Vitest
  // worker's own exit code and fail an otherwise green suite for the wrong reason.
  process.exitCode = 0;
});

describe("cleanup-e2e-all", () => {
  it("runs the media sweep before the account sweep", async () => {
    await runCleanup();

    // The ordering fact itself, asserted by name rather than by index so a reordering produces a
    // readable diff instead of a bare length mismatch.
    expect(STEPS.map((step) => step.script)).toEqual([
      "cleanup-media.ts",
      "cleanup-e2e-users.ts",
    ]);

    // And again as observed behaviour, because the array is not the schedule -- the loop is.
    expect(spawnedScripts()).toEqual([
      scriptPath("cleanup-media.ts"),
      scriptPath("cleanup-e2e-users.ts"),
    ]);
    expect(process.exitCode).toBe(0);
  });

  it("never spawns the account sweep when the media sweep fails", async () => {
    spawnSync.mockReturnValueOnce({ status: 1 });

    await runCleanup();

    // The behavioural half. `cleanup-media.ts` exits non-zero for exactly the two cases where it
    // kept rows -- a failed object delete, and an exception before it could say otherwise -- and a
    // kept row may still have its object in the bucket. Spawning the account sweep on top of that
    // is the orphan this runner exists to make unreachable.
    expect(spawnedScripts()).toEqual([scriptPath("cleanup-media.ts")]);
    expect(spawnedScripts()).not.toContain(scriptPath("cleanup-e2e-users.ts"));
    expect(process.exitCode).toBe(1);
  });

  it("never spawns the account sweep when the media sweep cannot be started", async () => {
    // A spawn failure is not a status code, and a runner that only checked `status` would treat an
    // unstarted media sweep as a pass and delete every account underneath an undeleted recording.
    spawnSync.mockReturnValueOnce({ error: new Error("probe: spawn failed"), status: undefined });

    await runCleanup();

    expect(spawnedScripts()).toEqual([scriptPath("cleanup-media.ts")]);
    expect(process.exitCode).toBe(1);
  });

  it("reports a last-step failure as leftover accounts, not as an orphaned recording", async () => {
    spawnSync.mockReturnValueOnce({ status: 0 }).mockReturnValueOnce({ status: 1 });

    await runCleanup();

    // Both steps ran, so the media sweep completed and every recording is accounted for. A message
    // warning about `created_by` here would be alarming an operator about a hazard the previous
    // step already closed, which is the one case where the text most needs to be right.
    expect(spawnedScripts()).toHaveLength(2);
    expect(process.exitCode).toBe(1);

    const message = String(error.mock.calls.at(-1)?.[0] ?? "");
    expect(message).toContain("some throwaway accounts are still in");
    expect(message).toContain("No recording was orphaned");
  });

  it("tells a media failure that continuing would orphan recordings", async () => {
    spawnSync.mockReturnValueOnce({ status: 1 });

    await runCleanup();

    const message = String(error.mock.calls.at(-1)?.[0] ?? "");
    expect(message).toContain("the remaining steps are skipped");
    expect(message).toContain("created_by");
    expect(message).not.toContain("No recording was orphaned");
  });
});

describe("the cleanup entry points resolve to real files", () => {
  /**
   * The wiring between the three places that name `scripts/cleanup-e2e-all.ts` is all string
   * concatenation, so a rename degrades it quietly rather than breaking a build: the package script
   * fails when it is run, the Playwright `globalTeardown` path fails to load, and the teardown's own
   * spawned path fails at runtime -- by which point it is printing a warning after the results are
   * in, and the one that runs automatically is the one nobody reads. These assertions turn that
   * into a red test instead.
   */
  const packageScripts = (): Record<string, string> =>
    (JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> })
      .scripts;

  it("package.json points test:e2e:cleanup:all at a script that exists", () => {
    const command = packageScripts()["test:e2e:cleanup:all"];
    expect(command, "test:e2e:cleanup:all must exist").toBeTruthy();

    const script = command!.split(" ").at(-1)!;
    expect(existsSync(join(REPO_ROOT, ...script.split("/"))), `${script} should exist`).toBe(true);
  });

  it("package.json makes test:e2e:cleanup delegate rather than delete accounts alone", () => {
    // The regression this file exists to prevent, at the entry point that caused the review. A
    // direct `node scripts/cleanup-e2e-users.ts` here would restore the orphaning sequence as a
    // single command, which is the shape the review rejected.
    const command = packageScripts()["test:e2e:cleanup"];
    expect(command, "test:e2e:cleanup must still exist").toBeTruthy();
    expect(command).not.toContain("cleanup-e2e-users.ts");
  });

  it("playwright.config.ts points globalTeardown at a file that exists", () => {
    const config = readFileSync(join(REPO_ROOT, "playwright.config.ts"), "utf8");

    const teardown = /globalTeardown:\s*"([^"]+)"/.exec(config)?.[1];
    expect(teardown, "playwright.config.ts must declare a globalTeardown").toBeTruthy();
    expect(existsSync(join(REPO_ROOT, ...teardown!.replace(/^\.\//, "").split("/")))).toBe(true);
  });

  it("the teardown spawns a script that exists", () => {
    const teardownPath = join(REPO_ROOT, "tests", "e2e", "global-teardown.ts");
    expect(existsSync(teardownPath)).toBe(true);

    // Read as text rather than imported: Playwright loads that file as CommonJS (`__dirname`, no
    // `import.meta`), which is not a module shape Vitest can import without pretending to be
    // CommonJS. The path is the one line that has to stay correct, so it is the one line checked.
    const source = readFileSync(teardownPath, "utf8");
    const call = /join\(\s*__dirname((?:\s*,\s*"[^"]*")+)\s*\)/.exec(source);
    expect(call, "global-teardown.ts must resolve its script with join(__dirname, ...)").toBeTruthy();

    // Every string argument after `__dirname` is one path segment; `__dirname` is `tests/e2e` when
    // Playwright loads the file.
    const segments = [...(call![1].matchAll(/"([^"]*)"/g) ?? [])].map((match) => match[1]);
    const resolved = resolve(join(REPO_ROOT, "tests", "e2e"), ...segments);
    expect(existsSync(resolved), `${resolved} should exist`).toBe(true);
  });

  it("keeps the runner's two steps pointed at the two cleanup scripts that exist", () => {
    // The unit tests above mock the spawner, so nothing there would notice `STEPS` naming a file
    // that does not exist. This is the assertion that survives the mock.
    expect(STEPS.length).toBeGreaterThan(0);
    for (const step of STEPS) {
      expect(existsSync(scriptPath(step.script)), `scripts/${step.script} should exist`).toBe(true);
    }
  });
});
