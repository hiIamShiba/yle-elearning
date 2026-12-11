# Engineering handoff · B1 Reading

Implement the six-part reading experience on `codex/reading-exercises-and-ux`. Apply it to existing Tests 1–4 and add Tests 5 and 6 from the supplied PDFs. The design and interactive prototype are complete. Production code, paper transcription and release verification are the work being handed over.

## Start here

1. Follow the repository’s `AGENTS.md` and its required reading. Read the [learner specification](specification.md) for behavior and the [implementation plan](plan.md) for sequencing, file locations and validation.
2. Open the [interactive wireframe](wireframe.html) in a browser and use the [wireframe guide](wireframe.md) to walk through each part. The prototype uses original sample questions. Use the raw papers for production content.
3. Confirm access to `data/raw/reading/test 5 - pet trainer.pdf` and `data/raw/reading/test 6 - pet trainer.pdf` in the local checkout. Record source permissions and verify private answer keys as described in the plan. If source evidence is pending, continue the runner work with the original fixtures.

## Build in this order

1. **Map the content.** Use the existing four papers to verify notice-to-question links, shared option IDs and numbered gap markers. Prepare the two new 32-question papers with the same stable identities, page provenance and private grading contracts.
2. **Connect the reading views to the existing runner.** Keep timed and untimed attempts, autosave, resume, expiry, submission and history in the shared test lifecycle. On first entry to each part, show its instructions and **Start part**. For Parts 1–3, students choose an answer and explicitly advance with **Next question**.
3. **Implement the interactions below.** Use the documented HTML wireframe as the visual reference, including the final padding around choices and text inputs.
4. **Verify the complete flow.** Run the content, integration and browser checks in the plan against both legacy and new content. Preview the drafts before authorized publication.

| Part | Acceptance check |
| --- | --- |
| 1 | The numbered question is prominent above the notice. Exactly three printed choices, A–C, appear. Returning to a question restores its selection. |
| 2 | One prominent profile appears above the full A–H bank. Assign B to Question 6 and open Question 7. B stays visible, disabled and labelled **Used in Question 6**. Return through **Your answers** and clear or replace B. It becomes available immediately, including after save and reload. |
| 3 | Students can read the full passage while answering one question at a time. They can review and edit earlier answers without losing their place in the article. |
| 4 | Selecting a numbered gap activates the sentence bank below the passage. A sentence occupies one gap. Replacing or clearing it releases its letter. For both Parts 2 and 4, enforce uniqueness on the server across partial and concurrent saves within a part and attempt. |
| 5 | All six groups sit below the passage, labelled **Question 21** through **Question 26**. Large, well-spaced A–D choices follow workbook order. Changing one choice updates only its gap. |
| 6 | Students type directly into each numbered gap. Type a whole word across autosave, then edit its middle. Focus, caret and text must survive. The exercise body ends with the passage. |

## Return with the implementation

On Node 22 and pnpm 12.6.0, run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:integration` against the test database, and `pnpm test:e2e`. Confirm six papers and 192 questions, with the new tests actually collected. Verify keyboard use, 320px phone layout, desktop layout and 200% zoom. Check the existing listening runner and saved reading results.

Report changed files, migrations if any, commands and test counts, content verification status for each new paper, and any remaining limitations or deviations. Distinguish draft import, learner preview and publication in the delivery report.
