import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnswerReview } from "@/features/learning/AnswerReview";

describe("AnswerReview", () => {
  it("renders a legacy selectedOptionId answer under Your response when grading feedback is absent", () => {
    const html = renderToStaticMarkup(
      <AnswerReview
        answer={{ response: { selectedOptionId: "opt-b" }, is_correct: null, score: null }}
        context={{
          position: 1,
          prompt: null,
          stem: "Where is the bus stop?",
          options: [
            { id: "opt-a", label: "A", text: "Near the park" },
            { id: "opt-b", label: "B", text: "Behind the station" },
          ],
        }}
        feedback={undefined}
        media={new Map()}
        index={0}
        reviewUnlocked={false}
        isDictation={false}
      />,
    );

    expect(html).toContain("<dt class=\"font-medium\">Your response</dt>");
    expect(html).toContain("B. Behind the station");
    expect(html).not.toContain("No response");
  });

  it("renders legacy selectedLabel or selectedOptionId when original options are unavailable", () => {
    const withLabel = renderToStaticMarkup(
      <AnswerReview
        answer={{
          response: { selectedOptionId: "opt-b", selectedLabel: "B. Behind the station" },
          is_correct: null,
          score: null,
        }}
        context={undefined}
        feedback={undefined}
        media={new Map()}
        index={0}
        reviewUnlocked={false}
        isDictation={false}
      />,
    );

    expect(withLabel).toContain("<dt class=\"font-medium\">Your response</dt>");
    expect(withLabel).toContain("B. Behind the station");
    expect(withLabel).not.toContain("No response");

    const withIdOnly = renderToStaticMarkup(
      <AnswerReview
        answer={{ response: { selectedOptionId: "opt-b" }, is_correct: null, score: null }}
        context={undefined}
        feedback={undefined}
        media={new Map()}
        index={0}
        reviewUnlocked={false}
        isDictation={false}
      />,
    );

    expect(withIdOnly).toContain("<dt class=\"font-medium\">Your response</dt>");
    expect(withIdOnly).toContain("opt-b");
    expect(withIdOnly).not.toContain("No response");
  });

  it("offers Retry when an audio segment has an assetId but no initial URL", () => {
    const html = renderToStaticMarkup(
      <AnswerReview
        answer={{ response: { text: "Mina collects blue stones." }, is_correct: true, score: 1 }}
        context={{
          position: 1,
          prompt: "Listen for the sentence.",
          segment: {
            assetId: "11111111-1111-4111-8111-111111111111",
            startMs: 1000,
            endMs: 2000,
          },
        }}
        feedback={undefined}
        media={new Map()}
        index={0}
        reviewUnlocked={true}
        isDictation={true}
      />,
    );

    expect(html).toContain("<audio");
    expect(html).toContain("Couldn’t load this recording.");
    expect(html).toContain(">Retry</button>");
    expect(html).not.toContain("is unavailable.");
  });
});
