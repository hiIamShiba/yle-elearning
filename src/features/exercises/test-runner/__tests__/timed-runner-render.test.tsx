import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { StructuredExercisePayload } from "@/features/exercises/contracts/types";

vi.mock("@/features/exercises/test-runner/actions", () => ({
  startTimedTestAction: vi.fn(),
  saveTimedTestAnswersAction: vi.fn(),
  finalizeTimedTestAction: vi.fn(),
  renewPartMediaUrlAction: vi.fn(),
}));

import { TimedTestRunner } from "@/features/exercises/test-runner/TimedTestRunner";

function makeGenericUniqueMatchingPayload(options?: {
  readingLayout?: "generic" | "b1_six_part";
  partPosition?: number;
  uniqueOptions?: boolean | "omit";
}): StructuredExercisePayload {
  const uniqueOpt = options?.uniqueOptions ?? true;
  return {
    exerciseId: "ex-generic-1",
    slug: "generic-unique-matching",
    title: "Generic Unique Matching",
    exerciseType: "reading_test",
    instructions: "Choose one option per item.",
    difficulty: "B1",
    settings: {
      defaultDurationMinutes: 20,
      maxDurationMinutes: 60,
      readingLayout: options?.readingLayout ?? "generic",
    },
    parts: [
      {
        id: "part-1",
        partKey: "part-1",
        position: options?.partPosition ?? 1,
        title: "Part 1: Matching",
        instructions: "Use each category once.",
        stimulus: {
          kind: "option_bank",
          heading: "Categories",
          options: [
            { id: "cat-a", label: "A", text: "Category Alpha" },
            { id: "cat-b", label: "B", text: "Category Beta" },
          ],
        },
        metadata: uniqueOpt === "omit" ? {} : { uniqueOptions: uniqueOpt },
        audio: null,
        stimulusImage: null,
      },
    ],
    items: [
      {
        id: "item-1",
        partId: "part-1",
        stableKey: "gm-1",
        position: 1,
        itemKind: "question",
        prompt: null,
        content: { kind: "matching", stem: "First prompt" },
        sourceRef: null,
        optionImages: {},
      },
      {
        id: "item-2",
        partId: "part-1",
        stableKey: "gm-2",
        position: 2,
        itemKind: "question",
        prompt: null,
        content: { kind: "matching", stem: "Second prompt" },
        sourceRef: null,
        optionImages: {},
      },
    ],
  };
}

describe("TimedTestRunner rendering", () => {
  it("renders setup notice when an open attempt was superseded by a new content revision", () => {
    const notice = "This exercise was updated after your attempt started. Start a new attempt.";
    const html = renderToStaticMarkup(
      <TimedTestRunner
        paperRevision={1}
        payload={makeGenericUniqueMatchingPayload()}
        initialState={{ status: "setup", notice }}
      />,
    );

    expect(html).toContain(`role="status"`);
    expect(html).toContain(notice);
    expect(html).toContain("Start test");
  });

  it.each(["reading_test", "listening_test"] as const)("disables used options in %s when uniqueOptions is true", (exerciseType) => {
    const html = renderToStaticMarkup(
      <TimedTestRunner
        paperRevision={1}
        payload={{ ...makeGenericUniqueMatchingPayload(), exerciseType }}
        initialState={{
          status: "active",
          attempt: {
            attemptId: "att-1",
            startedAt: "2026-12-12T10:00:00.000Z",
            serverNow: "2026-12-12T10:01:00.000Z",
            expiresAt: "2026-12-12T10:20:00.000Z",
            durationMinutes: 20,
            answers: {
              "item-1": { optionId: "cat-a" },
            },
          },
        }}
      />,
    );

    // Q1 keeps cat-a selectable (not disabled), while Q2 disables cat-a with "(Used in Q1)".
    expect(html).toContain('<option value="cat-a" selected="">A — Category Alpha</option>');
    expect(html).toContain('<option value="cat-a" disabled="">A — Category Alpha (Used in Q1)</option>');
  });

  it.each(["reading_test", "listening_test"] as const)("ignores single-choice answers sharing matching IDs in %s", (exerciseType) => {
    const payload = makeGenericUniqueMatchingPayload();
    payload.items[0].content = {
      kind: "single_choice",
      stem: "Pick one",
      options: [{ id: "cat-a", label: "A" }, { id: "cat-b", label: "B" }],
    };
    const html = renderToStaticMarkup(
      <TimedTestRunner
        paperRevision={1}
        payload={{ ...payload, exerciseType }}
        initialState={{
          status: "active",
          attempt: {
            attemptId: "att-1",
            startedAt: "2026-12-12T10:00:00.000Z",
            serverNow: "2026-12-12T10:01:00.000Z",
            expiresAt: null,
            durationMinutes: null,
            answers: { "item-1": { optionId: "cat-a" } },
          },
        }}
      />,
    );

    expect(html).toContain('<option value="cat-a">A — Category Alpha</option>');
    expect(html).not.toContain("(Used in Q1)");
  });

  it("enforces unique options on b1_six_part position 2 fallback when metadata.uniqueOptions is omitted", () => {
    const payload = makeGenericUniqueMatchingPayload({
      readingLayout: "b1_six_part",
      partPosition: 2,
      uniqueOptions: "omit",
    });

    const html = renderToStaticMarkup(
      <TimedTestRunner
        paperRevision={1}
        payload={payload}
        initialState={{
          status: "active",
          attempt: {
            attemptId: "att-1",
            startedAt: "2026-12-12T10:00:00.000Z",
            serverNow: "2026-12-12T10:01:00.000Z",
            expiresAt: "2026-12-12T10:20:00.000Z",
            durationMinutes: 20,
            answers: {
              "item-1": { optionId: "cat-a" },
            },
          },
        }}
      />,
    );

    expect(html).toContain('<option value="cat-a" selected="">A — Category Alpha</option>');
    expect(html).toContain('<option value="cat-a" disabled="">A — Category Alpha (Used in Q1)</option>');
  });

  it.each([
    ["reading_test", false],
    ["listening_test", false],
    ["listening_test", "omit"],
  ] as const)("allows option reuse in %s with uniqueOptions=%s", (exerciseType, uniqueOptions) => {
    const payload = makeGenericUniqueMatchingPayload({
      readingLayout: "b1_six_part",
      partPosition: 2,
      uniqueOptions,
    });

    const html = renderToStaticMarkup(
      <TimedTestRunner
        paperRevision={1}
        payload={{ ...payload, exerciseType }}
        initialState={{
          status: "active",
          attempt: {
            attemptId: "att-1",
            startedAt: "2026-12-12T10:00:00.000Z",
            serverNow: "2026-12-12T10:01:00.000Z",
            expiresAt: "2026-12-12T10:20:00.000Z",
            durationMinutes: 20,
            answers: {
              "item-1": { optionId: "cat-a" },
            },
          },
        }}
      />,
    );

    expect(html).not.toContain("(Used in Q1)");
    expect(html).not.toContain('disabled=""');
  });
});
