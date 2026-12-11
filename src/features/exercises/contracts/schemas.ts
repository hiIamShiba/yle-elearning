import { z } from "zod";
import { validateReadingPaperPresentation } from "@/features/exercises/reading/presentation";
import { EXERCISE_REGISTRY } from "@/features/exercises/registry";

const titleSchema = z.string().trim().min(1).max(200);
const slugSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase words separated by hyphens.")
  .max(120);
const stableKeySchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/, "Use a stable alphanumeric key without spaces.")
  .max(120);

export function isSafeStorageKey(key: string): boolean {
  if (!key || key.length > 512) return false;
  if (key.startsWith("/") || key.endsWith("/") || key.includes("\\")) return false;
  return !key.split("/").some((segment) => !segment || segment === "." || segment === "..");
}

const storageKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .refine(isSafeStorageKey, "Invalid object storage key.");

export const permissionStatusSchema = z.enum([
  "unknown",
  "owned",
  "licensed",
  "permission-granted",
  "reference-only",
]);

export const exerciseSourceSchema = z.object({
  provider: titleSchema,
  sourceUrl: z.url().nullable(),
  permissionStatus: permissionStatusSchema,
  attribution: z.string().trim().max(500).nullable().optional(),
});

export const sourceRefSchema = z.object({
  sourceId: z.string().trim().min(1).max(32),
  page: z.number().int().positive().optional(),
  questionNumber: z.union([z.string().trim().min(1).max(32), z.number().int().positive()]).optional(),
  trackPart: z.string().trim().min(1).max(64).optional(),
});

export const optionSchema = z.object({
  id: stableKeySchema,
  label: z.string().trim().min(1).max(40),
  text: z.string().trim().max(1000).optional(),
  imageObjectKey: storageKeySchema.optional(),
  imageAlt: z.string().trim().max(500).optional(),
});

export const partStimulusSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({
    kind: z.literal("passage"),
    title: z.string().trim().max(200).optional(),
    paragraphs: z.array(z.string().trim().min(1).max(8000)).min(1).max(40),
  }),
  z.object({
    kind: z.literal("notices"),
    cards: z
      .array(
        z.object({
          id: stableKeySchema,
          label: z.string().trim().max(80).optional(),
          heading: z.string().trim().max(200).optional(),
          body: z.string().trim().min(1).max(2000),
          footer: z.string().trim().max(300).optional(),
        }),
      )
      .min(1)
      .max(20),
  }),
  z.object({
    kind: z.literal("option_bank"),
    heading: z.string().trim().max(200).optional(),
    options: z
      .array(
        z.object({
          id: stableKeySchema,
          label: z.string().trim().min(1).max(40),
          text: z.string().trim().min(1).max(4000),
        }),
      )
      .min(2)
      .max(20),
  }),
  z.object({
    kind: z.literal("theory"),
    summary: z.string().trim().max(2000).optional(),
  }),
]);

export const exercisePartImportSchema = z.object({
  partKey: stableKeySchema,
  position: z.number().int().positive().max(100),
  title: titleSchema,
  instructions: z.string().trim().max(4000).nullable().optional(),
  stimulus: partStimulusSchema.default({ kind: "none" }),
  metadata: z.record(z.string(), z.unknown()).default({}),
  audioObjectKey: storageKeySchema.optional(),
  imageObjectKey: storageKeySchema.optional(),
  imageAlt: z.string().trim().max(500).optional(),
});

export const itemContentSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("study_card"),
    headword: z.string().trim().min(1).max(200),
    variants: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
    ipa: z.string().trim().max(120).nullable().optional(),
    meaningVi: z.string().trim().min(1).max(500),
    partOfSpeech: z.string().trim().max(80).nullable().optional(),
    example: z.string().trim().max(500).nullable().optional(),
    irregularForms: z
      .object({
        base: z.string().trim().min(1).max(100),
        past: z.string().trim().min(1).max(100),
        pastParticiple: z.string().trim().min(1).max(100),
      })
      .nullable()
      .optional(),
  }),
  z.object({
    kind: z.literal("theory_block"),
    heading: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(12000),
    examples: z.array(z.string().trim().min(1).max(1000)).max(30).optional(),
    table: z
      .object({
        headers: z.array(z.string().trim().min(1).max(200)).min(1).max(10),
        rows: z.array(z.array(z.string().trim().max(1000)).min(1).max(10)).min(1).max(50),
      })
      .nullable()
      .optional(),
    callout: z.string().trim().max(1000).nullable().optional(),
  }),
  z.object({
    kind: z.literal("single_choice"),
    stem: z.string().trim().min(1).max(4000),
    options: z.array(optionSchema).min(2).max(12),
  }),
  z.object({
    kind: z.literal("matching"),
    stem: z.string().trim().min(1).max(4000),
    options: z.array(optionSchema).min(2).max(20).optional(),
  }),
  z.object({
    kind: z.literal("short_text"),
    stem: z.string().trim().min(1).max(4000),
    sourceSentence: z.string().trim().max(2000).nullable().optional(),
    placeholder: z.string().trim().max(200).nullable().optional(),
    maxWords: z.number().int().positive().max(50).optional(),
  }),
  z.object({
    kind: z.literal("self_check"),
    stem: z.string().trim().min(1).max(4000),
    sourceSentence: z.string().trim().max(2000).nullable().optional(),
    guidance: z.string().trim().max(2000).nullable().optional(),
  }),
]);

export const exactOptionKeySchema = z.object({
  answer: z.object({
    correctOptionId: stableKeySchema,
    explanation: z.string().trim().max(2000).nullable().optional(),
  }),
  scoringConfig: z.object({
    mode: z.literal("exact_option"),
  }),
});

export const normalizedTextKeySchema = z.object({
  answer: z.object({
    acceptedAnswers: z.array(z.string().trim().min(1).max(500)).min(1).max(50),
    explanation: z.string().trim().max(2000).nullable().optional(),
  }),
  scoringConfig: z.object({
    mode: z.literal("normalized_text"),
    ignoreCase: z.boolean(),
    ignorePunctuation: z.boolean(),
    trimWhitespace: z.boolean(),
  }),
});

export const selfCheckKeySchema = z.object({
  answer: z.object({
    modelAnswers: z.array(z.string().trim().min(1).max(1000)).min(1).max(20),
    rubric: z.string().trim().max(2000).nullable().optional(),
  }),
  scoringConfig: z.object({
    mode: z.literal("self_check"),
  }),
});

export const itemAnswerKeySchema = z.union([
  exactOptionKeySchema,
  normalizedTextKeySchema,
  selfCheckKeySchema,
]);

export const structuredItemImportSchema = z.object({
  stableKey: stableKeySchema,
  partKey: stableKeySchema,
  position: z.number().int().positive().max(1000),
  itemKind: z.enum(["question", "study_card", "theory_block", "self_check"]),
  prompt: z.string().trim().max(1000).nullable().optional(),
  content: itemContentSchema,
  sourceRef: sourceRefSchema.nullable().optional(),
  answerKey: itemAnswerKeySchema.optional(),
});

export const structuredExerciseTypeSchema = z.enum([
  "vocab_deck",
  "grammar_lesson",
  "grammar_bank",
  "reading_test",
  "listening_test",
]);

export const structuredExerciseImportSchema = z
  .object({
    courseSlug: slugSchema,
    skillCode: z.string().regex(/^[A-Z_]+$/),
    exerciseType: structuredExerciseTypeSchema,
    slug: slugSchema,
    title: titleSchema,
    instructions: z.string().trim().max(4000).nullable().optional(),
    difficulty: z.string().trim().max(80).nullable().optional(),
    contentVersion: z.string().trim().min(1).max(64).nullable().optional(),
    settings: z.record(z.string(), z.unknown()).default({}),
    source: exerciseSourceSchema,
    parts: z.array(exercisePartImportSchema).min(1).max(100),
    items: z.array(structuredItemImportSchema).min(1).max(500),
  })
  .superRefine((input, ctx) => {
    const allowedSkills = EXERCISE_REGISTRY[input.exerciseType].allowedSkillCodes;
    if (!allowedSkills.includes(input.skillCode)) {
      ctx.addIssue({
        code: "custom",
        path: ["skillCode"],
        message: `${input.exerciseType} must use skill ${allowedSkills.join(" or ")}, received ${input.skillCode}.`,
      });
    }

    const partsByKey = new Map<string, (typeof input.parts)[number]>();
    input.parts.forEach((part, index) => {
      if (part.position !== index + 1) {
        ctx.addIssue({
          code: "custom",
          path: ["parts", index, "position"],
          message: "Part positions must be consecutive, starting at 1.",
        });
      }
      if (partsByKey.has(part.partKey)) {
        ctx.addIssue({
          code: "custom",
          path: ["parts", index, "partKey"],
          message: `Duplicate partKey "${part.partKey}".`,
        });
      }
      partsByKey.set(part.partKey, part);
    });

    const seenStableKeys = new Set<string>();
    input.items.forEach((item, index) => {
      if (item.position !== index + 1) {
        ctx.addIssue({
          code: "custom",
          path: ["items", index, "position"],
          message: "Item positions must be consecutive, starting at 1.",
        });
      }
      if (seenStableKeys.has(item.stableKey)) {
        ctx.addIssue({
          code: "custom",
          path: ["items", index, "stableKey"],
          message: `Duplicate stableKey "${item.stableKey}".`,
        });
      }
      seenStableKeys.add(item.stableKey);

      const part = partsByKey.get(item.partKey);
      if (!part) {
        ctx.addIssue({
          code: "custom",
          path: ["items", index, "partKey"],
          message: `Unknown partKey "${item.partKey}".`,
        });
      }

      if (item.itemKind === "study_card" || item.itemKind === "theory_block") {
        if (item.content.kind !== item.itemKind) {
          ctx.addIssue({
            code: "custom",
            path: ["items", index, "content", "kind"],
            message: `Item with itemKind "${item.itemKind}" must have matching content.kind.`,
          });
        }
        if (item.answerKey) {
          ctx.addIssue({
            code: "custom",
            path: ["items", index, "answerKey"],
            message: `Study/theory items must not carry an answerKey.`,
          });
        }
        return;
      }

      if (item.itemKind === "self_check") {
        if (item.content.kind !== "self_check") {
          ctx.addIssue({
            code: "custom",
            path: ["items", index, "content", "kind"],
            message: `Self-check item must use content.kind "self_check".`,
          });
        }
        if (!item.answerKey || item.answerKey.scoringConfig.mode !== "self_check") {
          ctx.addIssue({
            code: "custom",
            path: ["items", index, "answerKey"],
            message: `Self-check item requires a self_check answerKey.`,
          });
        }
        return;
      }

      // itemKind === "question"
      if (
        item.content.kind !== "single_choice" &&
        item.content.kind !== "matching" &&
        item.content.kind !== "short_text"
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["items", index, "content", "kind"],
          message: `Question item cannot use content.kind "${item.content.kind}".`,
        });
        return;
      }

      if (item.content.kind === "short_text") {
        if (!item.answerKey || item.answerKey.scoringConfig.mode !== "normalized_text") {
          ctx.addIssue({
            code: "custom",
            path: ["items", index, "answerKey"],
            message: `Short-text question "${item.stableKey}" requires a normalized_text answerKey.`,
          });
        }
        return;
      }

      if (
        !item.answerKey ||
        item.answerKey.scoringConfig.mode !== "exact_option" ||
        !("correctOptionId" in item.answerKey.answer)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["items", index, "answerKey"],
          message: `Choice/matching question "${item.stableKey}" requires an exact_option answerKey.`,
        });
        return;
      }

      const bankOptions =
        part?.stimulus.kind === "option_bank" ? part.stimulus.options : undefined;

      const options = item.content.options ?? bankOptions;

      if (!options?.length) {
        ctx.addIssue({
          code: "custom",
          path: ["items", index, "content"],
          message: `Choice/matching question "${item.stableKey}" needs item options or a part option_bank.`,
        });
        return;
      }

      if (bankOptions && item.content.options) {
        const bankIds = bankOptions.map((option) => option.id);
        const itemOptIds = item.content.options.map((option) => option.id);
        const mismatch =
          bankIds.length !== itemOptIds.length ||
          bankIds.some((id, idx) => id !== itemOptIds[idx]);
        if (mismatch) {
          ctx.addIssue({
            code: "custom",
            path: ["items", index, "content", "options"],
            message: `Item "${item.stableKey}" options in part "${part!.partKey}" do not match the part option_bank.`,
          });
        }
      }

      const optionIds = new Set(options.map((option) => option.id));
      if (optionIds.size !== options.length) {
        ctx.addIssue({
          code: "custom",
          path: ["items", index, "content", "options"],
          message: `Options in "${item.stableKey}" must have unique ids.`,
        });
      }

      const correctOptionId = item.answerKey.answer.correctOptionId;
      if (bankOptions) {
        const bankOptionIds = new Set(bankOptions.map((option) => option.id));
        if (bankOptionIds.size !== bankOptions.length) {
          ctx.addIssue({
            code: "custom",
            path: ["parts"],
            message: `Part "${part!.partKey}" option_bank must have unique option ids.`,
          });
        }
        if (!bankOptionIds.has(correctOptionId)) {
          ctx.addIssue({
            code: "custom",
            path: ["items", index, "answerKey", "answer", "correctOptionId"],
            message: `correctOptionId "${correctOptionId}" in "${item.stableKey}" does not exist in part "${part!.partKey}" option_bank.`,
          });
        }
      } else if (!optionIds.has(correctOptionId)) {
        ctx.addIssue({
          code: "custom",
          path: ["items", index, "answerKey", "answer", "correctOptionId"],
          message: `correctOptionId "${correctOptionId}" does not match any option in "${item.stableKey}".`,
        });
      }
    });

    for (const message of validateReadingPaperPresentation(input)) {
      ctx.addIssue({
        code: "custom",
        path: ["parts"],
        message,
      });
    }
  });
