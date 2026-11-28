import type { CatalogExercise, CatalogSkill, UploadCatalog } from "@/lib/media/register";

/**
 * The default selection for the teacher's three upload dropdowns.
 *
 * A module of its own, with no React and no `"use client"`, because this is a pure function over a
 * plain data shape and that is exactly what `AGENTS.md` section 7 asks to be unit tested. It used to
 * live inside `upload-form.tsx`, where nothing could test it: the unit suite runs in a `node`
 * environment, a `"use client"` module is not importable there, and a browser run is not a substitute
 * because it only proves the catalog shape that happened to be seeded today behaves -- it does not pin
 * the rule. Sitting beside `register.ts`, whose `UploadCatalog` it consumes, the rule is now stated in
 * one place and covered by `upload-selection.test.ts`.
 *
 * It stays a plain module rather than becoming part of `register.ts` because it is not a database
 * read. `register.ts` is the only module allowed to talk to PostgreSQL, and nothing here does; mixing
 * a presentation rule into it would put a UI concern behind a boundary that exists for a reason.
 */

/** What the three dropdowns are set to, and all that one action call needs from them. */
export type UploadSelection = {
  courseSlug: string;
  skillCode: string;
  exerciseSlug: string;
  exerciseType: string;
};

/**
 * The two cascade filters.
 *
 * Named rather than written inline because they are used by both `firstUploadableSelection` and the
 * component that resets the cascade, and a filter spelled out twice is a filter that can be changed in
 * one place and not the other -- which would mean a skill dropdown offering a skill that
 * `requestUploadUrl` then refuses with "that skill is not part of that course".
 */
export function skillsInCourse(catalog: UploadCatalog, courseSlug: string): CatalogSkill[] {
  return catalog.skills.filter((skill) => skill.courseSlugs.includes(courseSlug));
}

export function exercisesInSkill(
  catalog: UploadCatalog,
  skillCode: string,
  courseSlug?: string,
): CatalogExercise[] {
  return catalog.exercises.filter(
    (exercise) =>
      exercise.skillCode === skillCode &&
      (!courseSlug || !exercise.courseSlug || exercise.courseSlug === courseSlug),
  );
}

/**
 * The first course/skill/exercise triple that a submit could actually succeed from.
 *
 * "First" in the catalog's own order -- courses by slug, skills by code -- so the default a teacher
 * sees is the first thing in the database rather than something chosen for them. The walk stops at
 * the first skill that has at least one exercise, which is the entire reason this function exists:
 * taking `courses[0]` and `skills[0]` independently lands on a skill with no exercises whenever the
 * alphabetically-first skill happens to be empty, and the form then renders an exercise dropdown with
 * zero options and no explanation.
 *
 * When `courseSlug` is given the walk is confined to that course, which is how the cascade resets
 * after a teacher picks a course.
 *
 * `exerciseType` is returned alongside `exerciseSlug` rather than defaulted or re-derived by the
 * caller. The unique key on `exercises` is (skill_id, slug, exercise_type), so a slug no longer
 * identifies an exercise inside a skill: two of them can share one, and `requestUploadUrl` needs
 * both halves to resolve a row. A selection that carried only the slug would have to guess the
 * type, and a guess is how audio ends up filed against the wrong exercise.
 *
 * Deterministic and side-effect free: the catalog is not mutated, and nothing is read from the
 * environment or the clock. That matters because the caller passes the result straight to
 * `useState`'s initialiser, so a function that could answer differently on a second call would make the
 * form flip between renders.
 */
export function firstUploadableSelection(
  catalog: UploadCatalog,
  courseSlug?: string,
): UploadSelection {
  const courses =
    courseSlug === undefined
      ? catalog.courses
      : catalog.courses.filter((course) => course.slug === courseSlug);

  for (const course of courses) {
    for (const skill of skillsInCourse(catalog, course.slug)) {
      const exercises = exercisesInSkill(catalog, skill.code, course.slug);
      if (exercises.length > 0) {
        return {
          courseSlug: course.slug,
          skillCode: skill.code,
          exerciseSlug: exercises[0].slug,
          exerciseType: exercises[0].exerciseType,
        };
      }
    }
  }

  // Nothing reachable has an exercise. Fall back to the first course that was in scope and its first
  // skill, so the two dropdowns agree with each other -- a skill dropdown offering something makes the
  // exercise dropdown's emptiness explainable rather than mysterious -- and leave the exercise empty,
  // which the form renders as a sentence and a submit reports as "Choose an exercise".
  //
  // Deliberately *not* widened to `catalog.courses[0]`. A requested course that does not exist yields
  // an entirely empty selection: answering with some other course would put a slug in the state that
  // the course dropdown does not offer and that `requestUploadUrl` would reject, and would do it
  // silently. Empty is the honest answer to "what can be selected here", and it renders as an empty
  // form rather than a 500.
  const course = courses[0];
  const skill = course ? skillsInCourse(catalog, course.slug)[0] : undefined;

  return {
    courseSlug: course?.slug ?? "",
    skillCode: skill?.code ?? "",
    exerciseSlug: "",
    exerciseType: "",
  };
}
