# Deploying the Dictation classroom

The app uses Node 22 and pnpm 12.6.0. Vercel detects Next.js. The deployment ignore file excludes local environment files, recordings, CLI caches and test artifacts.

Production is available at [yle-elearning.vercel.app](https://yle-elearning.vercel.app). The linked Vercel project is `hiiamshibas-projects/yle-elearning`. Production credentials are configured in Vercel, and Supabase Auth and private R2 CORS include the deployed domains.

The initial verified deployment is `dpl_EsNNrNgqyuJyDRFaoYYNpsQiktED`. After a future release, restore it with `pnpm dlx vercel rollback dpl_EsNNrNgqyuJyDRFaoYYNpsQiktED --scope hiiamshibas-projects`. Verify sign-in, a recording and a saved result after rollback.

GitHub integration could not connect the private repository with the current Vercel account. Deploy this checkout with `pnpm dlx vercel deploy --prod --scope hiiamshibas-projects` until repository access is connected through Vercel.

## Operator setup

1. Authenticate with `pnpm dlx vercel login` and link the intended Vercel project.
2. Set the two public Supabase values and five server values from `.env.example` in the intended Vercel environment. Enter secrets through the dashboard or CLI prompts. Use separate preview services where available.
3. Apply migrations with `supabase db push` against the intended project. The classroom migrations are already applied to this repository's linked Supabase project.
4. Add the deployed origin to Supabase Auth's allowed redirects and the private R2 bucket's CORS rules. Allow the required GET, HEAD and PUT requests and upload content headers. Preserve localhost if local testing continues.
5. Deploy, then run the live-service Playwright suites with `PLAYWRIGHT_BASE_URL` set to that deployment. Rehearse with four learners and then ten before inviting the real roster.

## Class operation

The teacher prepares and publishes a rights-cleared lesson and its course, creates a group and adds provisioned student emails. A teacher assigns the lesson and refreshes the assignment results page to check outstanding submissions. Results use the latest submitted score.

Designate the teacher as the first contact during class. The operator restores provisioned account access through Supabase Auth, checks Vercel runtime logs for `dictation_submission_failed`, and checks the saved assignment rows before retrying a failed submission. Logs contain a submission UUID and failure stage. The same request can safely be resent. A deliberate new attempt uses the retry controls.

## Recovery

Retire faulty content by unpublishing it. Saved attempts and feedback remain available. Prepare a new exercise when its transcript needs changing.

For an application regression, restore the last verified Vercel deployment using the project's rollback action. Keep the additive classroom migrations in place so saved attempts remain intact. Verify login, one recording and a saved result after rollback. Determine Supabase backup availability and retention for the selected project before storing real classroom work.

The Supabase backup listing on 14 November 2026 returned no available backups and PITR disabled. The project operator needs to retain manual database exports and the original audio source files. Supabase documents manual exports for Free projects. [Database backup documentation](https://supabase.com/docs/guides/platform/backups)

Record deployed rehearsals and operational observations in the phase completion report.
