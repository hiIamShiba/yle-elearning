import { z } from "zod";

export const structuredFeedbackSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("exact_option"),
    selectedOptionId: z.string().nullable(),
    correctOptionId: z.string(),
    explanation: z.string().nullable().optional(),
  }),
  z.object({
    mode: z.literal("normalized_text"),
    responseText: z.string(),
    acceptedAnswers: z.array(z.string()),
    explanation: z.string().nullable().optional(),
  }),
  z.object({
    mode: z.literal("self_check"),
    responseText: z.string(),
    modelAnswers: z.array(z.string()),
    rubric: z.string().nullable().optional(),
  }),
]);

const wordFeedbackSchema = z.array(z.object({
  type: z.enum(["correct", "missing", "extra", "substituted"]),
  expected: z.string().optional(),
  response: z.string().optional(),
}));

const dictationFeedbackSchema = z.object({
  mode: z.literal("dictation"),
  diff: wordFeedbackSchema,
  transcript: z.string(),
  explanation: z.string().nullable().optional(),
});

export function parseDictationReview(value: unknown) {
  const saved = dictationFeedbackSchema.safeParse(value);
  if (saved.success) return saved.data;
  const legacy = wordFeedbackSchema.safeParse(value);
  if (!legacy.success) return undefined;
  return {
    diff: legacy.data,
    transcript: legacy.data.flatMap((entry) => entry.expected ?? []).join(" "),
    explanation: null,
  };
}
