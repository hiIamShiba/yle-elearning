import { describe, expect, it } from "vitest";
import { resolveReviewResponse } from "@/features/learning/review-response";

describe("resolveReviewResponse", () => {
  it("preserves current optionId when review is locked or feedback is absent", () => {
    expect(resolveReviewResponse({ optionId: "opt-a" })).toEqual({
      selectedId: "opt-a",
      displayResponse: "opt-a",
    });
  });

  it("preserves legacy selectedOptionId when optionId is absent", () => {
    expect(resolveReviewResponse({ selectedOptionId: "opt-b" })).toEqual({
      selectedId: "opt-b",
      displayResponse: "opt-b",
    });
  });

  it("handles nullish response fields without treating the payload as invalid", () => {
    expect(
      resolveReviewResponse({ optionId: null, selectedOptionId: "opt-c", selectedLabel: null, text: null }),
    ).toEqual({
      selectedId: "opt-c",
      displayResponse: "opt-c",
    });
  });

  it("falls back to selectedLabel when no option id is available", () => {
    expect(resolveReviewResponse({ selectedLabel: "C. At the station" })).toEqual({
      selectedId: undefined,
      displayResponse: "C. At the station",
    });
  });

  it("prefers selectedLabel over raw option id for fallback display text", () => {
    expect(resolveReviewResponse({ selectedOptionId: "opt-b", selectedLabel: "B. Library" })).toEqual({
      selectedId: "opt-b",
      displayResponse: "B. Library",
    });
  });

  it("prefers structuredOptionId when provided", () => {
    expect(resolveReviewResponse({ selectedOptionId: "legacy-a" }, "opt-b")).toEqual({
      selectedId: "opt-b",
      displayResponse: "opt-b",
    });
    expect(resolveReviewResponse({ selectedOptionId: "legacy-a" }, null)).toEqual({
      selectedId: "legacy-a",
      displayResponse: "legacy-a",
    });
  });

  it("preserves text responses, empty responses, and invalid payloads", () => {
    expect(resolveReviewResponse({ text: "yesterday" })).toEqual({
      selectedId: undefined,
      displayResponse: "yesterday",
    });
    expect(resolveReviewResponse({})).toEqual({
      selectedId: undefined,
      displayResponse: "No response",
    });
    expect(resolveReviewResponse({ optionId: "  ", text: "  " })).toEqual({
      selectedId: undefined,
      displayResponse: "No response",
    });
    expect(resolveReviewResponse("not-an-object")).toEqual({
      selectedId: undefined,
      displayResponse: "Response unavailable",
    });
  });
});
