# Parallel implementation plan

Give each implementation agent the [product specification](specification.md), its group below, and the exact base commit for its wave. Each numbered list is sequential within one branch. Branch names below are proposed. The planning checkout was on `feat/b1-exercises`.

## Dispatch and merge order

| Wave | Branches that can run together | Start condition | Merge gate |
|---|---|---|---|
| 1 | A. Data foundation · B. Workspace navigation | Same reviewed B1 baseline containing these docs | A publishes schema, types, and fixture IDs. B verifies role homes against existing profile roles. |
| 2 | C. Course authorization · D. First completion · E. Admin rosters · F. Exercise reports | A and B merged into one integration commit | Each branch passes its focused tests. Integrate all four before exercising cross-feature behavior. |
| 3 | G. Classroom assignments and results · H. Staff preview | Wave 2 merged and verified | G proves assignment identity end to end. H proves preview has no learning side effects. |
| 4 | I. Migration rehearsal and release verification | G and H merged | Full permission matrix, legacy migration rehearsal, and repository gates pass on the combined branch. |

Use one worktree per branch. Record the integration base SHA in each handoff. Agents may develop concurrently within a wave. Merge one reviewed branch at a time and verify the combined state before cutting the next wave. Keep Wave 1 additive and release dependent policy and application changes together after Wave 4. Intermediate branches are integration checkpoints.

## A. Data foundation — `codex/role-data-foundation`

**Owns** additive migrations, generated database types, shared database fixtures, and the schema contract. **Starts** at the B1 baseline.

1. Inventory actual course, skill, exercise, group, enrollment, author, and attempt relationships. Produce a dry-run mapping summary with counts of uniquely attributable, ambiguous, and unmapped rows. Include seeded PET and older dictations. Preserve existing IDs and history.
2. Add explicit course placement for exercises and groups, teacher–course membership, and course context for attempts where needed. Reuse the existing enrollment unique key. Agree the server-owned attempt/version evidence required by D, including partial sections, timed attempts, and persisted review.
3. Add the storage needed for completion/review and exercise reports, including recipient and lifecycle state. Supply the initial RLS policies, explicit grants, foreign keys, and uniqueness constraints in the migrations that create the tables. Record which routines may write trusted completion state. Define the interfaces C–H consume, including actor source, course lookup, review eligibility, and report visibility.
4. Ship a working server-side course-membership lookup against the new tables, with positive and negative tests. C and D can both call that implementation on their Wave 2 base. Generate database types and seed isolated test identities for two courses sharing a skill. Include co-teachers, group membership, a student with no enrollment, completed and partial work, and missing or operator authorship. Update seed/import placement for the PET catalog in coordination with C’s interactive creation changes.
5. Deliver migration and fixture tests, a repeatable backfill dry run, and a handoff listing exact table/column names, routine signatures, and any unresolved mappings. Leave final enforcement of mandatory legacy placement to I.

**Acceptance:** the additive migrations apply to a fresh database and a populated fixture. Re-running the backfill preserves IDs, attempts, creators, and membership counts. Ambiguous rows are listed for reconciliation.

## B. Workspace navigation — `codex/role-navigation`

**Owns** sign-in return handling, role landing decisions, app shell/navigation, and top-level workspace home pages. **Starts** alongside A. This branch needs only the existing profile role.

1. Map signed-in entry points, including sign-in, the brand link, direct dashboard visits, and valid deep links. Resolve a home from the server-verified role and keep existing authorization redirects intact.
2. Retain the student dashboard. Route teachers to their management workspace and provide an admin home. Give staff teaching navigation and the admin course-management entry point. Coordinate final child-route names with E, F, and G.
3. Reuse the current teacher workspace, remove learner completion prompts from staff homes, and test desktop/mobile navigation and direct role-inappropriate URLs. Keep links to unfinished destinations out of released navigation.

**Acceptance:** three sign-ins reach three appropriate homes. A staff home issues no learner-progress query. Students cannot enter staff workspaces through a saved URL.

## C. Course authorization — `codex/role-course-access`

**Owns** course access predicates and policies, learner catalog, content authoring authorization, media authorization, and membership enforcement on privileged operations. **Consumes** A’s course placement and memberships.

1. Replace publication-only access for enrolled learning content with role- and course-aware checks. Cover courses, exercises, items, parts, media links/assets, and segments. Review existing anonymous grants separately from signed-in learner access. Remove student self-enrollment writes.
2. Scope catalog and skill listings, direct exercise access, sibling lesson links, media signing, staff catalog queries, and course mutations. Ensure staff creation, editing, JSON import, and publishing validate the destination course and retain original attribution. Protect shared media and scoped lookups across courses with the same skill.
3. Supply reusable authorization checks for grading and classroom operations. Coordinate with D through the contract below. Ensure a privileged server client cannot bypass a required session check. Cover replays and access revoked between opening an exercise and submitting it.
4. Add RLS integration tests for anonymous, student, teacher, co-teacher, and admin sessions. Test both allowed and denied reads/writes, including direct URLs and playback requests.

**Acceptance:** a student sees enrolled published content only. Teachers can manage a colleague’s exercise in a shared assigned course. Neither group membership alone nor a matching skill grants access to an unrelated course.

## D. First completion and answer release — `codex/role-answer-review`

**Owns** exercise submission/lifecycle code, student runner changes, progress calculation, history, review storage policies, and receipt replay. **Consumes** A’s completion contract and working course-membership lookup. D owns edits inside grading entry points and calls that lookup there. C owns the other access paths. Verify both together after merge.

1. Implement the per-mode completion rules in R6. Source required items, deadlines, version, user, and finalization state on the server. Restrict each submission entry point to supported exercise modes. Make finalization atomic and idempotent.
2. Persist partial grammar work and distinguish a saved section from a finalized attempt. Require meaningful responses for ordinary graded work. Preserve timed manual finish and expiry behavior. Separate scored vocabulary prompts from study deck data and move scored answer checks to the server.
3. Enforce release at each surface, including stored answer rows and old receipts. Display which sections remain. Load version-specific saved review after qualifying completion. Apply the same evidence rule to historical results and dashboard counts.
4. Add per-mode tests for blank, partial, duplicated, failed, and successful submissions, timed expiry, reload/retry, and concurrent finalization. Include student-visible network payloads and database reads before completion. Test that another student’s completion and a previous version reveal nothing new.

**Acceptance:** the first legitimate completion unlocks the student’s saved review even at zero score. Every earlier path withholds the key. Study materials remain usable.

## E. Admin account and roster operations — `codex/role-admin-rosters`

**Owns** admin roster pages, provisioning actions, onboarding copy, and enrollment/teacher-assignment workflows. **Consumes** A’s membership tables and B’s admin route.

1. Build an admin-only course roster. Support assigning/removing existing teachers and enrolling/removing existing students. Validate target profile roles and make repeat operations safe.
2. Add student provisioning with enrollment in one or more selected courses. Validate inputs before account creation, keep privileged credentials server-only, and return a clear recovery state if enrollment fails after account creation.
3. Connect secure account onboarding and update the closed-signup guidance to direct users to the responsible admin. Test duplicate email, existing staff email, concurrent requests, partial failure/retry, and multiple courses.

**Acceptance:** one admin can provision and enroll a student end to end. Retrying after a partial failure yields one account with the intended enrollments. Teachers and students cannot invoke these operations.

## F. Exercise reports — `codex/role-exercise-reports`

**Owns** report action, report control on the staff exercise page, inbox/detail pages, and report-status mutations. **Consumes** A’s reporting storage and preserved creator attribution.

1. Resolve and display the intended recipient. Allow explicit selection of a responsible teacher for missing or operator attribution. Require a reason and bind sender identity on the server.
2. Deliver the report to an in-app inbox at save time. Link to authorized exercise context. Support acknowledgment/resolution and admin status visibility.
3. Test direct action authorization, unrelated teachers, creator changes or revoked course access, duplicate form submission, and no publication-state change. Provide the inbox destination to the integration owner for final navigation.

**Acceptance:** an admin reports a PET exercise and the intended teacher can immediately read and resolve it. Other teachers cannot read the report by ID.

## G. Assignments and results — `codex/role-classroom-results`

**Owns** classroom queries/actions, group and assignment pages, assignment support flags, assignment runner dispatch, and teacher/admin result views. **Consumes** C’s access rules, D’s finalized attempts, and E’s course rosters.

1. Scope groups to courses and teacher ownership. Extend the assignment picker and database checks to eligible PET activities. Select the runner by exercise type on the assignment route.
2. Carry the authorized assignment context through every applicable runner, save, resume, retry, expiry, and final submission. Verify that independent and assigned attempts cannot accidentally resume or count as each other, including two assignments for the same exercise.
3. Extend the latest-score roster to a course-scoped student results list and submitted-answer detail. Label independent practice, assigned work, and study completion distinctly. Enforce both student relationship and course scope on staff reads, including result URLs and database routines.
4. Exercise one end-to-end assignment per runner family and both authorized staff roles. Test revoked teacher membership, a student in two groups, and access to unrelated students’ results.

**Acceptance:** a teacher can assign a B1 reading test and inspect the student’s submitted answers. The admin sees the same result across courses. A teacher from another course cannot open it.

## H. Staff preview — `codex/role-staff-preview`

**Owns** staff preview routes/components and the preview entry in the staff exercise editor. **Consumes** C’s staff authorization and D’s separation of grading data and learner state.

1. Build a course-authorized preview loader and expose preview from the editor for published and draft content. Reuse presentation code with an explicit read-only mode.
2. Give staff a separate key inspection control. Keep student attempt startup, autosave, expiry, submission, and study-completion effects out of the preview render path.
3. Test draft and published exercises, audio, and timed preview. Compare attempts, study completions, and progress before and after preview. Verify that students cannot call the preview loader directly.

**Acceptance:** staff can inspect each PET format without starting a learner attempt. Coordinate with G by keeping preview code outside its assignment routes and runner adapters.

## I. Rehearsal, integration, and release — `codex/role-workspaces-integration`

**Owns** combined navigation wiring, schema/type reconciliation, rollout notes, cross-role Playwright coverage, and the final cutover migration.

1. Reconcile shared entry points, activate finished navigation destinations, regenerate database types from the combined schema, and run a clean migration replay. Each branch owns its new migration files. Reserve distinct ordered migration timestamps at dispatch. Give any change to the same policy, routine, or shared file one named owner before coding.
2. Rehearse the migration on a representative database copy. Compare pre/post counts for students, course placements, rosters, author attribution, and historical attempts. Resolve ambiguous rows with the course owner before enforcing required course links and membership policies in the release. Record how to recover from a failed backfill or roll forward without exposing content.
3. Run the spec’s multi-account fixture end to end, including revoked access, answer release, staff preview, B1 assignments, account recovery, and report delivery. Verify the old PET learning path and existing dictation history still work for enrolled students.
4. On Node 22 with the pinned pnpm version, run the full gate below. Record test counts, skipped cases, migration results, and any environment blockers before recommending release.

```text
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm build
pnpm test:e2e
```

## Handoff format for every branch

Read the repository’s mandatory docs and [agent workflow](../agent-workflow.md) first. In the PR, include the base SHA, group and requirement IDs covered, migrations and generated types affected, routes or interfaces supplied to other groups, commands and test results, and any remaining dependency. Run database integration tests for changes to authorization or persisted behavior. Follow the repository’s full verification gate for implementation changes and run Playwright for user-facing flows.
