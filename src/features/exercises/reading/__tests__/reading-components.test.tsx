import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";
import { PartFiveMcCloze } from "@/features/exercises/reading/PartFiveMcCloze";
import { PartFourGappedText } from "@/features/exercises/reading/PartFourGappedText";
import { PartOneNotices } from "@/features/exercises/reading/PartOneNotices";
import { PartSixOpenCloze } from "@/features/exercises/reading/PartSixOpenCloze";
import { PartThreeComprehension } from "@/features/exercises/reading/PartThreeComprehension";
import { PartTwoMatching } from "@/features/exercises/reading/PartTwoMatching";
import { ReadingPaperWorkspace } from "@/features/exercises/reading/ReadingPaperWorkspace";
import { importToPayload } from "@/features/exercises/reading/__tests__/reading-test-helpers";
import { buildReadingPaperModel } from "@/features/exercises/reading/presentation";

function loadR01Model() {
  const raw = JSON.parse(
    readFileSync(join(process.cwd(), "content", "b1-preliminary", "reading", "reading-test-01.json"), "utf8"),
  ) as unknown;
  const data = structuredExerciseImportSchema.parse(raw) as StructuredExerciseImport;
  const model = buildReadingPaperModel(importToPayload(data, "r01-id"));
  if (!model) throw new Error("Expected R01 model");
  return model;
}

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
