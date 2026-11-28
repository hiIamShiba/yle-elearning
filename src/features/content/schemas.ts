import { z } from "zod";

import { normalizeForScoring } from "@/features/exercises/dictation/normalization";

const title = z.string().trim().min(1).max(200);
const slug = z
  .string()
  .trim()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase words separated by hyphens.")
  .max(120);

export const permissionSchema = z.enum([
  "unknown",
  "owned",
  "licensed",
  "permission-granted",
  "reference-only",
]);

export const exerciseSchema = z.object({
  id: z.uuid().optional(),
  courseId: z.uuid("Choose a destination course."),
  skillId: z.uuid(),
  slug,
  title,
  instructions: z.string().trim().max(4000),
  difficulty: z.string().trim().max(80),
  provider: title,
  sourceUrl: z.union([z.literal(""), z.url()]),
  permissionStatus: permissionSchema,
});

export const transcriptSchema = z
  .string()
  .trim()
  .min(1)
  .max(5000)
  .refine((value) => {
    const words = normalizeForScoring(value, {
      mode: "word_accuracy",
      ignoreCase: true,
      ignorePunctuation: true,
    });
    return words.length > 0 && words.length <= 900;
  }, "Use a transcript with 1 to 900 words.");

export const itemSchema = z.object({
  exerciseId: z.uuid(),
  id: z.uuid().optional(),
  position: z.coerce.number().int().min(1).max(200),
  prompt: z.string().trim().max(1000),
  transcript: transcriptSchema,
});

export const courseSchema = z.object({
  id: z.uuid().optional(),
  slug,
  name: title,
  level: z.string().trim().max(80),
  description: z.string().trim().max(4000),
  skillIds: z.array(z.uuid()).max(30),
  published: z.boolean(),
});

export const importSchema = z
  .object({
    courseSlug: slug,
    skillCode: z.string().regex(/^[A-Z_]+$/),
    exerciseType: z.literal("dictation"),
    slug,
    title,
    instructions: z.string().trim().max(4000),
    source: z.object({
      provider: title,
      sourceUrl: z.url().nullable(),
      permissionStatus: permissionSchema,
    }),
    audio: z.object({ objectKey: z.string().min(1).max(512) }),
    items: z
      .array(
        z.object({
          position: z.number().int().positive(),
          startMs: z.number().int().nonnegative(),
          endMs: z.number().int().positive(),
          transcript: transcriptSchema,
          scoring: z.object({
            mode: z.literal("word_accuracy"),
            ignoreCase: z.boolean(),
            ignorePunctuation: z.boolean(),
          }),
        }),
      )
      .min(1)
      .max(200),
  })
  .superRefine((input, ctx) => {
    input.items.forEach((item, index) => {
      if (item.position !== index + 1) {
        ctx.addIssue({ code: "custom", message: "Item positions must be consecutive, starting at 1." });
      }
      if (item.endMs <= item.startMs) {
        ctx.addIssue({ code: "custom", message: "Each segment must end after it starts." });
      }
    });
    if (
      input.audio.objectKey.startsWith("/") ||
      input.audio.objectKey.includes("\\") ||
      input.audio.objectKey.split("/").some((part) => !part || part === "..")
    ) {
      ctx.addIssue({ code: "custom", message: "Invalid audio object key." });
    }
  });

export function canManageCourseContent(
  role: string,
  assignedCourseIds: readonly string[],
  courseId: string | null | undefined,
): boolean {
  if (role === "admin") return true;
  if (role !== "teacher" || !courseId) return false;
  return assignedCourseIds.includes(courseId);
}

export function publicationIssues(input: {
  permissionStatus: string;
  items: { position: number; transcript: string; hasAudio: boolean }[];
}) {
  const issues: string[] = [];
  if (!["owned", "licensed", "permission-granted"].includes(input.permissionStatus)) {
    issues.push("Confirm content permission before publishing.");
  }
  if (input.items.length > 200) issues.push("An exercise can contain at most 200 items.");
  if (!input.items.length) issues.push("Add at least one dictation item.");
  if (input.items.some((item, i) => item.position !== i + 1)) {
    issues.push("Item positions must be consecutive, starting at 1.");
  }
  if (input.items.some((item) => !transcriptSchema.safeParse(item.transcript).success)) {
    issues.push("Every item needs a transcript.");
  }
  if (input.items.some((item) => !item.hasAudio)) issues.push("Attach ready audio to every item.");
  return issues;
}
