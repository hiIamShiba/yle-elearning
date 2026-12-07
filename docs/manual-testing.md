# Testing the platform yourself

Run `pnpm dev`, open <http://localhost:3000>, and sign in with your provisioned student or teacher account. Public account registration is closed; use an existing account created by your administrator. Never paste credentials into the repository.

## Student learning

1. Open **My learning** from the sidebar (or the mobile navigation).
2. Open a course, choose **Listening**, and select **Start practice** on a dictation exercise.
3. For a study-enabled dictation, open **Full transcript**, choose **Play all** or select a line, then choose **Start dictation**. Check one sentence, replay it with **Alt + R**, and revise it before selecting **Show sentence**. For a first listen without text, choose **Start without preview** from the exercise list. Other dictations collect all answers before submission.
4. Open **Attempt history**, then **View result**. Your answers and saved score should remain after a browser refresh.
5. Choose **Practice again** to make another attempt. The exercise list should keep your best score while history retains both attempts.
6. Return to **Overview**. Completed exercise count, average accuracy, recent activity, and course completion should reflect saved attempts.
7. Sign out, sign in again, and confirm your progress remains. A different student account should show its own progress only.

If no course or exercise appears, a teacher needs to publish course content first. Empty states intentionally avoid displaying sample scores as real progress.

For the B1 study pilot, try the first line with “shell” in place of “shells”. The cue points to the ending. Replay at 0.75× and correct the answer. Finish the session and open the saved result. Check the first-check count, the later correction and whether the transcript was opened. **Practise these again** begins a review of the difficult lines while preserving that result.

## Teacher workspace

Open **Class groups** from the teaching workspace and create a group. Add each provisioned learner by their sign-in email, then assign a published Dictation with confirmed permission. Open the assignment to see every group member, including those awaiting submission. Submitted rows show the latest percentage and time.

Students open their assignment from the dashboard. A submitted assignment shows its saved score and result link. **Retry assignment**, **Practice again**, and **Try again** create intentional new attempts. Reloading the same submission and resending identical answers reuses its saved result. Assigned transcripts and item content are protected from editing. A teacher can unpublish a retired exercise while existing results remain available.

Run the disposable five-account rehearsal with `E2E_CLASSROOM=1 pnpm test:e2e tests/e2e/classroom.spec.ts --workers=1`. Set `CLASSROOM_REHEARSAL_STUDENTS=10` for the ten-student rehearsal. These tests use the original owned seed Dictation and clean up their own group, assignment, attempts and accounts. Real learner addresses will be decided after the rehearsal.

1. Sign in as a teacher or admin and open **Teaching workspace**.
2. Open **Manage courses & skills**. Create or edit a course, assign Listening, and enable **Visible to students**.
3. Return to the workspace and choose **Create exercise**. Enter the title, slug, skill, instructions, and content permission, then save the draft.
4. Add a dictation item with its correct transcript. Open **Upload & attach audio**, upload a recording, and copy its returned media asset ID.
5. Attach the recording to the item, setting start/end times in milliseconds. Repeat for each item.
6. Return to the exercise editor, preview the audio, and choose **Validate & publish**. Fix any validation messages shown.
7. Switch to a student account and open the course to practice. To edit a published exercise, unpublish it first. Teachers manage their own exercises; admins can manage all exercises.

Only publish content you have permission to use. Exercises in the existing data model belong to skills, so courses assigned the same skill share that skill's exercises.

## Importing existing recordings

The browser import page and operator commands accept the canonical JSON format in `docs/content-spec.md`. A recording must already be registered and finalized through the audio workflow; import does not upload arbitrary local audio. Create the referenced course and assign its skill first.

```text
pnpm content:validate path/to/file.json
pnpm content:import path/to/file.json --actor <teacher-or-admin-profile-uuid>
```

Validation checks the schema and referenced course, skill assignment, ready recording, and duration without writing. Add `--actor <profile-uuid>` to validation to check recording ownership too. Import verifies that the actor has a teacher or admin role and requires teachers to own the recording. It creates an unpublished draft, preserves provenance and scoring, and refuses duplicate exercise keys. Review and publish from the browser. A partially failed import stays unpublished for repair in the exercise library; rerunning never overwrites it.

These commands load ignored `.env.local` credentials through the shared environment helpers. They require Node 22.15 or newer for the built-in module hook (use a current Node 22 release with native TypeScript support).

## Automated checks

The full local gate is `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm test:e2e`. Live-service suites require their documented flags: `E2E_AUTH=1` enables authentication and student learning tests, and `E2E_DICTATION=1` enables dictation audio tests. The Playwright configuration loads `.env.local` without printing credentials.

Playwright starts a dev server unless `PLAYWRIGHT_BASE_URL` is set. Do not run a production build while a dev-server browser test is active; both write `.next` output. Fixture accounts use the guarded `e2e-` prefix and tests clean up their own data.

### Windows builds in a restricted agent session

If `pnpm build` reports `globals.css` followed by `node process exited before we could connect to it with exit code: 0`, the error is at the PostCSS worker startup boundary. Turbopack starts a separate Node process that connects back over `127.0.0.1`. It also creates dependency directory junctions under `.next`; a restricted session can fail there with `Access is denied. (os error 5)`.

Run the build from a normal terminal outside the agent sandbox, using the project's Node 22 runtime and pinned pnpm version. In an agent session, request an execution-permission escalation for the build rather than changing application code. If an interrupted or denied build leaves inconsistent generated output, stop active dev/build processes, remove only the generated `.next` directory, and run `pnpm build` again in that unrestricted context.

The worker restriction was isolated and verified on 14 November 2026: the same generated PostCSS worker exited before connecting inside the sandbox and connected successfully outside it. A fresh production build then passed. See [the diagnosis record](../notes/build-worker-diagnosis.md) for the reproduction and validation results.
