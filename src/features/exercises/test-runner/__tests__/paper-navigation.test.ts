import { describe, expect, it } from "vitest";
import { isListeningItemAnswered } from "@/features/exercises/listening/presentation";
import { buildPaperNavigation } from "@/features/exercises/test-runner/paper-navigation";

const listeningParts = [
  {
    partId: "p1",
    position: 1,
    items: Array.from({ length: 7 }, (_, i) => ({ itemId: `q${i + 1}`, questionNumber: i + 1 })),
  },
  {
    partId: "p2",
    position: 2,
    items: Array.from({ length: 6 }, (_, i) => ({ itemId: `q${i + 8}`, questionNumber: i + 8 })),
  },
  {
    partId: "p3",
    position: 3,
    items: Array.from({ length: 6 }, (_, i) => ({ itemId: `q${i + 14}`, questionNumber: i + 14 })),
  },
  {
    partId: "p4",
    position: 4,
    items: Array.from({ length: 6 }, (_, i) => ({ itemId: `q${i + 20}`, questionNumber: i + 20 })),
  },
];

describe("buildPaperNavigation", () => {
  it("computes adjacent targets across Q7/8, Q13/14, Q19/20 and disables Previous at Q1", () => {
    const atQ1 = buildPaperNavigation(listeningParts, "q1", {}, [], {}, isListeningItemAnswered);
    expect(atQ1.previous).toBeNull();
    expect(atQ1.next?.itemId).toBe("q2");

    const atQ7 = buildPaperNavigation(listeningParts, "q7", {}, [], {}, isListeningItemAnswered);
    expect(atQ7.next?.itemId).toBe("q8");
    expect(atQ7.activeSection.position).toBe(1);

    const atQ8 = buildPaperNavigation(listeningParts, "q8", {}, [], {}, isListeningItemAnswered);
    expect(atQ8.previous?.itemId).toBe("q7");
    expect(atQ8.activeSection.position).toBe(2);

    const atQ13 = buildPaperNavigation(listeningParts, "q13", {}, [], {}, isListeningItemAnswered);
    expect(atQ13.next?.itemId).toBe("q14");

    const atQ19 = buildPaperNavigation(listeningParts, "q19", {}, [], {}, isListeningItemAnswered);
    expect(atQ19.next?.itemId).toBe("q20");

    const atQ25 = buildPaperNavigation(listeningParts, "q25", {}, [], {}, isListeningItemAnswered);
    expect(atQ25.next).toBeNull();
    expect(atQ25.previous?.itemId).toBe("q24");
  });

  it("tracks independent current, answered, and bookmarked states plus last-visited target per part", () => {
    const nav = buildPaperNavigation(
      listeningParts,
      "q14",
      { p1: "q4", p2: "q11" },
      ["q1", "q14"],
      { q1: { optionId: "a" }, q14: { text: "  " }, q15: { text: "insects" } },
      isListeningItemAnswered,
    );

    expect(nav.sections[0]!.target.itemId).toBe("q4");
    expect(nav.sections[0]!.answered).toBe(1);
    expect(nav.sections[1]!.target.itemId).toBe("q11");
    expect(nav.sections[2]!.answered).toBe(1);
    expect(nav.totalAnswered).toBe(2);
    expect(nav.unanswered).toBe(23);

    // Bookmarking an unanswered current question never increments answered count.
    expect(nav.current).toMatchObject({
      itemId: "q14",
      current: true,
      answered: false,
      bookmarked: true,
    });
  });
});
