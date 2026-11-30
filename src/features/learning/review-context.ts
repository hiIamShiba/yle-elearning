import { z } from "zod";
import { partStimulusSchema } from "@/features/exercises/contracts/schemas";

const reviewMediaSchema = z.object({ assetId: z.uuid().nullable(), alt: z.string().nullable() });
const reviewOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  text: z.string().optional(),
  image: reviewMediaSchema.optional(),
});

export const reviewContextSchema = z.object({
  position: z.number().int(),
  prompt: z.string().nullable(),
  stem: z.string().optional(),
  sourceSentence: z.string().nullable().optional(),
  guidance: z.string().nullable().optional(),
  options: z.array(reviewOptionSchema).optional(),
  partId: z.string().nullable().optional(),
  part: z.object({
    title: z.string(),
    instructions: z.string().nullable(),
    stimulus: partStimulusSchema.optional(),
    audio: reviewMediaSchema.optional(),
    image: reviewMediaSchema.optional(),
  }).optional(),
  segment: z.object({
    assetId: z.uuid(),
    startMs: z.number(),
    endMs: z.number(),
  }).optional(),
});

export type ReviewContext = z.infer<typeof reviewContextSchema>;

export function parseReviewContext(feedback: unknown) {
  const parsed = z.object({ context: reviewContextSchema }).safeParse(feedback);
  return parsed.success ? parsed.data.context : undefined;
}

export function reviewMediaIds(context: ReviewContext) {
  return [context.part?.audio?.assetId, context.part?.image?.assetId, context.segment?.assetId,
    ...(context.options?.map((option) => option.image?.assetId) ?? [])]
    .filter((id): id is string => typeof id === "string");
}
