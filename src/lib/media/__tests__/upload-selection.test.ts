import { describe, expect, it } from "vitest";

import type { UploadCatalog } from "@/lib/media/register";
import {
  exercisesInSkill,
  firstUploadableSelection,
  skillsInCourse,
} from "@/lib/media/upload-selection";

/**
 * The default selection rule for the teacher upload form.
 *
 * This function exists because of a review finding, and the finding is worth restating because it is
 * what the first test pins. The form used to initialise its three dropdowns from `courses[0]` and
 * `skills[0]` *independently*. `readUploadCatalog` orders skills by `code`, so the default skill is
 * `GRAMMAR`, and nothing guarantees `GRAMMAR` has an exercise while something else does. The result was
 * a populated course dropdown, a populated skill dropdown and an exercise dropdown with zero options
 * and no explanation -- and the teacher's only feedback was a wasted round trip returning "Choose an
 * exercise for this recording."
 *
 * A browser run could show that the current fixture behaves. It cannot pin the rule, because the rule
 * is about a catalog shape the fixture does not have. Hence this file.
 */

/**
 * A catalog builder, so each test states only what it is about.
 *
 * `exercises` are keyed by skill code rather than nested under a skill, because that is the shape the
 * real catalog has -- `UploadCatalog` carries them as one flat list and the skill code is what links
 * them. Building the flat shape directly keeps these tests honest about that.
 *
 * `exerciseType` defaults to `dictation` rather than being required everywhere: the seeded project's
 * only exercise type is Dictation, and a test that is not about the type should not have to restate
 * it. The two tests that are about it pass their own.
 */
function catalogOf(input: {
  courses?: { slug: string; name?: string }[];
  skills?: { code: string; courseSlugs: string[]; name?: string }[];
  exercises?: { skillCode: string; slug: string; id?: string; title?: string; exerciseType?: string }[];
  items?: UploadCatalog["items"];
}): UploadCatalog {
  return {
    courses: (input.courses ?? []).map((course) => ({
      slug: course.slug,
      name: course.name ?? course.slug,
    })),
    skills: (input.skills ?? []).map((skill) => ({
      code: skill.code,
      name: skill.name ?? skill.code,
      courseSlugs: skill.courseSlugs,
    })),
    exercises: (input.exercises ?? []).map((exercise) => ({
      id: exercise.id ?? `id-${exercise.skillCode}-${exercise.slug}`,
      slug: exercise.slug,
      title: exercise.title ?? exercise.slug,
      exerciseType: exercise.exerciseType ?? "dictation",
      skillCode: exercise.skillCode,
      isPublished: true,
    })),
    items: input.items ?? [],
  };
}

/**
 * The seeded project's real starting point, before any content exists.
 *
 * One course and six skills, no exercises -- which is the state `pnpm seed` produces, and the reason
 * this rule was needed at all rather than being speculative.
 */
const SEEDED_CATALOG = catalogOf({
  courses: [{ slug: "b1-preliminary" }],
  skills: [
    { code: "GRAMMAR", courseSlugs: ["b1-preliminary"] },
    { code: "LISTENING", courseSlugs: ["b1-preliminary"] },
    { code: "READING", courseSlugs: ["b1-preliminary"] },
  ],
});

describe("firstUploadableSelection", () => {
  it("picks the first triple that actually has an exercise, not the first skill by code", () => {
    // The regression, stated as data. `GRAMMAR` sorts first and has nothing; `LISTENING` has one
    // exercise. A selection of `GRAMMAR` here is the bug the review found.
    const catalog = catalogOf({
      courses: [{ slug: "b1-preliminary" }],
      skills: [
        { code: "GRAMMAR", courseSlugs: ["b1-preliminary"] },
        { code: "LISTENING", courseSlugs: ["b1-preliminary"] },
      ],
      exercises: [{ skillCode: "LISTENING", slug: "listening-dictation-001" }],
    });

    expect(firstUploadableSelection(catalog)).toEqual({
      courseSlug: "b1-preliminary",
      skillCode: "LISTENING",
      exerciseSlug: "listening-dictation-001",
      exerciseType: "dictation",
    });
  });

  it("skips several empty skills and several empty courses", () => {
    // More than one gap in a row, in both dimensions, so a fix that handles a single empty skill in a
    // single course still passes this one.
    const catalog = catalogOf({
      courses: [{ slug: "a-empty" }, { slug: "b-also-empty" }, { slug: "c-has-content" }],
      skills: [
        { code: "A1", courseSlugs: ["a-empty"] },
        { code: "B1", courseSlugs: ["b-also-empty"] },
        { code: "B2", courseSlugs: ["b-also-empty"] },
        { code: "C1", courseSlugs: ["c-has-content"] },
        { code: "C2", courseSlugs: ["c-has-content"] },
      ],
      exercises: [{ skillCode: "C2", slug: "the-one" }],
    });

    expect(firstUploadableSelection(catalog)).toEqual({
      courseSlug: "c-has-content",
      skillCode: "C2",
      exerciseSlug: "the-one",
      exerciseType: "dictation",
    });
  });

  it("takes the first exercise of the chosen skill", () => {
    // Ordered by the catalog, which is ordered by slug server-side. Picking any exercise of the right
    // skill would satisfy the no-empty-dropdown goal, but "first" is what makes the default the first
    // thing in the database rather than something chosen for the teacher.
    const catalog = catalogOf({
      courses: [{ slug: "b1-preliminary" }],
      skills: [{ code: "LISTENING", courseSlugs: ["b1-preliminary"] }],
      exercises: [
        { skillCode: "LISTENING", slug: "aaa-first" },
        { skillCode: "LISTENING", slug: "bbb-second" },
      ],
    });

    expect(firstUploadableSelection(catalog).exerciseSlug).toBe("aaa-first");
  });

  it("carries the type of the exercise it selects, because a slug is no longer unique in a skill", () => {
    // `exercises` is unique on (skill_id, slug, exercise_type) since Phase 03 Task 1's migration,
    // so one slug can name two exercises inside one skill. The selection has to carry both halves:
    // `requestUploadUrl` resolves the row from them together, and a selection whose type was
    // independent of its slug would file audio against whichever exercise sorted first.
    const catalog = catalogOf({
      courses: [{ slug: "b1-preliminary" }],
      skills: [{ code: "LISTENING", courseSlugs: ["b1-preliminary"] }],
      exercises: [
        { skillCode: "LISTENING", slug: "shared-slug", exerciseType: "cloze" },
        { skillCode: "LISTENING", slug: "shared-slug", exerciseType: "dictation" },
      ],
    });

    expect(firstUploadableSelection(catalog)).toEqual({
      courseSlug: "b1-preliminary",
      skillCode: "LISTENING",
      exerciseSlug: "shared-slug",
      exerciseType: "cloze",
    });
  });

  it("considers only the requested course", () => {
    // How the cascade resets after a teacher picks a course. The first course by slug has a perfectly
    // good exercise, so an implementation that ignored the argument would answer with it and fail.
    const catalog = catalogOf({
      courses: [{ slug: "a-first" }, { slug: "b-requested" }],
      skills: [
        { code: "ONLY-A", courseSlugs: ["a-first"] },
        { code: "ONLY-B", courseSlugs: ["b-requested"] },
      ],
      exercises: [
        { skillCode: "ONLY-A", slug: "in-a" },
        { skillCode: "ONLY-B", slug: "in-b" },
      ],
    });

    expect(firstUploadableSelection(catalog, "b-requested")).toEqual({
      courseSlug: "b-requested",
      skillCode: "ONLY-B",
      exerciseSlug: "in-b",
      exerciseType: "dictation",
    });
  });

  it("uses a skill taught in the requested course, even when another course sorts earlier", () => {
    // The many-to-many case, and the reason `CatalogSkill` carries `courseSlugs` rather than one slug.
    // `SHARED` belongs to both courses, so it is a legitimate answer for `b-requested` even though
    // `ONLY-A` belongs to a course that sorts first. Exercises are linked to a *skill*, not to a
    // course, so `shared-1` is a correct triple here and `resolveUploadTarget` would accept it.
    const catalog = catalogOf({
      courses: [{ slug: "a-first" }, { slug: "b-requested" }],
      skills: [
        { code: "SHARED", courseSlugs: ["a-first", "b-requested"] },
        { code: "ONLY-B", courseSlugs: ["b-requested"] },
      ],
      exercises: [{ skillCode: "SHARED", slug: "shared-1" }],
    });

    expect(firstUploadableSelection(catalog, "b-requested")).toEqual({
      courseSlug: "b-requested",
      skillCode: "SHARED",
      exerciseSlug: "shared-1",
      exerciseType: "dictation",
    });
  });

  it("does not fall back to another course when the requested one has no exercises", () => {
    // The request is a constraint, not a hint. `a-first` has a complete triple one position earlier in
    // the catalog, so an implementation that quietly widened the scope would answer with it -- and the
    // course dropdown would then hold a slug the teacher did not choose. The answer is the requested
    // course, its own first skill, and no exercise, which the form renders as a sentence.
    const catalog = catalogOf({
      courses: [{ slug: "a-first" }, { slug: "b-requested" }],
      skills: [
        { code: "ONLY-A", courseSlugs: ["a-first"] },
        { code: "ONLY-B", courseSlugs: ["b-requested"] },
      ],
      exercises: [{ skillCode: "ONLY-A", slug: "in-a" }],
    });

    expect(firstUploadableSelection(catalog, "b-requested")).toEqual({
      courseSlug: "b-requested",
      skillCode: "ONLY-B",
      exerciseSlug: "",
      exerciseType: "",
    });
  });

  it("returns a safe empty selection when no exercise exists anywhere", () => {
    // The seeded state. The answer is a populated course and skill with no exercise, which the form
    // renders as a sentence rather than an empty control -- so the fallback keeps the two dropdowns
    // agreeing with each other rather than leaving one of them blank as well.
    expect(firstUploadableSelection(SEEDED_CATALOG)).toEqual({
      courseSlug: "b1-preliminary",
      skillCode: "GRAMMAR",
      exerciseSlug: "",
      exerciseType: "",
    });
  });

  it("returns an empty selection rather than a dangling slug for a course that does not exist", () => {
    // A stale slug in the URL, or a course deleted between the page's read and the form's first
    // render. Throwing here would be a 500 for what is an ordinary "nothing to select" answer, and
    // returning the requested slug would put a value in the state that no dropdown offers and that
    // `requestUploadUrl` would reject.
    expect(firstUploadableSelection(SEEDED_CATALOG, "no-such-course")).toEqual({
      courseSlug: "",
      skillCode: "",
      exerciseSlug: "",
      exerciseType: "",
    });
  });

  it("returns an empty selection for a catalog with no courses or no skills at all", () => {
    // The two degenerate shapes. Both must be total: `catalog.courses[0]` on an empty array is
    // `undefined`, and `skillsInCourse` over no skills is `[]`, so the chain needs the optional
    // chaining it has rather than a non-null assertion.
    expect(firstUploadableSelection(catalogOf({}))).toEqual({
      courseSlug: "",
      skillCode: "",
      exerciseSlug: "",
      exerciseType: "",
    });

    expect(
      firstUploadableSelection(catalogOf({ courses: [{ slug: "lonely" }] })),
    ).toEqual({ courseSlug: "lonely", skillCode: "", exerciseSlug: "", exerciseType: "" });
  });

  it("is stable, so a useState initialiser does not flip between renders", () => {
    // The caller passes this straight to `useState`, so a second call that disagreed would make the
    // form change its own selection under the teacher. Asserting equality across repeated calls is
    // also the cheapest guard against someone introducing a `Date.now()`, a `Set` iteration order or
    // an in-place sort of the catalog later.
    const catalog = catalogOf({
      courses: [{ slug: "b1-preliminary" }],
      skills: [
        { code: "GRAMMAR", courseSlugs: ["b1-preliminary"] },
        { code: "LISTENING", courseSlugs: ["b1-preliminary"] },
      ],
      exercises: [{ skillCode: "LISTENING", slug: "listening-dictation-001" }],
    });

    const first = firstUploadableSelection(catalog);
    const second = firstUploadableSelection(catalog);

    expect(second).toEqual(first);

    // And the catalog itself is untouched: a function that sorted or spliced its input would be stable
    // in its answer on the first call and wrong on the second render, which the equality above cannot
    // distinguish from a genuinely stable function.
    expect(catalog.skills.map((skill) => skill.code)).toEqual(["GRAMMAR", "LISTENING"]);
    expect(catalog.courses.map((course) => course.slug)).toEqual(["b1-preliminary"]);
  });

  it("does not select an exercise that belongs to a different skill", () => {
    // The link is by `skillCode`, so an exercise under the wrong skill must never be reachable. A
    // selection naming a mismatched pair would pass the exercise's "is there one?" test and then fail
    // at `resolveUploadTarget` with "the exercise slug does not match any exercise in that skill".
    const catalog = catalogOf({
      courses: [{ slug: "b1-preliminary" }],
      skills: [
        { code: "LISTENING", courseSlugs: ["b1-preliminary"] },
        { code: "SPEAKING", courseSlugs: ["b1-preliminary"] },
      ],
      exercises: [{ skillCode: "SPEAKING", slug: "speaking-001" }],
    });

    const selection = firstUploadableSelection(catalog);

    expect(selection.skillCode).toBe("SPEAKING");
    expect(
      catalog.exercises.find((exercise) => exercise.slug === selection.exerciseSlug)?.skillCode,
    ).toBe(selection.skillCode);
  });
});

describe("the cascade filters", () => {
  it("include a skill in every course it is taught in", () => {
    // `course_skills` is many-to-many, so a single `courseSlug` field would drop a skill from half
    // the courses that teach it -- and the teacher would see a course missing a skill that exists.
    const catalog = catalogOf({
      skills: [{ code: "LISTENING", courseSlugs: ["a", "b"] }],
    });

    expect(skillsInCourse(catalog, "a").map((skill) => skill.code)).toEqual(["LISTENING"]);
    expect(skillsInCourse(catalog, "b").map((skill) => skill.code)).toEqual(["LISTENING"]);
    expect(skillsInCourse(catalog, "c")).toEqual([]);
  });

  it("list a skill's exercises and nothing else", () => {
    const catalog = catalogOf({
      exercises: [
        { skillCode: "LISTENING", slug: "l-1" },
        { skillCode: "SPEAKING", slug: "s-1" },
        { skillCode: "LISTENING", slug: "l-2" },
      ],
    });

    expect(exercisesInSkill(catalog, "LISTENING").map((exercise) => exercise.slug)).toEqual([
      "l-1",
      "l-2",
    ]);
    expect(exercisesInSkill(catalog, "SPEAKING")).toHaveLength(1);
    expect(exercisesInSkill(catalog, "WRITING")).toEqual([]);
  });
});
