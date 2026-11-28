# Role workspaces and B1 PET access

This specification defines who can learn, teach, administer courses, and see graded answers. It applies to existing dictation content and the B1 PET vocabulary, grammar, reading, and listening exercises. The [branch handoffs](implementation.md) turn the requirements into independently testable work.

## Starting point

Sign-in leads to a shared learner dashboard. The [catalog loader](../../src/features/learning/loader.ts) reads all published content, and [enrollment policies](../../supabase/migrations/20261002180000_learning.sql) permit self-enrollment. Courses share skills, and exercises currently reference a skill. Skill membership alone cannot establish which course owns a particular exercise.

The [staff content queries](../../src/features/content/queries.ts) filter teacher exercises by creator, while the [course action](../../src/features/content/actions.ts) can update courses with a privileged client. The [classroom queries](../../src/features/classroom/queries.ts) scope results to the group owner, including for admins. The [exercise registry](../../src/features/exercises/registry.ts) enables classroom assignment only for dictation.

Student loaders keep raw grading keys on the server. However, [dictation grading](../../src/features/exercises/dictation/actions.ts) can return transcripts for omitted responses, [structured submissions](../../src/features/exercises/structured/actions.ts) can return feedback for one section, and [progress](../../src/features/learning/progress.ts) treats any submitted attempt as a completed exercise. The [vocabulary workspace](../../src/features/exercises/vocab/VocabDeckWorkspace.tsx) currently checks scored answers in the browser.

## Roles and course scope

| Requirement | Student | Teacher | Admin |
|---|---|---|---|
| R1. Home and navigation | Enrolled courses, assignments, practice, progress, and own history | Assigned courses, exercise library, groups, student results, and reports received | All courses and teaching tools, teacher assignments, account provisioning, enrollments, and reports |
| R2. Course access | Open published learning material in actively enrolled courses | Open assigned courses, including drafts | Open every course, including drafts |
| R3. Exercise management | Practice and submit | Create, import, edit, preview, and publish exercises in assigned courses, including a colleague’s work, subject to existing publication and licensing rules | Same capabilities across all courses |
| R4. Results | Review own attempts | Review assigned work and independent practice for students in own groups, limited to the group’s course | Review results across courses and groups |
| R5. Administration | View own enrollments | Manage teaching groups within assigned courses | Assign existing teacher accounts to courses, create student accounts, enroll existing or new students, and send exercise reports |

**Course boundary.** Make course placement explicit for exercises and groups. Use one owning course per editable exercise for this rollout. Reuse across courses requires an explicitly placed copy so editing one course cannot silently change another. Skills remain reusable across courses. Preserve original creator attribution when another teacher edits. Course creation and platform-wide catalog changes belong to admins. Existing students and exercises must be mapped before making course membership mandatory.

**Student and teacher boundaries.** A classroom assignment requires a published, permitted exercise in the group’s course and an enrolled student in that group. Enrollment alone gives a student access to independent practice. It does not place the student in every teacher’s roster. A teacher’s results view requires both their course assignment and their group relationship with the student. Store or reliably derive course context for historical attempts. Losing membership removes access to current content and staff review operations. A student retains their own saved historical results subject to the answer-release rule below.

**Preview.** Teachers and admins can open the student presentation and inspect the grading key inside their authorized staff workspace. Previewing, changing sections, and leaving preview must create zero learner attempts, study completions, assignment submissions, or progress events.

## R6. First completion and answer release

The unit of completion is one student and one exercise as published for that attempt. A zero score qualifies. Persist the decision on the server, using the required items and responses from that exercise version. A retry can start with answers hidden and link to the student’s previous review. A revised exercise must not reveal newly authored answers through an older completion.

| Mode | Before first completion | Event that unlocks saved review |
|---|---|---|
| Dictation | Play audio and enter responses. Keep transcripts, corrections, and diffs private. | Successfully finalize a response containing non-whitespace text for each required item. |
| Grammar checkpoint, bank, or other multipart graded practice | Save section progress and show what remains. Withhold correct choices, accepted answers, model answers, rubrics that reveal answers, and answer-bearing feedback. | Persist responses for every required graded item across all required sections of the same exercise version, then finalize. Repeating a section cannot substitute for a missing one. |
| Timed reading and listening | Start, save, and resume using the server deadline. Keep grading feedback private. | The timed runner finalizes the whole test through its existing manual-finish or expiry flow. Unanswered items may score zero. Only the timed lifecycle can declare expiry. |
| Scored vocabulary games | Serve prompts and choices. Keep expected answers and grading mappings out of the scored game payload. | Complete and persist all required rounds of the game. Review covers that game’s prompts. |
| Flashcards and grammar theory | Meanings, examples, and taught material are visible for study. | Study progress is tracked separately and never unlocks a graded exercise’s review. |

Enforce the rule in loaders, mutation responses, saved attempt feedback, direct database reads, history, and replay of submission receipts. A partial save, failed write, or another student’s completion grants no review access. A completed review reads saved feedback for that attempt. The raw answer-key table remains staff/server-only. During migration, recognize legacy attempts only where stored evidence proves completion under these rules. Preserve partial work and scores without exposing protected feedback. Keep study progress distinct from graded completion in dashboards and results.

## R7. Teaching, account, and reporting workflows

1. **Assign and review.** A teacher selects an eligible exercise in a course group. The student opens it through the assignment and reaches the same runner as independent practice. Preserve assignment identity through save, resume, retries, finalization, and results. Show study-only completion separately from scored work. In the results view, distinguish independent practice from classwork and expose the submitted responses, score where applicable, date, and exercise to authorized staff.
2. **Create and enroll.** From a course roster, an admin can assign or remove an existing teacher, enroll an existing student, or provision a new student into selected courses. Derive the role server-side. Use an account invitation or secure onboarding flow. Keep public signup closed. If account creation succeeds but enrollment fails, show the remaining work and retry against the same account. Duplicate requests cannot duplicate accounts or memberships or change an existing staff account’s role.
3. **Report an exercise.** An admin opens an exercise, sees the intended recipient, enters a reason, and sends it. A successful save makes the report immediately available in the creator’s in-app inbox with an exercise reference, sender, reason, time, and open status. The recipient can acknowledge or resolve it and the admin can see its status. If creator attribution is missing or points to an import operator, the admin explicitly selects a responsible teacher. Viewing a report grants no additional exercise-edit permissions. Reporting alone preserves the publication state.

## Acceptance and release

Use fixtures with two courses sharing a skill, a teacher for each, two students, and one admin. Include a co-teaching case, one unenrolled student, a legacy partial attempt, and an exercise imported by an operator. Test the permission matrix through navigation, direct URLs, server actions, and database policies with real session roles. Include audio playback, draft access, independent practice, and revoked membership. Verify a partial first attempt reveals no answer-bearing data in the browser response or stored data available to the student. Verify a valid completed review survives reload and retry.

The rollout defaults are enrollment-controlled learning, group-scoped teacher results, a single owning course per editable exercise, and in-app report delivery. Validate ambiguous existing course placements and recipient assignments against the actual rollout data before cutover.
