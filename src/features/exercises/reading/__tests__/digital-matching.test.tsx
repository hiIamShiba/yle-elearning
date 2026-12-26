// @vitest-environment node
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import { DigitalMatching } from "@/features/exercises/reading/DigitalMatching";
import { importToPayload } from "@/features/exercises/reading/__tests__/reading-test-helpers";
import { matchingPlacement } from "@/features/exercises/reading/digital-paper";
import { buildReadingPaperModel } from "@/features/exercises/reading/presentation";

const paper = structuredExerciseImportSchema.parse(
  JSON.parse(readFileSync("content/b1-preliminary/reading/reading-test-01.json", "utf8")),
);
const model = buildReadingPaperModel(importToPayload(paper))!;

it.each([1, 3] as const)("renders all targets and choices in part index %i", (index) => {
  const part = model.parts[index];
  const first = part.items[0];
  const name = index === 1 ? "Question" : "Gap";
  const html = renderToStaticMarkup(
    <DigitalMatching
      part={part}
      questionNumber={first.questionNumber}
      focusSeq={0}
      responses={{ [first.itemId]: { optionId: "opt-b" } }}
      onSelectQuestion={vi.fn()}
      onUpdateAnswer={vi.fn()}
    />,
  );
  for (const item of part.items) {
    expect(html).toContain(`aria-label="${name} ${item.questionNumber}"`);
  }
  expect(html).toContain(`aria-label="Clear ${name.toLowerCase()} ${first.questionNumber}"`);
  expect(html).toContain(`Used in ${name} ${first.questionNumber}`);
  expect(html.match(/draggable="true"/g)).toHaveLength(8);
  expect(html.match(/aria-pressed="true"/g)).toHaveLength(2);
  expect(html).not.toContain("Sentence bank:");
});

it.each([1, 3] as const)("rejects duplicate placements and releases replaced choices in part index %i", (index) => {
  const part = model.parts[index];
  const [first, second] = part.items;
  const responses = { "item-11": { optionId: "opt-b" } };
  const placed = matchingPlacement(part, responses, first.itemId, "opt-b");
  expect(placed?.answer).toEqual({ optionId: "opt-b" });

  const occupied = { ...responses, [first.itemId]: placed!.answer! };
  const rejected = matchingPlacement(part, occupied, second.itemId, "opt-b");
  expect(rejected?.answer).toBeUndefined();
  expect(rejected?.message).toContain(
    `already used in ${index === 1 ? "Question" : "Gap"} ${first.questionNumber}`,
  );
  expect(matchingPlacement(part, occupied, first.itemId, "opt-b")).toBeNull();
  expect(matchingPlacement(part, occupied, second.itemId, "unknown")).toBeNull();

  const replaced = matchingPlacement(part, occupied, first.itemId, "opt-c");
  expect(replaced?.message).toContain("replaced B");
  const released = { ...occupied, [first.itemId]: replaced!.answer! };
  expect(matchingPlacement(part, released, second.itemId, "opt-b")?.answer).toEqual({ optionId: "opt-b" });
  expect(matchingPlacement(part, { ...occupied, [first.itemId]: {} }, second.itemId, "opt-b")?.answer)
    .toEqual({ optionId: "opt-b" });
});
