# B1 Preliminary for Schools · Digital Reading interface

**Design reference for Y.L.E.** Six screenshots show the first current question of each Reading part. The key design choice is how much the learner can compare at once. Part 1 isolates a notice. Parts 2–4 place related material side by side. Parts 5–6 put the answer controls inside the passage.

Use the [digital test lifecycle](../digital-test-lifecycle.md) for the confirmed flow from entry through results. The [earlier learner specification](specification.md) and [wireframe](wireframe.md) describe the existing practice experience. The [Listening reference](../listening-exercises/interface-reference.md) covers the companion paper. The four header utility icons here are visual observations only and are out of scope.

## What the screenshots show

Each capture is named `Screenshot 2026-12-25 HHMMSS.png`. Measurements are approximate image pixels. Five captures are 1920 × 1080 and Part 3 is 1919 × 1079. Colors were sampled from the files. These desktop views do not establish CSS breakpoints, zoom or phone layouts.

| Capture | Part | Range | Current | Material visible together |
| --- | --- | --- | --- | --- |
| 185400 | 1 · Notices | 1–5 | 1 | One sign above three radio choices |
| 185411 | 2 · Matching | 6–10 | 6 | Five people on the left and eight descriptions on the right |
| 185425 | 3 · Comprehension | 11–15 | 11 | An article beside a question list. Q11–13 are complete, Q14 begins and Q15 is in the footer. |
| 185431 | 4 · Missing sentences | 16–20 | 16 | Five slots within an article opposite eight possible sentences |
| 185439 | 5 · Multiple-choice cloze | 21–26 | 21 | Six inline gaps with a four-word picker open above Q21 |
| 185446 | 6 · Open cloze | 27–32 | 27 | Six inline text fields with the caret in Q27 |

### Shared desktop layout

The diagram shows Part 3. The footer labels are abbreviated to show their order. The outlined 11 in the question list and the highlighted 11 in the footer refer to the same item.

```text
Brand     Candidate ID                                    Wi-Fi  Bell  Menu  Pencil
──────────────────────────────────────────────────────────────────────────────────
Questions 11–15
Task instructions
──────────────────────────────────────────────────────────────────────────────────
                                          │  [11] Question                Bookmark
Article title                             │       ○ Choice
Introduction                              │       ○ Choice
                                          │       ○ Choice
Paragraphs                                │       ○ Choice
                                         [↔]
                                          │   12  Question and four choices
                                          │   13  Question and four choices
                                          │   14  Question begins          [←] [→]
──────────────────────────────────────────────────────────────────────────────────
P1 0 of 5 │ P2 0 of 5 │ P3 [11] 12 13 14 15 │ P4 0 of 5 │ P5 0 of 6 │ P6 0 of 6 │ ✓
```

| Region | Appearance and position |
| --- | --- |
| Header | White, 72 px high, thin gray bottom rule. Cambridge English mark at left, bold **Candidate ID** near x=216, then four dark icons at the far right. Reading leaves the area below the ID blank where Listening shows playback status. No countdown is visible. |
| Instructions | White panel starting at x=16, y=88, about 67 px high with a fine `#D5D5D5` outline and small corner radius. The first line gives the bold question range. The second gives the task. Width is about 1871 px in Parts 1, 5 and 6 and 1888 px in Parts 2–4. |
| Work area | Pale `#F7FAFA` background. Left-aligned black sans-serif body text around 16 px, bold titles around 24 px. Single-column tasks use roughly 1154 px for answers or prose, leaving open space on the right. Parts 2–4 use most of the screen width and show a scrollbar at the far right starting below the instructions. |
| Current item | Blue `#418EC8` indicates the current number or gap. One outline bookmark appears near the current row. Its center is around x=1218 in Parts 1, 5 and 6, x=1851 in Parts 2 and 4, and x=1867 in Part 3. |
| Back and forward | Two adjacent squares about 56 px wide at x=1774 and x=1832, y=937. White arrows. Back appears inactive at Q1 (`#DDDDDD`) and dark gray elsewhere (`#666666`). Forward is teal `#007E86` in every capture. The buttons sit about 35 px above the footer, 56 px lower than in Listening. |
| Footer | About 53 px high. Six equal sections around 307 px wide plus a separate checkmark area around 77 px wide. Inactive sections are gray `#EFEFEF` with centered part name and count. The white active section shows a bold part name, small marks along the top and the part's global question numbers. The current number has a teal outline and pale `#D9F1F2` fill. |

All inactive parts show **0 of 5** or **0 of 6**, including parts whose questions appeared in earlier captures. The current number can be highlighted while the response is empty. The walkthrough confirms distinct status colors, including bookmarks. Exact answered and bookmarked colors are absent from these captures.

### 1 · Read a notice and choose its meaning

The sign is the first task element. It occupies about 400 × 220 px at x=16, y=186, with its own frame, heading and line breaks. An outlined Q1 sits **below** it, on a line by itself. There is no separate question sentence in this example. Three white answer rows start at y=451, each about 44 px high with a radio on the left and faint dividers. There are no visible A/B/C labels. Only one notice and its choices are on screen.

### 2 · Compare five profiles with eight descriptions

Two bold headings identify the columns. The left starts at x=16. Each profile pairs a grayscale portrait around 92 × 125 px with a short paragraph. A white dashed slot about 300 × 22 px sits below the paragraph, with its question number centered in bold. All five profiles are visible. Q6 has a thicker blue dashed outline.

The right column starts near x=977. Eight white cards about 784 px wide form a single stack, with a bold title above each description and about 10 px between cards. The first card has a blue edge and shadow while Q6 still shows its number. No letters, radio buttons or connecting lines are visible. The highlight alone cannot distinguish hover, focus or selection.

### 3 · Read an article alongside several questions

The left pane contains the title, a bold introduction and five paragraphs. A vertical rule near x=1029 divides the screen roughly 54/46. A square around 36 × 36 px with a horizontal double arrow sits halfway down the rule. The walkthrough confirms that students can resize the panes within limits and scroll each independently. The captured split is one position. Exact limits are unspecified.

The right pane starts near x=1047. Each bold prompt leads into four white radio rows around 800 px wide and 46 px high. Only Q11 has a blue number outline. Later question numbers are plain bold text. The right scrollbar and partially visible Q14 show that the question list continues below the visible area. The arrows occupy the lower-right corner of that list.

### 4 · Place missing sentences in context

The title and byline sit above the left passage. Five dashed slots about 300 × 22 px interrupt the prose in reading order. Some start a line, others sit between sentences on the same line. Q16 has a blue dashed outline. Text continues immediately after each slot.

Eight individually bordered sentences start near x=977, y=178. Each box fits its text and sits on its own line. The instructions identify three extra sentences. The sentences have no separate titles. Neither bank shows letter labels. The walkthrough confirms drag-and-drop for both Parts 2 and 4. Drag a choice to a numbered slot, then drag a different choice onto that slot to replace it. Each choice can occupy only one slot within its part.

### 5 · Choose a word inside the passage

Six numbered gaps sit within three paragraphs. Empty gaps are about 144 × 22 px with a thin gray border. Lines are about 48 px apart. At Q21 the gap is dark `#272727` with a white number and blue outline. A horizontal strip about 298 × 27 px opens directly above its left edge.

```text
                 [ × | word 1 | word 2 | word 3 | word 4 ]
… preceding text [       21       ] following text … [       22       ] …
```

The strip has a dark gray `#404040` background, white text and blue edge. The first word has a blue `#2A6C96` background. The gap still reads **21**. Neither a committed answer nor the effect of **×** is shown. No separate answer grid appears below the passage.

### 6 · Type a word inside the passage

The task emphasizes **one** word per gap. A title and bold byline precede four paragraphs. The six fields are wider than Part 5 gaps, around 213 × 23 px. They have solid gray `#949494` borders and bold centered numbers. Q27 shows a blue border and a caret at its left while its number remains centered. The prose wraps around the fields, including Q31 at the beginning of a line. There is no visible word bank.

## Implications for Y.L.E.

The following recommendations apply to a future Reading change. Keep the academy identity and [approved content](../../docs/content-spec.md). The screenshots provide layout evidence. They do not supply project artwork, portraits or exam content for publication.

| Part | Current Y.L.E. behavior | Proposed adaptation |
| --- | --- | --- |
| [1 · Notices](../../src/features/exercises/reading/PartOneNotices.tsx) | A question banner precedes a desktop grid with notice and choices side by side. | Stack the notice, number and choices. Preserve essential wording. For example, [paper 1](../../content/b1-preliminary/reading/reading-test-01.json) Q2 contains a sentence starter that the options complete. Removing every stem would lose meaning. |
| [2 · Matching](../../src/features/exercises/reading/PartTwoMatching.tsx) | A single profile appears above the shared bank. The learner can clear an answer and see which profile uses an option. | Show all five profiles with drop targets beside one bank. Keep clear, replace and used-option feedback. The [presentation model](../../src/features/exercises/reading/presentation.ts) supplies profile text without a portrait field. Support text-only profiles. |
| [3 · Comprehension](../../src/features/exercises/reading/PartThreeComprehension.tsx) | A full article sits beside one sticky question on desktop. | Render the article and all five question groups in independently scrollable panes. Provide pointer and keyboard resizing, bounding the divider so both panes remain readable. Preserve article position on question jumps. |
| [4 · Missing sentences](../../src/features/exercises/reading/PartFourGappedText.tsx) | Numbered gaps activate a bank below the article. | Place the bank beside the passage on wide screens. Enable drops onto gaps. For Parts 2 and 4, also support choosing a target and an option without dragging. Keep one-use enforcement and release the previous option when cleared or replaced. |
| [5 · Multiple-choice cloze](../../src/features/exercises/reading/PartFiveMcCloze.tsx) | Clicking a gap focuses a choice in one of six groups below the text. | Open only that gap's four choices beside it. Keep the menu on screen near edges and at high zoom. Make dismissing without changing the answer possible. Restore focus to the originating gap. |
| [6 · Open cloze](../../src/features/exercises/reading/PartSixOpenCloze.tsx) | A superscript number precedes each underlined inline input. Multi-word entries trigger a warning. | Put the empty number inside the outlined field as a visual cue. Keep a persistent accessible name and the existing warning. Preserve the typed value, focus and caret across saves. |

### Navigation and data

- The [Reading workspace](../../src/features/exercises/reading/ReadingPaperWorkspace.tsx) currently has part introductions, top navigation, timing and separate review. Open directly at Q1. Show instructions in the task view, allow direct navigation across parts and route the checkmark or Next at Q32 to confirmation. Omit part introductions and the review page.
- Use one current question for the footer, visible target and bookmark position. Keep it distinct from a selected word, saved answer or flag. Derive counts from actual responses. Retain [per-attempt position](../../src/features/exercises/reading/view-state.ts), save and retry status, server grading and private answer keys.
- All six local papers contain 32 questions each. The numbered markers in Parts 4–6 match Q16–32 in order in each paper. Reuse the [gap parser](../../src/features/exercises/reading/parsing.ts) and item IDs. Several local instructions explicitly reference letters. Keep those labels available wherever the text refers to them.

### Checks for a future implementation

Extend the [Reading browser tests](../../tests/e2e/reading.spec.ts) and [component tests](../../src/features/exercises/reading/__tests__/reading-components.test.tsx) when the layout changes.

1. At desktop size compare all six states with the captures. Move from Q1 to Q2 and back. The notice and choices change together and the original answer remains selected.
2. Drag a description to Q6, then try to reuse it at Q7. Verify it cannot occupy both. Drag a different description onto Q6 and confirm that the first becomes available. Repeat with Q16 and Q17 and with keyboard controls. Verify saved answers after reload.
3. Move the divider to both limits. Scroll each side separately. Jump to Q15 from the footer and return to Q11. The article retains its position, the correct radio group is reached and the arrows never cover the focused choice.
4. Open Q21, dismiss without choosing, choose a word, then reopen and change it. Q22 stays untouched. Repeat at Q26 near the right edge. Check that navigating away does not commit a highlighted word.
5. Type into Q27 across autosave, edit the middle of the word and clear it. The number reappears without becoming an answer. Use Next at Q32 to open confirmation and verify the unanswered warning before submission.
6. Repeat with keyboard only, at 320 CSS px and at 200% zoom. Allow columns to stack, keep targets and choices reachable without horizontal page scrolling, and ensure the footer cannot obscure the last answer. These are Y.L.E. requirements outside the desktop evidence.

### Details the walkthrough leaves open

The exact pane limits, filled-slot styling, behavior when dragging an already used option, and effect of **×** on an existing Part 5 answer remain unspecified. Preserve the one-use rule and keep menu dismissal separate from clearing a saved answer unless clarified.
