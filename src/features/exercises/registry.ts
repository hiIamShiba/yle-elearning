export const EXERCISE_TYPES = [
  "dictation",
  "vocab_deck",
  "grammar_lesson",
  "grammar_bank",
  "reading_test",
  "listening_test",
] as const;

export type ExerciseType = (typeof EXERCISE_TYPES)[number];

export type StructuredExerciseType = Exclude<ExerciseType, "dictation">;

export type ExerciseTypeMeta = {
  label: string;
  allowedSkillCodes: readonly string[];
  supportsClassroomAssignment: boolean;
  hasStudyMode: boolean;
  hasScoredMode: boolean;
  retryBehavior: "dictation_query" | "direct";
};

export const EXERCISE_REGISTRY: Record<ExerciseType, ExerciseTypeMeta> = {
  dictation: {
    label: "Dictation",
    allowedSkillCodes: ["LISTENING"],
    supportsClassroomAssignment: true,
    hasStudyMode: false,
    hasScoredMode: true,
    retryBehavior: "dictation_query",
  },
  vocab_deck: {
    label: "Vocabulary",
    allowedSkillCodes: ["VOCABULARY"],
    supportsClassroomAssignment: false,
    hasStudyMode: true,
    hasScoredMode: true,
    retryBehavior: "direct",
  },
  grammar_lesson: {
    label: "Grammar Learn",
    allowedSkillCodes: ["GRAMMAR"],
    supportsClassroomAssignment: false,
    hasStudyMode: true,
    hasScoredMode: true,
    retryBehavior: "direct",
  },
  grammar_bank: {
    label: "Grammar Exercise",
    allowedSkillCodes: ["GRAMMAR"],
    supportsClassroomAssignment: false,
    hasStudyMode: false,
    hasScoredMode: true,
    retryBehavior: "direct",
  },
  reading_test: {
    label: "Reading Test",
    allowedSkillCodes: ["READING"],
    supportsClassroomAssignment: false,
    hasStudyMode: false,
    hasScoredMode: true,
    retryBehavior: "direct",
  },
  listening_test: {
    label: "Listening Test",
    allowedSkillCodes: ["LISTENING"],
    supportsClassroomAssignment: false,
    hasStudyMode: false,
    hasScoredMode: true,
    retryBehavior: "direct",
  },
};

export const CLASSROOM_SUPPORTED_EXERCISE_TYPES = EXERCISE_TYPES.filter(
  (type) => EXERCISE_REGISTRY[type].supportsClassroomAssignment,
) as readonly ExerciseType[];

export function isKnownExerciseType(value: string): value is ExerciseType {
  return (EXERCISE_TYPES as readonly string[]).includes(value);
}

export function exerciseTypeLabel(exerciseType: string): string {
  return isKnownExerciseType(exerciseType) ? EXERCISE_REGISTRY[exerciseType].label : "Exercise";
}
