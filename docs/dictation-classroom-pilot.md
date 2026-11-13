# Proposed Phase 06 plan for the first Dictation class

The first release is ready when one teacher can give the same listening lesson to four students, each student can submit independently, and the teacher can tell who finished and who still needs help. Four is the rehearsal size. Group membership should support additional students.

## Starting point

The README and completion reports mark Phases 00–05 complete. Phase 06 covers deployment and quality. Phase 07 adds a second exercise type. The Phase 00 status at the top of the older implementation plan is stale.

In a local browser inspection on 12 November 2026, the configured teacher signed in and saw one course and two exercises in the teaching workspace. One exercise was published. The course, B1 Preliminary, was a draft, and the learner-facing Courses page showed an empty catalog. This inspection used the teacher account and did not submit an attempt. The Phase 05 completion report records earlier student browser tests for grading, persistence and isolation.

The current teacher workspace manages content. The learning dashboard and history read the signed-in user's attempts. Course enrollment does not establish a teacher-owned roster. Exercises belong to skills, so a published Listening exercise can appear in multiple courses that share Listening.

## Delivery order

| Milestone | Work | Acceptance |
| --- | --- | --- |
| 1. Rehearse one lesson with existing features | An operator provisions one teacher and four distinct student accounts and verifies how to restore access. The teacher prepares one short original or licensed Dictation, checks each audio segment and transcript, publishes the exercise, and makes its course visible with Listening assigned. | A student signs in on a phone, reaches the exercise from My learning, hears the intended segments, submits answers, and finds the same score and feedback after signing in again. |
| 2. Give the class a shared task | Create a teacher-owned group, add the four provisioned learners, and assign the published exercise. Put the assignment on each member's dashboard with a direct start action. Reuse the existing exercise player, grading and personal history. | All four members see the same assignment. An unrelated student can still practise published catalog content but cannot open the class assignment or appear in its results. |
| 3. Let the teacher follow up | Show one row per assigned learner with name, submission status, latest submitted score and time. Include learners with no attempt. Start with “Awaiting submission” and “Submitted”. Bind attempts to the assignment on the server after checking membership. Save a graded submission atomically and make resending the same submission safe. | With three submissions the teacher sees three scores and one outstanding learner. After the fourth arrives the teacher sees four scores. Retrying deliberately retains both attempts and updates the latest score. Refreshing or retrying a failed request cannot count one submission twice. |
| 4. Deploy and rehearse together | Carry forward Phase 06 deployment, isolated preview configuration, migration checks, private R2 playback from the deployed origin, auth redirects, failure logging, recovery and rollback. Run a five-account classroom rehearsal, then the existing ten-active-user baseline with repeated playback and submissions. | On the deployed URL all four students can listen and submit concurrently. Results survive refresh and sign-out. A teacher can identify a failed or missing submission. Record the observed errors and timings, verify rollback, and resolve any lost submissions or unplayable clips before inviting the group. |

## Verification before launch

- Keep each assignment tied to the lesson used for grading. If a transcript needs correcting after submissions, publish a new exercise for future assignments. Confirm the original four results still open with their saved feedback.
- Name the operator who will handle sign-in, playback or submission failures during class. The rehearsal passes with zero lost or duplicated submissions, zero cross-account disclosures, and successful playback for every participant.
- Introduce group, membership, assignment and attempt linkage through migrations. Preserve existing independent attempts and historical results. Scope teacher access to their group's assignment results and learner access to their own work. Test database policies as anonymous and authenticated users, including a second teacher and an unrelated learner.
- Test the real classroom path in five isolated browser sessions. Include a phone-sized student viewport, expired audio URL renewal, a repeated submit request, and a deliberate retry. Confirm transcripts become available only after grading. Compare the four teacher rows to the four individual results.
- Run the repository gate on Node 22 with its pinned pnpm version. Run lint, typecheck, unit tests, database integration tests, build, and the live-service Playwright suites with auth, media and Dictation enabled. Record the classroom and load-test results in the Phase 06 completion report.

After the first class, review where the teacher or students needed help. Use that evidence to prioritize follow-up improvements, then resume Phase 07's exercise registry and second exercise type.
