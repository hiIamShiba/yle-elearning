import type { ItemAnswerKey } from "@/features/exercises/contracts/types";

export type NormalizedTextScoringConfig = {
  mode: "normalized_text";
  ignoreCase: boolean;
  ignorePunctuation: boolean;
  trimWhitespace: boolean;
};

export type StructuredResponseInput = {
  exerciseItemId: string;
  optionId?: string;
  text?: string;
};

export type StructuredItemFeedback =
  | {
      mode: "exact_option";
      selectedOptionId: string | null;
      correctOptionId: string;
      explanation: string | null;
    }
  | {
      mode: "normalized_text";
      responseText: string;
      acceptedAnswers: string[];
      explanation: string | null;
    }
  | {
      mode: "self_check";
      responseText: string;
      modelAnswers: string[];
      rubric: string | null;
    };

export type GradedStructuredItem = {
  exerciseItemId: string;
  itemKind: "question" | "self_check";
  score: number | null;
  isCorrect: boolean | null;
  feedback: StructuredItemFeedback;
};

export type GradeStructuredSubmissionResult = {
  score: number;
  maxScore: number;
  items: GradedStructuredItem[];
};

export function normalizeTextAnswer(raw: string, config: NormalizedTextScoringConfig): string {
  let value = raw.normalize("NFKC");
  if (config.trimWhitespace) {
    value = value.trim().replace(/\s+/g, " ");
  }
  if (config.ignoreCase) {
    value = value.toLowerCase();
  }
  if (config.ignorePunctuation) {
    value = value.replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim();
  }
  return value;
}

export function gradeStructuredItem(args: {
  exerciseItemId: string;
  itemKind: "question" | "self_check";
  response: StructuredResponseInput | undefined;
  answerKey: ItemAnswerKey;
}): GradedStructuredItem {
  const { exerciseItemId, itemKind, response, answerKey } = args;

  if (answerKey.scoringConfig.mode === "exact_option" && "correctOptionId" in answerKey.answer) {
    const selectedOptionId = response?.optionId?.trim() || null;
    const isCorrect = selectedOptionId === answerKey.answer.correctOptionId;
    return {
      exerciseItemId,
      itemKind,
      score: isCorrect ? 1 : 0,
      isCorrect,
      feedback: {
        mode: "exact_option",
        selectedOptionId,
        correctOptionId: answerKey.answer.correctOptionId,
        explanation: answerKey.answer.explanation ?? null,
      },
    };
  }

  if (answerKey.scoringConfig.mode === "normalized_text" && "acceptedAnswers" in answerKey.answer) {
    const scoringConfig = answerKey.scoringConfig;
    const rawText = response?.text ?? "";
    const normalizedResponse = normalizeTextAnswer(rawText, scoringConfig);
    const isCorrect =
      normalizedResponse.length > 0 &&
      answerKey.answer.acceptedAnswers.some(
        (accepted) => normalizeTextAnswer(accepted, scoringConfig) === normalizedResponse,
      );
    return {
      exerciseItemId,
      itemKind,
      score: isCorrect ? 1 : 0,
      isCorrect,
      feedback: {
        mode: "normalized_text",
        responseText: rawText,
        acceptedAnswers: answerKey.answer.acceptedAnswers,
        explanation: answerKey.answer.explanation ?? null,
      },
    };
  }

  // self_check: never included in auto-accuracy; model answers appear only after a committed non-empty response.
  const rawText = (response?.text ?? "").trim();
  const modelAnswers = "modelAnswers" in answerKey.answer ? answerKey.answer.modelAnswers : [];
  const rubric = "rubric" in answerKey.answer ? (answerKey.answer.rubric ?? null) : null;
  return {
    exerciseItemId,
    itemKind: "self_check",
    score: null,
    isCorrect: null,
    feedback: {
      mode: "self_check",
      responseText: rawText,
      modelAnswers: rawText.length > 0 ? modelAnswers : [],
      rubric: rawText.length > 0 ? rubric : null,
    },
  };
}

export function gradeStructuredSubmission(args: {
  items: Array<{
    id: string;
    itemKind: "question" | "self_check";
    answerKey: ItemAnswerKey;
  }>;
  responses: StructuredResponseInput[];
}): GradeStructuredSubmissionResult {
  const responseMap = new Map(args.responses.map((entry) => [entry.exerciseItemId, entry]));
  const graded = args.items.map((item) =>
    gradeStructuredItem({
      exerciseItemId: item.id,
      itemKind: item.itemKind,
      response: responseMap.get(item.id),
      answerKey: item.answerKey,
    }),
  );

  let score = 0;
  let maxScore = 0;
  for (const item of graded) {
    if (item.itemKind === "question" && item.score !== null) {
      maxScore += 1;
      score += item.score;
    }
  }

  return { score, maxScore, items: graded };
}
