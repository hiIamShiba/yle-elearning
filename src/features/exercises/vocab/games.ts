import type { StructuredExerciseItemPayload } from "@/features/exercises/contracts/types";
import { normalizeTextAnswer } from "@/features/exercises/grading/grade-item";

export type VocabCard = {
  id: string;
  position: number;
  headword: string;
  variants: string[];
  ipa: string | null;
  meaningVi: string;
  partOfSpeech: string | null;
  example: string | null;
  irregularForms: {
    base: string;
    past: string;
    pastParticiple: string;
  } | null;
};

export type ChooseMeaningOption = {
  cardId: string;
  meaningVi: string;
};

export type ChooseMeaningQuestion = {
  itemId: string;
  headword: string;
  ipa: string | null;
  partOfSpeech: string | null;
  correctMeaningVi: string;
  options: ChooseMeaningOption[];
};

export type ChooseMeaningRound =
  | { eligible: true; questions: ChooseMeaningQuestion[] }
  | { eligible: false; reason: string; questions: [] };

export type TypeWordQuestion = {
  itemId: string;
  meaningVi: string;
  partOfSpeech: string | null;
  irregularForms: VocabCard["irregularForms"];
  primaryHeadword: string;
  acceptedAnswers: string[];
};

const TEXT_SCORING_CONFIG = {
  mode: "normalized_text" as const,
  ignoreCase: true,
  ignorePunctuation: true,
  trimWhitespace: true,
};

const POS_TAG_RE =
  /\s*\((?:adj|adv|n|v|prep|pron|conj|det|excl|phr\s*v|Br\s*Eng|Am\s*Eng|n\s*&\s*v|adj\s*&\s*adv)\)\s*$/i;

const SPELLING_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["woollen", "woolen"],
  ["colour", "color"],
  ["centre", "center"],
  ["theatre", "theater"],
  ["favourite", "favorite"],
  ["neighbour", "neighbor"],
  ["traveller", "traveler"],
  ["jewellery", "jewelry"],
  ["programme", "program"],
  ["pyjamas", "pajamas"],
  ["tyre", "tire"],
];

function createRng(seed?: number): () => number {
  if (seed === undefined) return Math.random;
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function normalizeMeaning(meaningVi: string): string {
  return meaningVi.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function extractVocabCards(items: StructuredExerciseItemPayload[]): VocabCard[] {
  const cards: VocabCard[] = [];
  for (const item of items) {
    if (item.content.kind !== "study_card") continue;
    cards.push({
      id: item.id,
      position: item.position,
      headword: item.content.headword,
      variants: item.content.variants ?? [],
      ipa: item.content.ipa ?? null,
      meaningVi: item.content.meaningVi,
      partOfSpeech: item.content.partOfSpeech ?? null,
      example: item.content.example ?? null,
      irregularForms: item.content.irregularForms ?? null,
    });
  }
  return cards;
}

function expandSinglePhrase(raw: string): string[] {
  const results = new Set<string>();
  const strippedPos = raw.replace(POS_TAG_RE, "").trim();
  const baseForms = new Set<string>([raw.trim(), strippedPos]);

  for (const form of [...baseForms]) {
    if (!form) continue;
    if (form.includes("(") && form.includes(")")) {
      baseForms.add(form.replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim());
      baseForms.add(form.replace(/[()]/g, "").replace(/\s+/g, " ").trim());
    }
  }

  for (const form of [...baseForms]) {
    if (!form) continue;
    if (form.includes(" / ")) {
      for (const part of form.split(" / ")) {
        if (part.trim()) results.add(part.trim());
      }
    } else if (/^[a-z\s'-]+(?:\/[a-z\s'-]+)+$/i.test(form)) {
      // Expand token-level slash alternatives like "feel better/ill/sick" -> "feel better", "feel ill", "feel sick"
      const tokens = form.split(/\s+/);
      const slashIndex = tokens.findIndex((token) => token.includes("/"));
      if (slashIndex >= 0) {
        const prefix = tokens.slice(0, slashIndex).join(" ");
        const suffix = tokens.slice(slashIndex + 1).join(" ");
        for (const alt of tokens[slashIndex].split("/")) {
          const phrase = [prefix, alt.trim(), suffix].filter(Boolean).join(" ").trim();
          if (phrase) results.add(phrase);
        }
      }
    }
    results.add(form);
  }

  // Add UK/US spelling counterparts where applicable.
  for (const entry of [...results]) {
    const lower = entry.toLowerCase();
    for (const [uk, us] of SPELLING_PAIRS) {
      if (lower.includes(uk)) {
        results.add(lower.replaceAll(uk, us));
      }
      if (lower.includes(us)) {
        results.add(lower.replaceAll(us, uk));
      }
    }
  }

  return [...results].filter((entry) => entry.length > 0);
}

export function expandAcceptedAnswers(
  card: Pick<VocabCard, "headword" | "variants" | "irregularForms">,
): string[] {
  const rawForms = [card.headword, ...card.variants];
  if (card.irregularForms) {
    rawForms.push(card.irregularForms.base);
  }
  const unique = new Set<string>();
  for (const raw of rawForms) {
    for (const expanded of expandSinglePhrase(raw)) {
      unique.add(expanded);
    }
  }
  return [...unique];
}

export function acceptedAnswersForMeaning(cards: VocabCard[], target: VocabCard): string[] {
  const targetMeaning = normalizeMeaning(target.meaningVi);
  const merged = new Set<string>();
  for (const card of cards) {
    if (normalizeMeaning(card.meaningVi) === targetMeaning) {
      for (const answer of expandAcceptedAnswers(card)) {
        merged.add(answer);
      }
    }
  }
  return [...merged];
}

export function paginateFlashcards(cards: VocabCard[], batchSize = 10): VocabCard[][] {
  if (!cards.length) return [];
  const safeSize = Math.max(1, batchSize);
  const batches: VocabCard[][] = [];
  for (let i = 0; i < cards.length; i += safeSize) {
    batches.push(cards.slice(i, i + safeSize));
  }
  return batches;
}

export function buildChooseMeaningRound(
  cards: VocabCard[],
  options: { cardIds?: string[]; roundSize?: number; seed?: number } = {},
): ChooseMeaningRound {
  const rng = createRng(options.seed);
  const byMeaning = new Map<string, VocabCard>();
  for (const card of cards) {
    const key = normalizeMeaning(card.meaningVi);
    if (!byMeaning.has(key)) {
      byMeaning.set(key, card);
    }
  }

  if (byMeaning.size < 2) {
    return {
      eligible: false,
      reason:
        "This deck needs at least two distinct Vietnamese meanings for Choose the meaning. Use Flashcards or Type the word instead.",
      questions: [],
    };
  }

  const candidatePool = options.cardIds?.length
    ? cards.filter((card) => options.cardIds!.includes(card.id))
    : shuffle(cards, rng);

  const selectedCards = candidatePool.slice(0, Math.max(1, options.roundSize ?? 10));
  const distinctEntries = [...byMeaning.entries()];
  const maxOptions = Math.min(4, distinctEntries.length);

  const questions: ChooseMeaningQuestion[] = selectedCards.map((target) => {
    const targetMeaningKey = normalizeMeaning(target.meaningVi);
    const distractorPool = shuffle(
      distinctEntries
        .filter(([meaningKey]) => meaningKey !== targetMeaningKey)
        .map(([, card]) => card),
      rng,
    ).slice(0, maxOptions - 1);

    const choices = shuffle(
      [
        { cardId: target.id, meaningVi: target.meaningVi },
        ...distractorPool.map((card) => ({ cardId: card.id, meaningVi: card.meaningVi })),
      ],
      rng,
    );

    return {
      itemId: target.id,
      headword: target.headword,
      ipa: target.ipa,
      partOfSpeech: target.partOfSpeech,
      correctMeaningVi: target.meaningVi,
      options: choices,
    };
  });

  return { eligible: true, questions };
}

export function buildTypeWordRound(
  cards: VocabCard[],
  options: { cardIds?: string[]; roundSize?: number; seed?: number } = {},
): TypeWordQuestion[] {
  const rng = createRng(options.seed);
  const pool = options.cardIds?.length
    ? cards.filter((card) => options.cardIds!.includes(card.id))
    : shuffle(cards, rng);

  const selected = pool.slice(0, Math.max(1, options.roundSize ?? 10));
  return selected.map((card) => ({
    itemId: card.id,
    meaningVi: card.meaningVi,
    partOfSpeech: card.partOfSpeech,
    irregularForms: card.irregularForms,
    primaryHeadword: card.headword.replace(POS_TAG_RE, "").trim(),
    acceptedAnswers: acceptedAnswersForMeaning(cards, card),
  }));
}

export function checkTypedVocabAnswer(input: string, acceptedAnswers: string[]): boolean {
  const normalizedInput = normalizeTextAnswer(input, TEXT_SCORING_CONFIG);
  if (!normalizedInput) return false;
  return acceptedAnswers.some(
    (answer) => normalizeTextAnswer(answer, TEXT_SCORING_CONFIG) === normalizedInput,
  );
}
