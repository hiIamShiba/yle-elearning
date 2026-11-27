export type DictationScoringConfig = {
  mode: "word_accuracy";
  ignoreCase: boolean;
  ignorePunctuation: boolean;
};

export type DictationExercisePayload = {
  exerciseId: string;
  title: string;
  instructions: string | null;
  items: Array<{
    id: string;
    position: number;
    prompt: string | null;
    mediaAssetId: string;
    startMs: number;
    endMs: number;
    audioUrl: string;
    expiresAt: string;
  }>;
};

export type DiffEntry =
  | { type: "correct"; expected: string; response: string; expectedIndex: number; responseIndex: number }
  | { type: "missing"; expected: string; response?: undefined; expectedIndex: number }
  | { type: "extra"; expected?: undefined; response: string; responseIndex: number }
  | { type: "substituted"; expected: string; response: string; expectedIndex: number; responseIndex: number };

export type SubmitDictationResult =
  | {
      ok: true;
      attemptId: string;
      score: number;
      maxScore: number;
      items: Array<{
        exerciseItemId: string;
        score: number;
        isCorrect: boolean;
        diff: DiffEntry[];
        canonicalTranscript: string;
        expected: string[];
        response: string[];
      }>;
    }
  | { ok: false; error: string };
