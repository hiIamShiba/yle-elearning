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
});
