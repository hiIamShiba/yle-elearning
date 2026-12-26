import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import { DigitalReadingWorkspace } from "@/features/exercises/reading/DigitalReadingWorkspace";
import { importToPayload } from "@/features/exercises/reading/__tests__/reading-test-helpers";
import { loadDigitalReadingView } from "@/features/exercises/reading/digital-view-state";
import { buildReadingPaperModel, isItemAnswered } from "@/features/exercises/reading/presentation";
import { buildPaperNavigation } from "@/features/exercises/test-runner/paper-navigation";

const paper = structuredExerciseImportSchema.parse(
  JSON.parse(readFileSync("content/b1-preliminary/reading/reading-test-01.json", "utf8")),
);
const model = buildReadingPaperModel(importToPayload(paper))!;
const noop = vi.fn();
const props = {
  attemptId: "attempt",
  model,
  responses: {},
  saveStatus: "idle" as const,
  actionError: null,
  announcement: null,
  remainingMs: null,
  submitting: false,
  expired: false,
  onUpdateAnswer: noop,
  onFlushSave: noop,
  onRetrySave: noop,
  onSubmit: noop,
};

it("keeps the active part on the first unanswered question after a fresh resume", () => {
  const answers = { "item-1": { optionId: "opt-a" }, "item-2": { optionId: "opt-b" } };
  const view = loadDigitalReadingView(null, model, answers);
  expect(view.currentId).toBe("item-3");
  const navigation = buildPaperNavigation(model.parts, view.currentId, view.lastByPart, view.bookmarks, answers, isItemAnswered);
  expect(navigation.sections[0].target.questionNumber).toBe(3);
  expect(navigation.sections[1].target.questionNumber).toBe(6);
});

it.each([1, 6, 12, 17, 22, 28])("puts one bookmark in the question area for Q%i", (number) => {
  const responses = Object.fromEntries(Array.from({ length: number - 1 }, (_, i) =>
    [`item-${i + 1}`, { text: "answered" }],
  ));
  const html = renderToStaticMarkup(<DigitalReadingWorkspace {...props} responses={responses} />);
  expect(html.match(/aria-label="Bookmark question/g)).toHaveLength(1);
  const content = html.slice(html.indexOf('id="paper-content"'), html.indexOf("<nav"));
  expect(content).toContain(`aria-label="Bookmark question ${number}"`);
});

it("shows failed submission feedback inside the locked confirmation", () => {
  const html = renderToStaticMarkup(
    <DigitalReadingWorkspace {...props} expired actionError="Submission failed" />,
  );
  expect(html.slice(html.indexOf("Time is up"))).toContain("Submission failed");
  expect(html.match(/Submission failed/g)).toHaveLength(1);
});

it("keeps answers locked and offers a retry when the deadline check fails", () => {
  const html = renderToStaticMarkup(
    <DigitalReadingWorkspace {...props} checkingDeadline deadlineCheckFailed onRetryDeadlineCheck={noop} />,
  );
  expect(html).toContain("Time is up");
  expect(html).toContain("Could not load saved answers");
  expect(html).toContain("Retry now");
  expect(html).not.toContain("Return to test");
  expect(html).not.toContain("unanswered");
  expect(html).not.toContain('type="radio"');
});
