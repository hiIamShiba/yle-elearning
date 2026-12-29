// node --import ./scripts/content-loader.mjs scripts/build-listening-dictation.ts <sheet> <paper> <manifest> <new-private-directory>
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";
import { importSchema } from "@/features/content/schemas";
import { isSafeStorageKey, structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import { normalizeForScoring } from "@/features/exercises/dictation/normalization";
import { isAllowedAudioMimeType } from "@/lib/media/mime";

const text = z.string().trim().min(1);
const position = z.number().int().positive();
const passageId = text.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const timing = {
  startMs: z.number().int().nonnegative(),
  endMs: position,
  reviewer: text,
  notes: text.optional(),
};

const sheetSchema = z.strictObject({
  paperSlug: text.regex(/^listening-test-0[1-4]$/),
  partKey: text.regex(/^part-[1-4]$/),
  objectKey: text.refine(isSafeStorageKey),
  durationMs: position,
  permission: z.strictObject({
    reference: text,
    reviewer: text,
    attribution: text,
    uses: z.array(z.enum(["playback", "transcription", "grading", "feedback", "study"])).length(5),
  }),
  coverageReviewer: text,
  instructions: text,
  passages: z.array(z.strictObject({
    id: passageId,
    questions: z.array(position),
    firstPosition: position,
    lastPosition: position,
  })).min(1),
  rows: z.array(z.discriminatedUnion("include", [
    z.strictObject({
      ...timing,
      include: z.literal(true),
      passageId,
      position,
      speaker: text,
      transcript: text,
    }),
    z.strictObject({
      ...timing,
      include: z.literal(false),
      reason: text,
      transcript: text.optional(),
      speaker: text.optional(),
    }),
  ])).min(1),
  sections: z.array(z.strictObject({
    firstPassage: passageId,
    lastPassage: passageId,
  })).min(2).optional(),
});

type Sheet = z.infer<typeof sheetSchema>;
const manifestSchema = z.object({
  assets: z.array(z.object({
    objectKey: text.refine(isSafeStorageKey),
    exerciseSlug: text,
    partKey: text,
    assetKind: z.enum(["audio", "image"]),
    mimeType: text,
    durationMs: position.nullable(),
  })),
});
const scoring = { mode: "word_accuracy" as const, ignoreCase: true, ignorePunctuation: true };
const questionRanges = [[1, 7], [8, 13], [14, 19], [20, 25]];

function resolveSource(sheet: Sheet, rawPaper: unknown, rawManifest: unknown) {
  const paper = structuredExerciseImportSchema.parse(rawPaper);
  if (paper.exerciseType !== "listening_test" || paper.courseSlug !== "b1-preliminary" ||
      paper.skillCode !== "LISTENING" || paper.slug !== sheet.paperSlug) {
    throw new Error("The timing sheet must match the B1 Listening paper.");
  }
  const part = paper.parts.find(part => part.partKey === sheet.partKey);
  if (!part || part.partKey !== `part-${part.position}` || part.audioObjectKey !== sheet.objectKey ||
      !sheet.objectKey.startsWith(`courses/b1-preliminary/LISTENING/${paper.slug}/audio/`) ||
      paper.parts.filter(p => p.audioObjectKey === sheet.objectKey).length !== 1) {
    throw new Error("The paper part and recording must match the timing sheet.");
  }
  const { assets } = manifestSchema.parse(rawManifest);
  if (new Set(assets.map(asset => asset.objectKey)).size !== assets.length) {
    throw new Error("Duplicate manifest object key.");
  }
  const recordings = assets.filter(asset => asset.assetKind === "audio" &&
    asset.exerciseSlug === paper.slug && asset.partKey === part.partKey);
  const [recording] = recordings;
  if (recordings.length !== 1 || recording.objectKey !== part.audioObjectKey ||
      !isAllowedAudioMimeType(recording.mimeType) || recording.durationMs !== sheet.durationMs) {
    throw new Error("Expected one matching manifest recording with the reviewed duration.");
  }
  const { attribution, ...source } = paper.source;
  if (!["owned", "licensed", "permission-granted"].includes(source.permissionStatus) ||
      new Set(sheet.permission.uses).size !== 5 ||
      (attribution && attribution !== sheet.permission.attribution)) {
    throw new Error("Confirm all five permitted uses and the required source attribution.");
  }
  const [first, last] = questionRanges[part.position - 1];
  const questions = paper.items.filter(item => item.partKey === part.partKey);
  if (questions.length !== last - first + 1 || questions.some((item, i) =>
    item.itemKind !== "question" || item.position !== first + i ||
    Number(item.sourceRef?.questionNumber) !== first + i)) {
    throw new Error("The paper part has missing or out-of-order questions.");
  }
  return { source, part, questions };
}

function validateCoverage(sheet: Sheet, firstQuestion: number, questionCount: number) {
  let endMs = 0;
  for (const [index, row] of sheet.rows.entries()) {
    if (row.startMs !== endMs || row.endMs <= row.startMs || row.endMs > sheet.durationMs) {
      throw new Error(`Row ${index + 1} has a gap, overlap or invalid time range.`);
    }
    if (row.reviewer.toLowerCase() === sheet.coverageReviewer.toLowerCase()) {
      throw new Error("Coverage requires a second reviewer.");
    }
    endMs = row.endMs;
  }
  if (endMs !== sheet.durationMs) throw new Error("Explain the gap at the end of the recording.");

  const lines = sheet.rows.filter(row => row.include);
  const ids = new Set<string>();
  let nextPosition = 1;
  let nextQuestion = firstQuestion;
  for (const passage of sheet.passages) {
    if (ids.has(passage.id) || passage.firstPosition !== nextPosition ||
        passage.lastPosition < nextPosition || passage.lastPosition > lines.length) {
      throw new Error("Each passage must have a unique ID and a consecutive item range.");
    }
    ids.add(passage.id);
    if (firstQuestion < 14 && passage.questions.length !== 1) {
      throw new Error("Each dialogue must cover one question.");
    }
    for (const question of passage.questions) {
      if (question !== nextQuestion++) throw new Error("Questions must be covered once in order.");
    }
    for (; nextPosition <= passage.lastPosition; nextPosition++) {
      const row = lines[nextPosition - 1];
      if (row.position !== nextPosition || row.passageId !== passage.id) {
        throw new Error("Included positions and passage IDs must match the coverage ranges.");
      }
    }
  }
  if (nextPosition !== lines.length + 1 || nextQuestion !== firstQuestion + questionCount) {
    throw new Error("Coverage must account for every included line and question.");
  }
  return lines;
}

function sectionRanges(sheet: Sheet) {
  if (!sheet.sections) return [{ firstPosition: 1, lastPosition: sheet.passages.at(-1)!.lastPosition }];
  let next = 0;
  const ranges = sheet.sections.map(section => {
    const first = sheet.passages[next];
    const last = sheet.passages.findIndex(p => p.id === section.lastPassage);
    if (first?.id !== section.firstPassage || last < next) {
      throw new Error("Sections must cover consecutive whole passages without gaps or overlap.");
    }
    next = last + 1;
    return { firstPosition: first.firstPosition, lastPosition: sheet.passages[last].lastPosition };
  });
  if (next !== sheet.passages.length) throw new Error("Sections must cover every passage.");
  return ranges;
}

export function buildListeningDictation(rawSheet: unknown, rawPaper: unknown, rawManifest: unknown) {
  const sheet = sheetSchema.parse(rawSheet);
  const { source, part, questions } = resolveSource(sheet, rawPaper, rawManifest);
  const lines = validateCoverage(sheet, questions[0].position, questions.length);
  const ranges = sectionRanges(sheet);
  const lessons = ranges.map(({ firstPosition, lastPosition }, index) => {
    const section = String(index + 1).padStart(2, "0");
    const suffix = sheet.sections ? `-section-${section}` : "";
    const label = sheet.sections ? ` · Section ${index + 1} (lines ${firstPosition}–${lastPosition})` : "";
    return importSchema.parse({
      courseSlug: "b1-preliminary",
      skillCode: "LISTENING",
      exerciseType: "dictation",
      slug: `${sheet.paperSlug}-${part.partKey}-dictation${suffix}`,
      title: `PET Listening Test ${Number(sheet.paperSlug.slice(-2))} · Part ${part.position} · Dictation${label}`,
      instructions: `${sheet.instructions}\n\n${sheet.permission.attribution}`,
      source,
      audio: { objectKey: part.audioObjectKey },
      items: lines.slice(firstPosition - 1, lastPosition).map(({ startMs, endMs, transcript }, i) => ({
        position: i + 1, startMs, endMs, transcript, scoring,
      })),
    });
  });
  if (new Set(lessons.map(lesson => lesson.slug)).size !== lessons.length) {
    throw new Error("Duplicate lesson slug.");
  }
  const wording = new Map<string, number[]>();
  for (const line of lines) {
    const key = normalizeForScoring(line.transcript, scoring).join(" ");
    const positions = wording.get(key) ?? [];
    positions.push(line.position);
    wording.set(key, positions);
  }
  const review = {
    ...sheet,
    lessons: lessons.map(({ slug }, i) => ({ slug, ...ranges[i] })),
    repeatedWording: [...wording.values()].filter(positions => positions.length > 1),
  };
  return { lessons, review };
}

async function main(args: string[]) {
  if (args.length !== 4) {
    throw new Error("Provide the sheet, paper, manifest and a new private output directory.");
  }
  const [sheet, paper, manifest] = await Promise.all(args.slice(0, 3).map(async file =>
    JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/, "")) as unknown,
  ));
  const { lessons, review } = buildListeningDictation(sheet, paper, manifest);
  const target = resolve(args[3]);
  const directory = join(await realpath(dirname(target)), basename(target));
  const root = await realpath(fileURLToPath(new URL("..", import.meta.url)));
  const path = relative(root, directory);
  if (!isAbsolute(path) && path.split(/[/\\]/)[0] !== "..") {
    throw new Error("Keep transcripts and generated lessons outside the repository.");
  }
  await mkdir(directory, { mode: 0o700 });
  for (const lesson of lessons) {
    await writeFile(join(directory, `${lesson.slug}.json`), JSON.stringify(lesson, null, 2) + "\n", {
      flag: "wx", mode: 0o600,
    });
  }
  await writeFile(join(directory, "review.json"), JSON.stringify(review, null, 2) + "\n", {
    flag: "wx", mode: 0o600,
  });
  console.log(`Created ${lessons.length} draft file(s). Repeated wording groups to review: ${review.repeatedWording.length}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof z.ZodError
      ? error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`).join("\n")
      : error instanceof Error ? error.message : "Conversion failed.");
    process.exitCode = 1;
  });
}
