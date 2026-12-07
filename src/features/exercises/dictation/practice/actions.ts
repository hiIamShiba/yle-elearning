"use server";

import { z } from "zod";

import { gradePracticeSentence } from "@/features/exercises/dictation/practice/feedback";
import { startPracticeWorkspace } from "@/features/exercises/dictation/practice/loader";
import {
  mutatePractice,
  PracticeRequestError,
  toPracticeItem,
  toPracticeResult,
  toStudyLine,
} from "@/features/exercises/dictation/practice/records";
import type { PracticeActionResult } from "@/features/exercises/dictation/practice/types";
import { getUser } from "@/lib/auth/get-user";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const identifier = z.uuid();
const nonNegativeInt = z.number().int().nonnegative().max(2_147_483_647);
const response = z.string().max(5000);
const session = z.object({ sessionId: identifier });
const item = session.extend({ itemId: identifier });
const position = item.extend({ expectedRevision: nonNegativeInt });
const draft = position.extend({ draft: response });
const start = z.object({
  exerciseId: identifier,
  startWithoutPreview: z.boolean().optional(),
  reviewAttemptId: identifier.optional(),
});
const check = item.extend({ requestId: identifier, response, unheard: z.boolean().default(false) });
const replay = item.extend({ checkCount: nonNegativeInt });
const finish = session.extend({ confirmUnresolved: z.boolean().default(false) });

const transcriptKey = z.object({ transcript: z.string().min(1) });
const scoringConfig = z.object({
  mode: z.literal("word_accuracy"),
  ignoreCase: z.boolean(),
  ignorePunctuation: z.boolean(),
});

async function run<Input, Output extends object>(
  operation: string,
  schema: z.ZodType<Input>,
  value: unknown,
  perform: (userId: string, input: Input) => Promise<Output>,
): Promise<PracticeActionResult<Output>> {
  const input = schema.safeParse(value);
  if (!input.success) return { ok: false, error: "The practice request was invalid." };

  try {
    const user = await getUser();
    if (!user) return { ok: false, error: "Sign in to continue this practice session." };
    return { ok: true, ...await perform(user.id, input.data) };
  } catch (error) {
    if (error instanceof PracticeRequestError) {
      return { ok: false, error: error.message, ...(error.code && { code: error.code }) };
    }
    console.error(`Dictation practice ${operation} failed.`);
    return { ok: false, error: "Could not complete your request. Please try again." };
  }
}

export async function startPractice(input: unknown) {
  return run("start", start, input, async (userId, args) => ({ workspace: await startPracticeWorkspace(userId, args) }));
}

export async function savePracticeDraft(input: unknown) {
  return run("save draft", draft, input, async (userId, args) => {
    const state = await mutatePractice(userId, args.sessionId, "save", {
      revision: args.expectedRevision, itemId: args.itemId, draft: args.draft,
    });
    return { revision: state.session.revision };
  });
}

export async function savePracticePosition(input: unknown) {
  return run("save position", position, input, async (userId, args) => {
    const state = await mutatePractice(userId, args.sessionId, "save", {
      revision: args.expectedRevision, activeItemId: args.itemId,
    });
    return { revision: state.session.revision };
  });
}

export async function closePracticeTranscript(input: unknown) {
  return run("close transcript", position, input, async (userId, args) => {
    const state = await mutatePractice(userId, args.sessionId, "save", {
      revision: args.expectedRevision, activeItemId: args.itemId, tab: "dictation",
    });
    return { revision: state.session.revision };
  });
}

export async function loadPracticeTranscript(input: unknown) {
  return run("open transcript", session, input, async (userId, args) => {
    const state = await mutatePractice(userId, args.sessionId, "transcript");
    if (!state.lines) throw new Error("Practice transcript response was missing.");
    return { lines: state.lines.map(toStudyLine), revision: state.session.revision };
  });
}

export async function checkPracticeSentence(input: unknown) {
  return run("check", check, input, async (userId, args) => {
    if (!args.unheard && !args.response.trim()) {
      throw new PracticeRequestError("Enter what you heard or choose ‘I couldn't catch any words’.");
    }
    const prior = await mutatePractice(userId, args.sessionId, "load");
    if (!prior.items.some((row) => row.exercise_item_id === args.itemId)) {
      throw new PracticeRequestError("This sentence is unavailable for practice.");
    }

    const { data, error } = await getSupabaseAdminClient().from("answer_keys")
      .select("answer, scoring_config").eq("exercise_item_id", args.itemId).maybeSingle();
    const expected = transcriptKey.safeParse(data?.answer);
    const config = scoringConfig.safeParse(data?.scoring_config);
    if (error || !expected.success || !config.success) {
      throw new PracticeRequestError("This sentence is unavailable for practice.");
    }

    const text = args.unheard ? "" : args.response;
    const feedback = gradePracticeSentence({ expected: expected.data.transcript, response: text, unheard: args.unheard, config: config.data });
    if (!feedback) throw new PracticeRequestError("This response could not be checked. Try a shorter response.");

    const state = await mutatePractice(userId, args.sessionId, "check", {
      itemId: args.itemId,
      requestId: args.requestId,
      response: { text, unheard: args.unheard },
      feedback,
      contentRevision: prior.session.content_revision,
    });
    const checked = state.items.find((row) => row.exercise_item_id === args.itemId);
    if (!checked || !state.feedback) throw new Error("Practice check receipt was missing.");
    return { feedback: state.feedback, item: toPracticeItem(checked), revision: state.session.revision };
  });
}

export async function revealPracticeSentence(input: unknown) {
  return run("reveal", item, input, async (userId, args) => {
    const state = await mutatePractice(userId, args.sessionId, "reveal", { itemId: args.itemId });
    if (!state.line) throw new Error("Practice reveal response was missing.");
    return { line: toStudyLine(state.line), revision: state.session.revision };
  });
}

export async function recordPracticeReplay(input: unknown) {
  return run("record replay", replay, input, async (userId, args) => {
    const state = await mutatePractice(userId, args.sessionId, "replay", { itemId: args.itemId, checkCount: args.checkCount });
    return { revision: state.session.revision };
  });
}

export async function finishPractice(input: unknown) {
  return run("finish", finish, input, async (userId, args) => {
    const state = await mutatePractice(userId, args.sessionId, "finish", { confirmUnresolved: args.confirmUnresolved });
    if (!state.result) throw new Error("Completed practice result was missing.");
    const review = state.reviewSummary ? { session: state.session, summary: state.reviewSummary } : undefined;
    return { result: toPracticeResult(state.result, review) };
  });
}
