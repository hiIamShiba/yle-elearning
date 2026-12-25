# B1 Preliminary for Schools · Digital Listening interface

**Design reference for Y.L.E.** Four learner screenshots show the first question of each part during playback. The most important distinction is how much of the paper stays on screen. Parts 1 and 2 show a single question. Parts 3 and 4 keep several answers in context while one question is current.

Use the [digital test lifecycle](../digital-test-lifecycle.md) for confirmed behavior, submission and results. This reference describes the layout. The four utility icons in the sample header are outside the Y.L.E. design. Keep the speaker button for volume.

## Before playback

The supplied start capture (`codex-clipboard-66a11858-9894-4441-a062-79efe9ef53c1.png`, 1919 × 910) shows Part 1 already laid out behind a dark translucent overlay. The dimming covers the header, Q1, arrows and footer. The active question is still visible underneath. There is no separate introduction page.

Centered white headphones, about 104 × 88 px, sit above a warning that the recording cannot be paused or rewound. A short instruction leads to a teal `#007E86` button, about 98 × 47 px, with a white circular play icon and the label **Play**. This is the single start action. Block question and navigation input until playback starts. Move focus to Play on entry and make the warning accessible to keyboard and screen reader users.

## During playback

The source files are named `Screenshot 2026-12-25 HHMMSS.png`. The table identifies each capture by its time. All four are 1920 × 1080. Measurements below are approximate image pixels at that size. Colors are sampled from the images. The captures do not establish browser zoom, CSS breakpoints or mobile behavior.

| Capture | Part | Range | Current | Visible task |
| --- | --- | --- | --- | --- |
| 185150 | 1 | 1–7 | 1 | One prompt with three picture choices |
| 185307 | 2 | 8–13 | 8 | One situation and question with three text choices |
| 185314 | 3 | 14–19 | 14 | One titled set of notes with six inline text fields |
| 185320 | 4 | 20–25 | 20 | Interview questions in a scrolling list. Q20–23 are fully visible and Q24 starts above the footer. Q25 appears in navigation. |

### Shared desktop layout

The diagram combines the regions visible in the Part 3 capture. Only the active part expands into question numbers. Brackets indicate the current question.

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Brand   Candidate ID                              Wi-Fi  Bell  Menu  Pencil  │
│         🔊 Audio is Playing                                                  │
├──────────────────────────────────────────────────────────────────────────────┤
│ ┌──────────────────────────────────────────────────────────────────────────┐ │
│ │ Questions 14–19                                                          │ │
│ │ Situation and task instructions, including the answer format             │ │
│ └──────────────────────────────────────────────────────────────────────────┘ │
│                                                                              │
│ Title                                                                        │
│ Sentence fragment [     14     ] remainder      Bookmark                     │
│ More lines with gaps 15–19                                                   │
│                                                                              │
│                                                                    [←] [→]   │
│                                                                              │
├──────────────┬──────────────┬─────────────────────────────┬──────────────┬───┤
│ Part 1 1 of 7│ Part 2 0 of 6│ Part 3  [14] 15 16 17 18 19 │ Part 4 0 of 6│ ✓ │
└──────────────┴──────────────┴─────────────────────────────┴──────────────┴───┘
```

| Region | Visual evidence |
| --- | --- |
| Header | White, 72 px high, thin gray bottom border. Cambridge English mark on the left, bold **Candidate ID** above a smaller speaker icon and **Audio is Playing**. Four dark icons on the far right resemble connectivity, notifications, a menu and a pencil in a square. |
| Work area | Very pale gray-green `#F7FAFA` between header and footer. Start 16 px from the left. Leave the large open area to the right and below short tasks. Only Part 4 shows a scrollbar, extending between header and footer. |
| Instructions | White panel at x=16, y=88, about 1871 × 67 px. Thin `#D5D5D5` border, slightly rounded corners, about 10 px padding. Bold question range on line one, regular instructions below. The panel spans nearly the full width even when the answers occupy much less. |
| Question area | Starts near y=181. Dark sans-serif text around 16 px. Bold prompts. The current multiple-choice number has a blue `#418EC8` outline about 29 × 27 px. One outline bookmark sits near x=1218, aligned with the current prompt or gap. |
| Arrows | Two adjacent squares about 56 px wide near the lower right, 32 px from the right edge and about 91 px above the footer. White arrows. Forward is teal `#007E86`. Back is pale gray `#DDDDDD` at Q1 and dark gray `#666666` at Q8, Q14 and Q20. |
| Footer | Bottom 53 px. Four equal-width part sections followed by a narrow checkmark area. Inactive sections are gray `#EFEFEF` with centered labels and counts. The active section is white with a bold part label, small segmented marks along the top and globally numbered questions. The current number has a teal outline and pale teal `#D9F1F2` fill. |

### How the task changes by part

**Part 1 · Picture choice.** A single bold question sits above three equal white tiles in one row. Each tile is about 311 × 274 px with 40 px between tiles. The illustration occupies most of the tile and a small empty radio sits centered beneath it. No visible A/B/C labels or captions. No second question is visible below the row.

**Part 2 · Text choice.** A bold situation line sits above the actual question. Both lines start just after the number. Below them is a white answer block about 1154 px wide. Each of its three rows is about 44 px high, with a radio at the left and regular text. Faint dividers separate the rows. No visible option letters.

**Part 3 · Note completion.** The instructions combine a speaker introduction and the task, with emphasis on the permitted forms of answer (one or two words, a number, a date or a time). A bold title around 24 px heads the notes. Six lines about 48 px apart each contain a white inline field around 180 × 22 px. The field follows the preceding words, so the left edges vary. Some lines continue after the gap. Empty fields display bold centered question numbers. Q14 has a blue outline and a caret at the left while its number remains visible. Q15–19 have thin gray borders. There is no duplicate list of answer boxes below the notes.

**Part 4 · Interview.** The interview context appears once in the instruction panel. Each bold numbered prompt has its own three-row radio group using the Part 2 spacing. There is about 30 px between a group's end and the next prompt. Only Q20 has an outlined number and a visible bookmark. The remaining visible prompts have plain bold numbers. The list continues below the fold while the arrows and footer occupy the same screen positions as in the earlier captures.

### What the state indicators tell us

- Q1, Q8 and Q20 are highlighted while their radios are empty. Q14 is highlighted while its field is empty. **Current** and **answered** are separate states.
- Part 1 reads **1 of 7** in all three later captures. Part 2 reads **0 of 6** after Q8 was displayed, and Part 3 reads **0 of 6** after Q14 was focused. This is consistent with counting responses. The screenshots do not show the action that changed the count.
- The same playing message appears in all four headers. There is no visible timeline, playback button, countdown, save indicator, score or correctness feedback in these views. The walkthrough confirms continuous audio and volume control through the speaker icon.

## Implications for Y.L.E.

Use the academy identity and approved practice content under the [content rules](../../docs/content-spec.md). The reference images, exam artwork and logo are not application assets.

| Existing behavior | Proposed change for Listening |
| --- | --- |
| [TimedTestRunner](../../src/features/exercises/test-runner/TimedTestRunner.tsx) lists every question in the selected part and has previous/next part buttons. | Track the current question separately from the active part and saved responses. Render one item in Parts 1–2, all notes in Part 3 and the whole question list in Part 4. Derive global numbers from ordered questions. Keep item IDs as response keys. |
| The runner renders the shared passage before a separate input for each short answer. | Render Part 3 once. Move the introductory sentence into the instructions, keep the passage title, and replace each numbered blank with its corresponding field. Keep every other line and punctuation mark in reading order. |
| Current instructions can refer to A/B/C and the player controls. Part 2 may store the situation and question in one stem. | Keep instructions consistent with visible labels and available controls. Retain option IDs and accessible names. Respect authored line breaks and allow normal wrapping where no split is supplied. Avoid guessing sentence boundaries. |
| [PartAudioPlayer](../../src/features/exercises/test-runner/PartAudioPlayer.tsx) has Play, Pause and Stop, renews signed URLs and stops when the part changes. | Give the attempt one continuous playback sequence independent of the visible part. After Play, expose only volume. Preserve signed URL renewal and error recovery. Derive status from actual playback. |
| The runner supports configured durations and automatic finalization on expiry. | Use the end of the full recording to open confirmation immediately. Keep autosave, conflict handling and server grading. Distinguish the end of audio from submission. |

**Part 3 mapping check.** In [paper 3](../../content/b1-preliminary/listening/listening-test-03.json), a line without a gap sits between Q16 and Q17. Matching by paragraph index would shift subsequent answers. Match each numbered marker to exactly one short-text item and verify all six matches before using inline rendering. Preserve the surrounding website and email fragments in [paper 1](../../content/b1-preliminary/listening/listening-test-01.json) and [paper 2](../../content/b1-preliminary/listening/listening-test-02.json). If the mapping is ambiguous, retain the existing usable form.

### Proposed interaction checks

1. Open Q1 with Back disabled. Select a picture, move to Q2, then return. The chosen picture remains selected, the count stays at one and the recording has not restarted. Moving from Q7 to Q8 changes the instructions and answer format.
2. Jump to Q13, then advance to Q14. All six gaps appear. Focusing Q17 updates the footer without removing the other five. The empty number is a visual cue only. Entering and clearing text updates the count without saving a question number as an answer.
3. Jump from Q20 to Q25. Bring the target into view above the footer and keep the other questions in the list. Changing Q25 leaves Q20 untouched. Verify that the final answer and end controls remain reachable with keyboard navigation and zoom.
4. At 1920 × 1080 compare all four states against the measurements above. At 375 × 812 allow pictures to stack, text to wrap and navigation to adapt without horizontal page overflow. Provide visible focus, descriptive picture alternatives, labelled radio groups and inputs, and accessible names for icon buttons.
5. Adapt the [Listening browser test](../../tests/e2e/listening.spec.ts). Replace its expectations of 21 simultaneous images and manual Pause/Stop with three choices per question, one Play action and uninterrupted playback through part changes. Retain URL renewal and saved-result checks. Check the [four practice papers](../../src/features/exercises/listening/__tests__/listening-content.test.ts) for complete gap mapping.
