# B1 Reading papers and learner experience

For the future digital test, follow the [shared lifecycle](../digital-test-lifecycle.md) and [Reading interface reference](interface-reference.md). This earlier practice specification describes the current introductions, question layouts and review flow.

Students taking any of the six B1 Reading papers should be able to read the relevant source, answer in context, and find a previous response before submitting. Add Tests 5 and 6 to the four existing papers. Each new paper contains 32 questions across six parts. The page references below are one-based pages of each ten-page file in `data/raw/reading/`.

See the [wireframe guide](wireframe.md) for the interactive reference and screen layouts.

## Entering and moving through a paper

Keep the paper setup and its timed and untimed modes. Starting a paper opens the Part 1 introduction. On first entry to **each** part, show its title, printed question range, question count, task instructions and a primary **Start part** button. Start opens the first question or the complete passage, as appropriate. The existing test clock runs during introductions. Returning to a started part restores the student's place. Instructions remain accessible.

For Parts 1–3, selecting a response records it immediately. **Next question** means the student has finished that question. It replaces the question in place and moves focus to the new question heading. **Previous** and the numbered question list support changing an answer or skipping a question. At the last question, **Next part** opens the next introduction. From the paper navigation, open a separate final review screen. Show answered and unanswered counts with links to revisit them and an explicit **Submit test** action. Navigating past a question or part never submits the paper.

## What students see and do

| Part | Source pages | Working screen and acceptance example |
| --- | --- | --- |
| 1 · Notices and messages, Q1–5 | 1–2 | Show one notice, its question and the three printed choices A–C. Preserve sender, recipient, line breaks and meaningful emphasis. Use a legible message, sign, email or poster treatment matching the source. An approved crop can supplement accessible text. Moving from Q1 to Q2 replaces both notice and choices. Returning to Q1 shows the selected letter. |
| 2 · Matching people, Q6–10 | 3–4 | Keep all eight lettered descriptions A–H available in source order. Show the active profile in a prominent question banner. Each description can belong to one profile in this part. If Question 6 uses B, B stays visible for Question 7 with the disabled label **Used in Question 6**. On Question 6, replacing B or choosing **Clear answer** immediately releases B. Editing one profile preserves the others. Next replaces the profile and retains the bank. A review list shows every question with its selected letter and option title, or “Unanswered”. Selecting Q7 in the list opens that profile for editing. |
| 3 · Reading comprehension, Q11–15 | 5–6 | Keep the entire article, title and paragraph breaks available while displaying one question and its own A–D options. Next replaces the question and preserves the reader's place in the article. The review list shows the selected letter and text for each question and provides direct return to it. |
| 4 · Missing sentences, Q16–20 | 7–8 | Show the complete passage with five selectable numbered gaps. Place all eight lettered sentences below. Select gap 16, then B, to display B in that gap. B shows “Used in 16” elsewhere and cannot be assigned twice in this part. Replacing B with F or clearing 16 frees B immediately. Keep the active gap visible in the bank heading and allow direct return to the passage. |
| 5 · Multiple-choice cloze, Q21–26 | 9 | Show the whole passage with six numbered gaps. Below it, display all six numbered answer groups, labelled **Question 21** through **Question 26**. Use four aligned columns on desktop, with large bold A–D letters, readable words and generous spacing between choices. Wrap into two columns on phones in printed order. Choosing Q21 C fills gap 21 with the word and marks C in its group. Choosing Q21 A replaces C and leaves all other groups alone. A gap links to its answer group. |
| 6 · Open cloze, Q27–32 | 10 | Show the whole passage with six numbered, editable gaps. Clicking or tabbing to a gap lets the student type one word in place. Students can type continuously, revisit, replace or clear any entry directly in the passage. Autosave and status updates preserve focus, caret and in-progress text. Put the one-word instruction above the passage and identify a multiword entry at its gap when validating. The exercise body ends with the passage. |

Accepted words, correct letters and explanations become available only through the existing post-grading result flow.

## Legibility, navigation and recovery

- Give the reading material the widest column. In Parts 1 and 2, lead with a full-width question banner above the source and choices. In Part 3, place the article alongside the active question on wide screens. On narrow screens, stack them with labelled jump links between question and reference. Keep all bank entries and paragraphs reachable. For Parts 4–6, preserve passage-first order at every width.
- Use the academy's existing typography, colors and controls. Give passages a comfortable line length, clear paragraph spacing and scalable text. Use a text label or symbol alongside color for selected, used and unanswered states. Permit long descriptions and answers to wrap.
- Support keyboard-only use through all six parts. Give each gap its printed number and accessible name, each answer group a question label, and each change of question a predictable focus target. At 320 CSS pixels and at 200% zoom, students must be able to read every choice and reach every action without horizontal page scrolling.
- Keep the existing autosave status, server deadline and finalization behavior. Answer changes survive part switches. Reload restores saved answers and time remaining. Keep view position separately per attempt when possible. If the position is unavailable, resume at the first unanswered question in the first incomplete part, with review available for a complete paper. A failed save must remain visibly pending or failed and support retry.
