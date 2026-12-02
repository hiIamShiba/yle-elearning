import { z } from "zod";

export const reviewResponseSchema = z.object({
  optionId: z.string().nullish(),
  selectedOptionId: z.string().nullish(),
  selectedLabel: z.string().nullish(),
  text: z.string().nullish(),
});

export function resolveReviewResponse(
  rawResponse: unknown,
  structuredOptionId?: string | null,
): { selectedId: string | undefined; displayResponse: string } {
  const parsed = reviewResponseSchema.safeParse(rawResponse);
  const response = parsed.success ? parsed.data : undefined;
  const responseOptionId = response?.optionId?.trim() || response?.selectedOptionId?.trim() || undefined;
  const selectedId = structuredOptionId?.trim() || responseOptionId;
  const displayResponse = !parsed.success
    ? "Response unavailable"
    : response?.text?.trim()
      ? response.text
      : response?.selectedLabel?.trim() || selectedId || "No response";
  return { selectedId, displayResponse };
}
