import { describe, expect, it } from "vitest";
import {
  buildChooseMeaningRound,
  buildTypeWordRound,
  checkTypedVocabAnswer,
  expandAcceptedAnswers,
  paginateFlashcards,
  type VocabCard,
} from "@/features/exercises/vocab/games";

function makeCard(overrides: Partial<VocabCard> & { id: string; headword: string; meaningVi: string }): VocabCard {
  return {
    position: 1,
    variants: [],
    ipa: null,
    partOfSpeech: null,
    example: null,
    irregularForms: null,
    ...overrides,
  };
}

describe("vocabulary variant expansion", () => {
  it("expands parentheses, slash phrases, POS tags, and UK/US spelling variants", () => {
    const wool = makeCard({
      id: "c1",
      headword: "wool(len)",
      variants: ["wool", "woollen"],
      meaningVi: "len",
    });
    expect(expandAcceptedAnswers(wool)).toEqual(
      expect.arrayContaining(["wool", "woollen", "woolen"]),
    );

    const wear = makeCard({
      id: "c2",
      headword: "wear (out) (phr v)",
      variants: ["wear", "wear out"],
      meaningVi: "sờn, cũ",
    });
    expect(expandAcceptedAnswers(wear)).toEqual(
      expect.arrayContaining(["wear", "wear out"]),
    );

    const feel = makeCard({
      id: "c3",
      headword: "feel better/ill/sick",
      meaningVi: "cảm thấy khỏe hơn / ốm",
    });
    expect(expandAcceptedAnswers(feel)).toEqual(
      expect.arrayContaining(["feel better", "feel ill", "feel sick"]),
    );
  });
});

describe("vocabulary review rounds", () => {
  const cards: VocabCard[] = [
    makeCard({ id: "1", position: 1, headword: "gold", meaningVi: "vàng" }),
    makeCard({ id: "2", position: 2, headword: "yellow", meaningVi: "vàng" }),
    makeCard({ id: "3", position: 3, headword: "blue", meaningVi: "xanh dương" }),
    makeCard({ id: "4", position: 4, headword: "green", meaningVi: "xanh lá" }),
  ];

  it("uses distinct Vietnamese options in Choose the meaning and scales to small pools", () => {
    const round = buildChooseMeaningRound(cards, { seed: 42 });
    expect(round.eligible).toBe(true);
    if (!round.eligible) return;

    for (const q of round.questions) {
      // Only 3 distinct Vietnamese meanings exist in the 4-card deck ("vàng", "xanh dương", "xanh lá").
      expect(q.options).toHaveLength(3);
      const uniqueMeanings = new Set(q.options.map((opt) => opt.meaningVi));
      expect(uniqueMeanings.size).toBe(3);
      expect(uniqueMeanings.has(q.correctMeaningVi)).toBe(true);
    }
  });

  it("accepts all English words sharing the same Vietnamese cue in Type the word", () => {
    const round = buildTypeWordRound(cards, { cardIds: ["1"], seed: 7 });
    expect(round).toHaveLength(1);
    expect(checkTypedVocabAnswer("gold", round[0].acceptedAnswers)).toBe(true);
    expect(checkTypedVocabAnswer("YELLOW!", round[0].acceptedAnswers)).toBe(true);
    expect(checkTypedVocabAnswer("blue", round[0].acceptedAnswers)).toBe(false);
  });

  it("handles a one-card deck cleanly across flashcards and both games", () => {
    const single = [makeCard({ id: "only", headword: "backpack", meaningVi: "ba lô" })];
    expect(paginateFlashcards(single, 10)).toEqual([single]);
    expect(buildChooseMeaningRound(single).eligible).toBe(false);

    const typed = buildTypeWordRound(single);
    expect(typed).toHaveLength(1);
    expect(checkTypedVocabAnswer("backpack", typed[0].acceptedAnswers)).toBe(true);
  });
});
