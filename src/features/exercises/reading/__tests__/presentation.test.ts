import { describe, expect, it } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";
import { importToPayload } from "@/features/exercises/reading/__tests__/reading-test-helpers";
import {
  buildReadingPaperModel,
  getOtherOptionOwner,
  hasMultiWordEntry,
  parsePassageGaps,
  stripTrailingSentenceBank,
  validateReadingPaperPresentation,
} from "@/features/exercises/reading/presentation";
import {
  loadSavedReadingViewState,
  resolveInitialReadingViewState,
  saveReadingViewState,
} from "@/features/exercises/reading/view-state";

function makeSyntheticSixPartPaper(): StructuredExerciseImport {
  const extraOptions = ["D", "E", "F", "G", "H"].map((label) => ({
    id: `opt-${label.toLowerCase()}`,
    label,
    text: `Distractor ${label}.`,
  }));
  return {
    courseSlug: "b1-preliminary",
    skillCode: "READING",
    exerciseType: "reading_test",
    slug: "synthetic-reading-paper",
    title: "Synthetic 6-Part Reading Paper",
    instructions: "Complete all six parts.",
    difficulty: "B1",
    contentVersion: "1.0.0",
    settings: { defaultDurationMinutes: 45, maxDurationMinutes: 90 },
    source: { provider: "original", sourceUrl: null, permissionStatus: "owned" },
    parts: [
      {
        partKey: "part-1",
        position: 1,
        title: "Part 1: Notices",
        instructions: "Read each notice.",
        stimulus: {
          kind: "notices",
          cards: [
            { id: "notice-1", label: "Question 1 · Text message", heading: "From: Jo", body: "Meet at 4." },
          ],
        },
        metadata: {},
      },
      {
        partKey: "part-2",
        position: 2,
        title: "Part 2: Matching",
        instructions: "Choose a club.",
        stimulus: {
          kind: "option_bank",
          heading: "Clubs",
          options: [
            { id: "opt-a", label: "A", text: "Print room — Posters." },
            { id: "opt-b", label: "B", text: "Trail club — Walks." },
            { id: "opt-c", label: "C", text: "Sound studio — Podcasts." },
            ...extraOptions,
          ],
        },
        metadata: {},
      },
      {
        partKey: "part-3",
        position: 3,
        title: "Part 3: Comprehension",
        instructions: "Read the article.",
        stimulus: {
          kind: "passage",
          title: "Cycling",
          paragraphs: ["Paragraph one.", "Paragraph two."],
        },
        metadata: {},
      },
      {
        partKey: "part-4",
        position: 4,
        title: "Part 4: Missing sentences",
        instructions: "Choose sentences.",
        stimulus: {
          kind: "passage",
          title: "Garden",
          paragraphs: [
            "We started in spring. [4] Then we planted.",
            "Soon it rained. [5] Everyone smiled.",
            "Sentence bank:\nA. First sentence.\nB. Second sentence.\nC. Third sentence.",
          ],
        },
        metadata: {},
      },
      {
        partKey: "part-5",
        position: 5,
        title: "Part 5: MC Cloze",
        instructions: "Choose one word.",
        stimulus: {
          kind: "passage",
          title: "Hill walk",
          paragraphs: ["We (6) ____ the morning walking."],
        },
        metadata: {},
      },
      {
        partKey: "part-6",
        position: 6,
        title: "Part 6: Open Cloze",
        instructions: "Write ONE word.",
        stimulus: {
          kind: "passage",
          title: "Concert invite",
          paragraphs: ["Would you like (7) ____ come?"],
        },
        metadata: {},
      },
    ],
    items: [
      {
        stableKey: "s-q1",
        partKey: "part-1",
        position: 1,
        itemKind: "question",
        content: {
          kind: "single_choice",
          stem: "What changed?",
          options: [
            { id: "opt-a", label: "A", text: "Time" },
            { id: "opt-b", label: "B", text: "Place" },
            { id: "opt-c", label: "C", text: "Cost" },
          ],
        },
        sourceRef: { sourceId: "ORIG", page: 1, questionNumber: 1 },
        answerKey: { answer: { correctOptionId: "opt-a" }, scoringConfig: { mode: "exact_option" } },
      },
      {
        stableKey: "s-q2",
        partKey: "part-2",
        position: 2,
        itemKind: "question",
        content: { kind: "matching", stem: "Mina likes posters." },
        sourceRef: { sourceId: "ORIG", page: 2, questionNumber: 2 },
        answerKey: { answer: { correctOptionId: "opt-a" }, scoringConfig: { mode: "exact_option" } },
      },
      {
        stableKey: "s-q3",
        partKey: "part-2",
        position: 3,
        itemKind: "question",
        content: { kind: "matching", stem: "Leo likes podcasts." },
        sourceRef: { sourceId: "ORIG", page: 2, questionNumber: 3 },
        answerKey: { answer: { correctOptionId: "opt-c" }, scoringConfig: { mode: "exact_option" } },
      },
      {
        stableKey: "s-q4",
        partKey: "part-3",
        position: 4,
        itemKind: "question",
        content: {
          kind: "single_choice",
          stem: "Why cycle?",
          options: [
            { id: "opt-a", label: "A", text: "Faster" },
            { id: "opt-b", label: "B", text: "Slower" },
            { id: "opt-c", label: "C", text: "Shorter" },
            { id: "opt-d", label: "D", text: "Rainy" },
          ],
        },
        sourceRef: { sourceId: "ORIG", page: 3, questionNumber: 3 },
        answerKey: { answer: { correctOptionId: "opt-a" }, scoringConfig: { mode: "exact_option" } },
      },
      {
        stableKey: "s-q5",
        partKey: "part-4",
        position: 5,
        itemKind: "question",
        content: {
          kind: "matching",
          stem: "Gap [4]",
          options: [
            { id: "opt-a", label: "A", text: "First sentence." },
            { id: "opt-b", label: "B", text: "Second sentence." },
            { id: "opt-c", label: "C", text: "Third sentence." },
            ...extraOptions,
          ],
        },
        sourceRef: { sourceId: "ORIG", page: 4, questionNumber: 4 },
        answerKey: { answer: { correctOptionId: "opt-a" }, scoringConfig: { mode: "exact_option" } },
      },
      {
        stableKey: "s-q6",
        partKey: "part-4",
        position: 6,
        itemKind: "question",
        content: {
          kind: "matching",
          stem: "Gap [5]",
          options: [
            { id: "opt-a", label: "A", text: "First sentence." },
            { id: "opt-b", label: "B", text: "Second sentence." },
            { id: "opt-c", label: "C", text: "Third sentence." },
            ...extraOptions,
          ],
        },
        sourceRef: { sourceId: "ORIG", page: 4, questionNumber: 5 },
        answerKey: { answer: { correctOptionId: "opt-b" }, scoringConfig: { mode: "exact_option" } },
      },
      {
        stableKey: "s-q7",
        partKey: "part-5",
        position: 7,
        itemKind: "question",
        content: {
          kind: "single_choice",
          stem: "Gap (6)",
          options: [
            { id: "opt-a", label: "A", text: "spent" },
            { id: "opt-b", label: "B", text: "paid" },
            { id: "opt-c", label: "C", text: "cost" },
            { id: "opt-d", label: "D", text: "took" },
          ],
        },
        sourceRef: { sourceId: "ORIG", page: 5, questionNumber: 6 },
        answerKey: { answer: { correctOptionId: "opt-a" }, scoringConfig: { mode: "exact_option" } },
      },
      {
        stableKey: "s-q8",
        partKey: "part-6",
        position: 8,
        itemKind: "question",
        content: { kind: "short_text", stem: "Gap (7)", maxWords: 1 },
        sourceRef: { sourceId: "ORIG", page: 6, questionNumber: 7 },
        answerKey: {
          answer: { acceptedAnswers: ["to"] },
          scoringConfig: {
            mode: "normalized_text",
            ignoreCase: true,
            ignorePunctuation: true,
            trimWhitespace: true,
          },
        },
      },
    ],
  };
}

function toPayload(input: StructuredExerciseImport) {
  return importToPayload(input, "ex-1");
}

describe("reading presentation adapter and validation", () => {
  it("strips trailing Sentence bank paragraphs and parses [16], (21) ____, and (27) ____ markers", () => {
    const stripped = stripTrailingSentenceBank([
      "Para 1 [16] end.",
      "Sentence bank:\nA. Alpha.\nB. Beta.",
    ]);
    expect(stripped.passageParagraphs).toEqual(["Para 1 [16] end."]);
    expect(stripped.strippedBankParagraph).toContain("Sentence bank:");

    const map = new Map([
      [16, "i-16"],
      [21, "i-21"],
      [27, "i-27"],
    ]);
    const parsed = parsePassageGaps(
      ["In (1999) we saw [16] and (21) ____ then (27) ____."],
      map,
    );
    expect(parsed.matchedNumbers).toEqual([16, 21, 27]);
    expect(parsed.missingNumbers).toEqual([]);
    expect(parsed.unknownNumbers).toEqual([]);
    expect(parsed.duplicateNumbers).toEqual([]);
    // Parenthesized year (1999) without underscores stays plain text.
    expect(parsed.segmentsByParagraph[0]![0]).toEqual({
      kind: "text",
      text: "In (1999) we saw ",
    });
  });

  it("rejects missing, repeated, or unmatched gap markers in validateReadingPaperPresentation", () => {
    const paper = makeSyntheticSixPartPaper();
    expect(validateReadingPaperPresentation(paper)).toEqual([]);
    expect(structuredExerciseImportSchema.safeParse(paper).success).toBe(true);

    // Repeat [4], remove [5], add unknown [99]
    const broken = makeSyntheticSixPartPaper();
    const p4 = broken.parts[3]!;
    if (p4.stimulus.kind === "passage") {
      p4.stimulus.paragraphs = ["Repeat [4] and [4] and unknown [99]."];
    }
    const errors = validateReadingPaperPresentation(broken);
    expect(errors.some((msg) => msg.includes("missing gap markers for question(s): 5"))).toBe(true);
    expect(errors.some((msg) => msg.includes("repeats gap marker(s): 4"))).toBe(true);
    expect(errors.some((msg) => msg.includes("unmatched gap marker(s): 99"))).toBe(true);
    expect(structuredExerciseImportSchema.safeParse(broken).success).toBe(false);
  });

  it("derives Part 2 and Part 4 unique option ownership and supports legacy duplicate detection", () => {
    const items = [
      { itemId: "q6", questionNumber: 6 },
      { itemId: "q7", questionNumber: 7 },
    ];
    const responses = {
      q6: { optionId: "opt-b" },
    };
    expect(getOtherOptionOwner("opt-b", "q7", items, responses)).toBe(6);
    expect(getOtherOptionOwner("opt-b", "q6", items, responses)).toBeNull();

    // Clearing or replacing releases immediately
    expect(getOtherOptionOwner("opt-b", "q7", items, { q6: {} })).toBeNull();
    expect(getOtherOptionOwner("opt-b", "q7", items, { q6: { optionId: "opt-d" } })).toBeNull();

    // Legacy duplicate on both q6 and q7 warns both while allowing either to clear
    const duplicate = { q6: { optionId: "opt-b" }, q7: { optionId: "opt-b" } };
    expect(getOtherOptionOwner("opt-b", "q6", items, duplicate)).toBe(7);
    expect(getOtherOptionOwner("opt-b", "q7", items, duplicate)).toBe(6);
  });

  it("detects multiword entries for Part 6 open cloze", () => {
    expect(hasMultiWordEntry("")).toBe(false);
    expect(hasMultiWordEntry("  because  ")).toBe(false);
    expect(hasMultiWordEntry("in spite")).toBe(true);
  });

  it("computes resume fallback from committed responses when no view snapshot exists", () => {
    const model = buildReadingPaperModel(toPayload(makeSyntheticSixPartPaper()))!;
    expect(model).not.toBeNull();

    // Fresh attempt: opens Part 1 intro
    const fresh = resolveInitialReadingViewState(model, {}, null);
    expect(fresh.activePartIndex).toBe(0);
    expect(fresh.startedParts.every((s) => !s)).toBe(true);
    expect(fresh.showingFinalReview).toBe(false);

    // Part 1 answered, Part 2 Q2 answered, Q3 unanswered -> opens Part 2 at Q3 (cursor 1)
    const partial = resolveInitialReadingViewState(
      model,
      {
        "item-1": { optionId: "opt-a" },
        "item-2": { optionId: "opt-a" },
      },
      null,
    );
    expect(partial.activePartIndex).toBe(1);
    expect(partial.startedParts[0]).toBe(true);
    expect(partial.startedParts[1]).toBe(true);
    expect(partial.cursors[1]).toBe(1);
    expect(partial.showingFinalReview).toBe(false);

    // All answered -> opens final review
    const allDone = resolveInitialReadingViewState(
      model,
      {
        "item-1": { optionId: "opt-a" },
        "item-2": { optionId: "opt-a" },
        "item-3": { optionId: "opt-c" },
        "item-4": { optionId: "opt-a" },
        "item-5": { optionId: "opt-a" },
        "item-6": { optionId: "opt-b" },
        "item-7": { optionId: "opt-a" },
        "item-8": { text: "to" },
      },
      null,
    );
    expect(allDone.showingFinalReview).toBe(true);
    expect(allDone.startedParts.every(Boolean)).toBe(true);
    expect(allDone.part4ActiveGap).toBe(4);
  });

  it("validates saved window.name view state with Zod and rejects malformed entries", () => {
    const originalWindow = globalThis.window;
    const mockWindow = { name: "" } as unknown as Window & typeof globalThis;
    Object.defineProperty(globalThis, "window", {
      value: mockWindow,
      configurable: true,
      writable: true,
    });
    try {
      saveReadingViewState("att-valid", {
        activePartIndex: 3,
        startedParts: [true, true, true, true, false, false],
        cursors: [0, 1, 2, 0, 0, 0],
        part4ActiveGap: 18,
        showingFinalReview: false,
        pendingReviewTarget: { partIndex: 3, questionNumber: 18 },
      });
      expect(loadSavedReadingViewState("att-valid")).toEqual({
        activePartIndex: 3,
        startedParts: [true, true, true, true, false, false],
        cursors: [0, 1, 2, 0, 0, 0],
        part4ActiveGap: 18,
        showingFinalReview: false,
        pendingReviewTarget: { partIndex: 3, questionNumber: 18 },
      });

      mockWindow.name = JSON.stringify({
        __readingView: {
          "att-bad-part": {
            activePartIndex: 9,
            startedParts: [true, true, true, true, false, false],
            cursors: [0, 0, 0, 0, 0, 0],
            part4ActiveGap: 16,
            showingFinalReview: false,
          },
          "att-bad-gap": {
            activePartIndex: 3,
            startedParts: [true, true, true, true, false, false],
            cursors: [0, 0, 0, 0, 0, 0],
            part4ActiveGap: 0,
            showingFinalReview: false,
          },
        },
      });
      expect(loadSavedReadingViewState("att-bad-part")).toBeNull();
      expect(loadSavedReadingViewState("att-bad-gap")).toBeNull();

      mockWindow.name = '{"__readingView":not-json';
      expect(loadSavedReadingViewState("att-valid")).toBeNull();
    } finally {
      if (originalWindow === undefined) {
        Reflect.deleteProperty(globalThis, "window");
      } else {
        Object.defineProperty(globalThis, "window", {
          value: originalWindow,
          configurable: true,
          writable: true,
        });
      }
    }
  });

  it("rejects Part 2 unreachable answer keys and inconsistent item/bank options", () => {
    const paper = makeSyntheticSixPartPaper();
    // Add ghost item-level options and point correctOptionId to opt-ghost (missing from stimulus bank)
    paper.items[1]!.content = {
      kind: "matching",
      stem: "Mina likes posters.",
      options: [
        { id: "opt-a", label: "A", text: "Print room — Posters." },
        { id: "opt-ghost", label: "Z", text: "Ghost option not in stimulus bank." },
      ],
    };
    paper.items[1]!.answerKey = {
      answer: { correctOptionId: "opt-ghost" },
      scoringConfig: { mode: "exact_option" },
    };

    const res = structuredExerciseImportSchema.safeParse(paper);
    expect(res.success).toBe(false);
    if (!res.success) {
      const messages = res.error.issues.map((issue) => issue.message).join(" | ");
      expect(messages).toContain("part-2");
      expect(messages).toContain("s-q2");
    }

    // Also reject Part 4 inconsistent bank options across items
    const p4Broken = makeSyntheticSixPartPaper();
    p4Broken.items[5]!.content = {
      kind: "matching",
      stem: "Gap [5]",
      options: [
        { id: "opt-a", label: "A", text: "First sentence." },
        { id: "opt-b", label: "B", text: "Second sentence." },
      ],
    };
    const p4Res = structuredExerciseImportSchema.safeParse(p4Broken);
    expect(p4Res.success).toBe(false);
    if (!p4Res.success) {
      expect(p4Res.error.issues.map((i) => i.message).join(" | ")).toContain("s-q6");
    }
  });

  it("allows non-B1 6-part reading exercises and falls back to the generic renderer", () => {
    const genericSixPart: StructuredExerciseImport = {
      courseSlug: "b1-preliminary",
      skillCode: "READING",
      exerciseType: "reading_test",
      slug: "generic-six-part-reading",
      title: "Generic Six-Part Reading",
      instructions: "Read each passage.",
      difficulty: "B1",
      contentVersion: "1.0.0",
      settings: { defaultDurationMinutes: 30, maxDurationMinutes: 60 },
      source: { provider: "original", sourceUrl: null, permissionStatus: "owned" },
      parts: Array.from({ length: 6 }, (_, idx) => ({
        partKey: `section-${idx + 1}`,
        position: idx + 1,
        title: `Section ${idx + 1}`,
        instructions: "Answer the question.",
        stimulus:
          idx === 1
            ? {
                kind: "option_bank" as const,
                heading: "Shared choices",
                options: [
                  { id: "opt-a", label: "A", text: "Choice A" },
                  { id: "opt-b", label: "B", text: "Choice B" },
                ],
              }
            : {
                kind: "passage" as const,
                title: `Passage ${idx + 1}`,
                paragraphs: [`Plain paragraph without numbered gaps for section ${idx + 1}.`],
              },
        metadata: {},
      })),
      items: Array.from({ length: 6 }, (_, idx) => ({
        stableKey: `gen-q${idx + 1}`,
        partKey: `section-${idx + 1}`,
        position: idx + 1,
        itemKind: "question" as const,
        content:
          idx === 1
            ? { kind: "matching" as const, stem: "Matching prompt" }
            : {
                kind: "single_choice" as const,
                stem: `Question ${idx + 1}`,
                options: [
                  { id: "opt-a", label: "A", text: "Yes" },
                  { id: "opt-b", label: "B", text: "No" },
                ],
              },
        sourceRef: { sourceId: "ORIG", page: idx + 1, questionNumber: idx + 1 },
        answerKey: { answer: { correctOptionId: "opt-a" }, scoringConfig: { mode: "exact_option" } },
      })),
    };

    expect(structuredExerciseImportSchema.safeParse(genericSixPart).success).toBe(true);
    expect(buildReadingPaperModel(toPayload(genericSixPart))).toBeNull();

    // Generic matching can override the part bank with item-specific choices.
    genericSixPart.items[1].content = {
      kind: "matching",
      stem: "Match the item.",
      options: [
        { id: "opt-a", label: "A", text: "Yes" },
        { id: "opt-c", label: "C", text: "No" },
      ],
    };
    expect(structuredExerciseImportSchema.safeParse(genericSixPart).success).toBe(true);
  });
});
