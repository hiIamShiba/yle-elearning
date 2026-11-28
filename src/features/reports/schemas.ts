import { z } from "zod";

export const createReportSchema = z.object({
  exerciseId: z.uuid(),
  recipientId: z.uuid("Choose a responsible teacher."),
  reason: z
    .string()
    .trim()
    .min(1, "Enter a reason for this report.")
    .max(2000, "Reason must be 2000 characters or fewer."),
  requestKey: z.string().trim().min(8).max(120).optional(),
});

export const updateReportStatusSchema = z.object({
  reportId: z.uuid(),
  status: z.enum(["acknowledged", "resolved"]),
  resolutionNote: z.string().trim().max(2000).optional(),
});
