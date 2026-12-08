import { z } from "zod";

export const dictationAnswerKeySchema = z.object({
  transcript: z.string().min(1),
  explanation: z.string().nullable().optional(),
});

export const dictationScoringConfigSchema = z.object({
  mode: z.literal("word_accuracy"),
  ignoreCase: z.boolean(),
  ignorePunctuation: z.boolean(),
});
