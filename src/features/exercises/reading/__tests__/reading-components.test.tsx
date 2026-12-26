import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";
import { DigitalReadingWorkspace } from "@/features/exercises/reading/DigitalReadingWorkspace";
import { loadDigitalReadingView } from "@/features/exercises/reading/digital-view-state";
import { PartFiveMcCloze } from "@/features/exercises/reading/PartFiveMcCloze";
import { PartFourGappedText } from "@/features/exercises/reading/PartFourGappedText";
import { PartOneNotices } from "@/features/exercises/reading/PartOneNotices";
import { PartSixOpenCloze } from "@/features/exercises/reading/PartSixOpenCloze";
import { PartThreeComprehension } from "@/features/exercises/reading/PartThreeComprehension";
import { PartTwoMatching } from "@/features/exercises/reading/PartTwoMatching";
import { ReadingPaperWorkspace } from "@/features/exercises/reading/ReadingPaperWorkspace";
import { importToPayload } from "@/features/exercises/reading/__tests__/reading-test-helpers";
import { buildReadingPaperModel, isItemAnswered } from "@/features/exercises/reading/presentation";
import { groupReadingScores } from "@/features/exercises/reading/score-grouping";
import { saveReadingViewState } from "@/features/exercises/reading/view-state";
import { buildPaperNavigation } from "@/features/exercises/test-runner/paper-navigation";
import type { FinalizedTimedTestResult, SavedTestResponse } from "@/features/exercises/test-runner/types";

function loadR01Model() {
  const raw = JSON.parse(
    readFileSync(join(process.cwd(), "content", "b1-preliminary", "reading", "reading-test-01.json"), "utf8"),
  ) as unknown;
  const data = structuredExerciseImportSchema.parse(raw) as StructuredExerciseImport;
  const model = buildReadingPaperModel(importToPayload(data, "r01-id"));
  if (!model) throw new Error("Expected R01 model");
  return model;
}

describe("digital Reading workspace", () => {
  const model = loadR01Model();
  const noop = vi.fn();

  afterEach(() => vi.unstubAllGlobals());

  function render(responses: Record<string, SavedTestResponse> = {}, expired = false) {
    return renderToStaticMarkup(
      <DigitalReadingWorkspace
        attemptId="digital"
        model={model}
        responses={responses}
        saveStatus="idle"
        actionError={null}
        announcement={null}
        remainingMs={expired ? 0 : null}
        submitting={false}
        expired={expired}
        onUpdateAnswer={noop}
        onFlushSave={noop}
        onRetrySave={noop}
        onSubmit={noop}
      />,
    );
  }

  it("opens the first notice directly with three choices and one set of navigation controls", () => {
    const html = render();
    expect(html).toContain("From: Mum · To: Anton");
    expect(html).not.toContain("From: Nicola · To: Tina");
    expect(html).not.toContain("Start part");
    expect(html.match(/type="radio"/g)).toHaveLength(3);
    expect(html.match(/Questions 1–5/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Question 1, unanswered"');
    expect(html).toContain('aria-label="Part 6, 0 of 6 answered"');
    expect(html).not.toContain("Time remaining");
  });

  it("resumes at the first unanswered notice with its sentence starter", () => {
    const html = render({ "item-1": { optionId: "opt-a" } });
    expect(html).toContain("This film is");
    expect(html).not.toContain("Question 2 — This film is");
    expect(html).toContain("Film notice");
    expect(html).toContain('aria-label="Part 1, 1 of 5 answered"');
  });

  it("renders one article and all 20 radio choices in Part 3", () => {
    const responses = Object.fromEntries(model.parts.slice(0, 2).flatMap((part) =>
      part.items.map((item) => [item.itemId, { optionId: "opt-a" }]),
    ));
    const html = render(responses);
    expect(html.match(/Our Great Ocean Road adventure/g)).toHaveLength(1);
    expect(html.match(/type="radio"/g)).toHaveLength(20);
    expect(html).toContain('role="separator"');
    expect(html).toContain('aria-valuenow="54"');
  });

  it("shows only submission after expiry, with singular and plural warnings when needed", () => {
    const responses = Object.fromEntries(model.parts.flatMap((part) =>
      part.items.map((item) => [item.itemId, { text: "answer" }]),
    ));
    const complete = render(responses, true);
    expect(complete).toContain("Time is up");
    expect(complete).toContain("Submit test");
    expect(complete).not.toContain("Return to test");
    expect(complete).not.toContain("unanswered");
    expect(complete).not.toContain("Previous question");
    expect(render({ ...responses, "item-32": { text: " " } }, true)).toContain("1 unanswered question.");
    expect(render({}, true)).toContain("32 unanswered questions.");
    expect(noop).not.toHaveBeenCalled();
  });

  it("tracks adjacent targets, last visits, bookmarks and nonblank answers independently", () => {
    const responses = { "item-5": { optionId: "opt-a" }, "item-27": { text: "  " } };
    const view = {
      currentId: "item-5",
      lastByPart: { "part-2": "item-9" },
      bookmarks: ["item-5", "item-27"],
    };
    const navigation = buildPaperNavigation(model.parts, view.currentId, view.lastByPart, view.bookmarks, responses, isItemAnswered);
    expect(navigation.current).toMatchObject({ current: true, answered: true, bookmarked: true });
    expect(navigation.sections[5]!.questions[0]).toMatchObject({ answered: false, bookmarked: true });
    expect(navigation.sections[1]!.target.questionNumber).toBe(9);
    expect(navigation.unanswered).toBe(31);
    for (const last of [5, 10, 15, 20, 26]) {
      const before = buildPaperNavigation(model.parts, `item-${last}`, view.lastByPart, view.bookmarks, {}, isItemAnswered);
      const after = buildPaperNavigation(model.parts, `item-${last + 1}`, view.lastByPart, view.bookmarks, {}, isItemAnswered);
      expect(before.next!.questionNumber).toBe(last + 1);
      expect(after.previous!.questionNumber).toBe(last);
    }
  });

  it("restores valid positions and bookmarks only for the same attempt and clears them on completion", () => {
    vi.stubGlobal("window", { name: "" });
    saveReadingViewState("digital", {
      version: 1,
      currentId: "item-9",
      lastByPart: { "part-1": "item-6", "part-2": "item-9" },
      bookmarks: ["item-2", "stale", "item-2"],
    });
    expect(loadDigitalReadingView("digital", model, {})).toMatchObject({
      currentId: "item-9",
      lastByPart: { "part-2": "item-9" },
      bookmarks: ["item-2"],
    });
    expect(loadDigitalReadingView("other", model, {}).currentId).toBe("item-1");
    saveReadingViewState("digital", null);
    expect(loadDigitalReadingView("digital", model, {}).currentId).toBe("item-1");
  });

  it("maps a legacy gap position to its stable item ID", () => {
    vi.stubGlobal("window", { name: "" });
    saveReadingViewState("legacy", {
      activePartIndex: 3,
      cursors: [1, 2, 3, 0, 0, 0],
      startedParts: [true, true, true, true, false, false],
      part4ActiveGap: 18,
      showingFinalReview: false,
    });
    expect(loadDigitalReadingView("legacy", model, {}).currentId).toBe("item-18");
  });

  it("groups grades by item ID, preserving all denominators and rejecting stale results", () => {
    const correct = new Set([1, 5, 6, 12, 19, 26, 31, 32]);
    const result: FinalizedTimedTestResult = {
      ok: true, attemptId: "reading", finalizationReason: "manual",
      score: 8, maxScore: 32, answeredCount: 8, unansweredCount: 24,
      items: Array.from({ length: 32 }, (_, i) => ({
        exerciseItemId: `item-${32 - i}`,
        itemKind: "question",
        score: Number(correct.has(32 - i)),
        isCorrect: correct.has(32 - i),
        feedback: { mode: "normalized_text", acceptedAnswers: [], responseText: "", explanation: null },
      })),
    };
    const scores = groupReadingScores(model, result);
    expect(scores?.map(({ correct, total }) => [correct, total])).toEqual([
      [2, 5], [1, 5], [1, 5], [1, 5], [1, 6], [2, 6],
    ]);
    expect(groupReadingScores(model, { ...result, score: 9 })).toBeNull();
    result.items[0].exerciseItemId = "older-item";
    expect(groupReadingScores(model, result)).toBeNull();
  });
});

describe("reading part components", () => {
  const model = loadR01Model();
  const noop = vi.fn();

  it("renders the part introduction screen on first entry", () => {
    const html = renderToStaticMarkup(
      <ReadingPaperWorkspace
        attemptId="att-1"
        model={model}
        responses={{}}
        saveStatus="idle"
        actionError={null}
        announcement={null}
        remainingMs={2700_000}
        submitting={false}
        onUpdateAnswer={noop}
        onFlushSave={noop}
        onRetrySave={noop}
        onSubmit={noop}
      />,
    );
    expect(html).toContain("Part 1 of 6");
    expect(html).toContain("Questions 1–5");
    expect(html).toContain("5 questions");
    expect(html).toContain("Start part →");
    expect(html).toContain("Review &amp; submit (0/32)");
  });

  it("renders Part 1 with prominent question above notice and 3 choices A-C", () => {
    const html = renderToStaticMarkup(
      <PartOneNotices
        part={model.parts[0]}
        cursor={0}
        responses={{ "item-1": { optionId: "opt-a" } }}
        disabled={false}
        hasNextPart={true}
        onCursorChange={noop}
        onSelectOption={noop}
        onNextPart={noop}
      />,
    );
    expect(html).toContain("Question 1");
    expect(html).toContain("From: Mum · To: Anton");
    expect(html).not.toContain("From: Nicola · To: Tina");
    expect(html).toContain("Selected");
    expect(html).toContain("Next question →");
  });

  it("renders Part 2 with prominent profile and Used in Question lock labels", () => {
    const html = renderToStaticMarkup(
      <PartTwoMatching
        part={model.parts[1]}
        cursor={1}
        responses={{ "item-6": { optionId: "opt-b" } }}
        disabled={false}
        hasNextPart={true}
        onCursorChange={noop}
        onSelectOption={noop}
        onClearOption={noop}
        onNextPart={noop}
      />,
    );
    expect(html).toContain("Question 7");
    expect(html).toContain("Simona enjoys creating art");
    expect(html).toContain("Used in Question 6");
    expect(html).toContain("Clear answer");
  });

  it("renders Part 3 with full article and mobile jump links", () => {
    const html = renderToStaticMarkup(
      <PartThreeComprehension
        part={model.parts[2]}
        cursor={0}
        responses={{}}
        disabled={false}
        hasNextPart={true}
        onCursorChange={noop}
        onSelectOption={noop}
        onNextPart={noop}
      />,
    );
    expect(html).toContain("Our Great Ocean Road adventure");
    expect(html).toContain("Jump to question ↓");
    expect(html).toContain("Back to article ↑");
    expect(html).toContain("Question 11");
  });

  it("renders Part 4 with a single sentence bank and Used in gap lock", () => {
    const html = renderToStaticMarkup(
      <PartFourGappedText
        part={model.parts[3]}
        activeGap={17}
        responses={{ "item-16": { optionId: "opt-b" } }}
        disabled={false}
        hasPreviousPart={true}
        hasNextPart={true}
        onSelectGap={noop}
        onSelectOption={noop}
        onClearOption={noop}
        onPreviousPart={noop}
        onNextPart={noop}
      />,
    );
    expect(html).toContain("Choose a sentence for gap 17");
    expect(html).toContain("Used in 16");
    expect(html).toContain("▸");
    expect(html).not.toContain("Sentence bank:");
  });

  it("renders Part 5 with Question 21 through Question 26 radiogroups and non-color checkmark", () => {
    const html = renderToStaticMarkup(
      <PartFiveMcCloze
        part={model.parts[4]}
        responses={{ "item-21": { optionId: "opt-c" } }}
        disabled={false}
        hasPreviousPart={true}
        hasNextPart={true}
        onSelectOption={noop}
        onPreviousPart={noop}
        onNextPart={noop}
      />,
    );
    for (let q = 21; q <= 26; q += 1) {
      expect(html).toContain(`Question ${q}`);
    }
    expect(html).toContain("21 · common");
    expect(html).toContain("✓");

    const unselectedHtml = renderToStaticMarkup(
      <PartFiveMcCloze
        part={model.parts[4]}
        responses={{}}
        disabled={false}
        hasPreviousPart={true}
        hasNextPart={true}
        onSelectOption={noop}
        onPreviousPart={noop}
        onNextPart={noop}
      />,
    );
    expect(unselectedHtml).not.toContain("✓");
  });

  it("renders Part 6 with one-word instruction, multiword warning, and passage as last element", () => {
    const html = renderToStaticMarkup(
      <PartSixOpenCloze
        part={model.parts[5]}
        responses={{ "item-27": { text: "not sure" } }}
        disabled={false}
        onTextChange={noop}
      />,
    );
    expect(html).toContain("ONE word");
    expect(html).toContain("Gap 27: enter one word only.");
    expect(html).toContain('aria-label="Word for gap 27"');
    // The closing </article> must be immediately followed by the outer container's closing </div>.
    expect(html.endsWith("</article></div>")).toBe(true);
  });

  it("resumes on Part 6 Q32 when Q1-31 are answered without saved view state", () => {
    const partialResponses: Record<string, { optionId?: string; text?: string }> = {};
    for (const part of model.parts.slice(0, 5)) {
      for (const item of part.items) {
        partialResponses[item.itemId] = { optionId: "opt-a" };
      }
    }
    for (const item of model.parts[5].items.slice(0, 5)) {
      partialResponses[item.itemId] = { text: "word" };
    }

    const html = renderToStaticMarkup(
      <ReadingPaperWorkspace
        attemptId="att-q32"
        model={model}
        responses={partialResponses}
        saveStatus="idle"
        actionError={null}
        announcement={null}
        remainingMs={1800_000}
        submitting={false}
        onUpdateAnswer={noop}
        onFlushSave={noop}
        onRetrySave={noop}
        onSubmit={noop}
      />,
    );
    expect(html).toContain("Part 6: Open Cloze");
    expect(html).toContain('aria-label="Word for gap 32"');
    expect(html).toContain("30:00");
  });
});
