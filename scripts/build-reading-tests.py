#!/usr/bin/env python3
"""Generate canonical reading_test JSON files for R01-R04 (B1 Preliminary Papers 1-4)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

OUT_DIR = Path("content/b1-preliminary/reading")
OUT_DIR.mkdir(parents=True, exist_ok=True)


def opt(letter: str, text: str) -> dict[str, Any]:
    return {"id": f"opt-{letter.lower()}", "label": letter, "text": text}


def exact_key(letter: str, explanation: str | None = None) -> dict[str, Any]:
    answer: dict[str, Any] = {"correctOptionId": f"opt-{letter.lower()}"}
    if explanation:
        answer["explanation"] = explanation
    return {"answer": answer, "scoringConfig": {"mode": "exact_option"}}


def text_key(words: list[str], explanation: str | None = None) -> dict[str, Any]:
    answer: dict[str, Any] = {"acceptedAnswers": words}
    if explanation:
        answer["explanation"] = explanation
    return {
        "answer": answer,
        "scoringConfig": {
            "mode": "normalized_text",
            "ignoreCase": True,
            "ignorePunctuation": True,
            "trimWhitespace": True,
        },
    }


def build_paper(
    source_id: str,
    slug: str,
    title: str,
    part1_cards: list[dict[str, str]],
    part1_qs: list[tuple[int, int, str, list[tuple[str, str]], str]],
    part2_intro: str,
    part2_heading: str,
    part2_bank: list[tuple[str, str]],
    part2_qs: list[tuple[int, str, str]],
    part3_title: str,
    part3_paragraphs: list[str],
    part3_qs: list[tuple[int, str, list[tuple[str, str]], str]],
    part4_title: str,
    part4_paragraphs: list[str],
    part4_bank: list[tuple[str, str]],
    part4_qs: list[tuple[int, str, str]],
    part5_title: str,
    part5_paragraphs: list[str],
    part5_qs: list[tuple[int, list[tuple[str, str]], str]],
    part6_title: str,
    part6_paragraphs: list[str],
    part6_qs: list[tuple[int, str, list[str]]],
) -> dict[str, Any]:
    parts = [
        {
            "partKey": "part-1-notices",
            "position": 1,
            "title": "Part 1: Signs, Notices & Short Messages (Q1–5)",
            "instructions": "Look at the text in each question. What does it say? Choose the correct letter A, B or C.",
            "stimulus": {"kind": "notices", "cards": part1_cards},
            "metadata": {"sourceId": source_id, "pages": [1, 2]},
        },
        {
            "partKey": "part-2-matching",
            "position": 2,
            "title": "Part 2: Matching People to Descriptions (Q6–10)",
            "instructions": part2_intro,
            "stimulus": {
                "kind": "option_bank",
                "heading": part2_heading,
                "options": [opt(letter, txt) for letter, txt in part2_bank],
            },
            "metadata": {"sourceId": source_id, "pages": [3, 4]},
        },
        {
            "partKey": "part-3-reading",
            "position": 3,
            "title": "Part 3: Reading Comprehension (Q11–15)",
            "instructions": "Read the text and questions below. For each question, choose the correct answer A, B, C or D.",
            "stimulus": {
                "kind": "passage",
                "title": part3_title,
                "paragraphs": part3_paragraphs,
            },
            "metadata": {"sourceId": source_id, "pages": [5, 6]},
        },
        {
            "partKey": "part-4-gapped-text",
            "position": 4,
            "title": "Part 4: Gapped Text (Q16–20)",
            "instructions": "Five sentences have been removed from the text below. For each gap, choose the correct sentence A–H. There are three extra sentences which you do not need to use.",
            "stimulus": {
                "kind": "passage",
                "title": part4_title,
                "paragraphs": part4_paragraphs
                + ["Sentence bank:\n" + "\n".join(f"{letter}. {txt}" for letter, txt in part4_bank)],
            },
            "metadata": {"sourceId": source_id, "pages": [7, 8]},
        },
        {
            "partKey": "part-5-mc-cloze",
            "position": 5,
            "title": "Part 5: Multiple-Choice Cloze (Q21–26)",
            "instructions": "Read the text below and choose the correct word for each space.",
            "stimulus": {
                "kind": "passage",
                "title": part5_title,
                "paragraphs": part5_paragraphs,
            },
            "metadata": {"sourceId": source_id, "pages": [9]},
        },
        {
            "partKey": "part-6-open-cloze",
            "position": 6,
            "title": "Part 6: Open Cloze (Q27–32)",
            "instructions": "For each question, write the correct word. Write ONE word for each gap.",
            "stimulus": {
                "kind": "passage",
                "title": part6_title,
                "paragraphs": part6_paragraphs,
            },
            "metadata": {"sourceId": source_id, "pages": [10]},
        },
    ]

    items: list[dict[str, Any]] = []
    prefix = source_id.lower()

    for qnum, page, stem, choices, correct in part1_qs:
        items.append(
            {
                "stableKey": f"{prefix}-q{qnum:02d}",
                "partKey": "part-1-notices",
                "position": qnum,
                "itemKind": "question",
                "content": {
                    "kind": "single_choice",
                    "stem": stem,
                    "options": [opt(letter, txt) for letter, txt in choices],
                },
                "sourceRef": {"sourceId": source_id, "page": page, "questionNumber": qnum},
                "answerKey": exact_key(correct),
            }
        )

    for qnum, stem, correct in part2_qs:
        items.append(
            {
                "stableKey": f"{prefix}-q{qnum:02d}",
                "partKey": "part-2-matching",
                "position": qnum,
                "itemKind": "question",
                "content": {"kind": "matching", "stem": stem},
                "sourceRef": {"sourceId": source_id, "page": 3, "questionNumber": qnum},
                "answerKey": exact_key(correct),
            }
        )

    for qnum, stem, choices, correct in part3_qs:
        items.append(
            {
                "stableKey": f"{prefix}-q{qnum:02d}",
                "partKey": "part-3-reading",
                "position": qnum,
                "itemKind": "question",
                "content": {
                    "kind": "single_choice",
                    "stem": stem,
                    "options": [opt(letter, txt) for letter, txt in choices],
                },
                "sourceRef": {"sourceId": source_id, "page": 6, "questionNumber": qnum},
                "answerKey": exact_key(correct),
            }
        )

    part4_opts = [opt(letter, txt) for letter, txt in part4_bank]
    for qnum, stem, correct in part4_qs:
        items.append(
            {
                "stableKey": f"{prefix}-q{qnum:02d}",
                "partKey": "part-4-gapped-text",
                "position": qnum,
                "itemKind": "question",
                "content": {
                    "kind": "matching",
                    "stem": stem,
                    "options": part4_opts,
                },
                "sourceRef": {"sourceId": source_id, "page": 7, "questionNumber": qnum},
                "answerKey": exact_key(correct),
            }
        )

    for qnum, choices, correct in part5_qs:
        items.append(
            {
                "stableKey": f"{prefix}-q{qnum:02d}",
                "partKey": "part-5-mc-cloze",
                "position": qnum,
                "itemKind": "question",
                "content": {
                    "kind": "single_choice",
                    "stem": f"Gap ({qnum}): Choose the best word to fill gap ({qnum}).",
                    "options": [opt(letter, txt) for letter, txt in choices],
                },
                "sourceRef": {"sourceId": source_id, "page": 9, "questionNumber": qnum},
                "answerKey": exact_key(correct),
            }
        )

    for qnum, stem, accepted in part6_qs:
        items.append(
            {
                "stableKey": f"{prefix}-q{qnum:02d}",
                "partKey": "part-6-open-cloze",
                "position": qnum,
                "itemKind": "question",
                "content": {
                    "kind": "short_text",
                    "stem": stem,
                    "placeholder": "Write one word...",
                    "maxWords": 1,
                },
                "sourceRef": {"sourceId": source_id, "page": 10, "questionNumber": qnum},
                "answerKey": text_key(accepted),
            }
        )

    return {
        "courseSlug": "b1-preliminary",
        "skillCode": "READING",
        "exerciseType": "reading_test",
        "slug": slug,
        "title": title,
        "instructions": "Complete all six parts of this B1 Preliminary Reading paper. You can set a custom time limit or practise untimed.",
        "difficulty": "B1",
        "contentVersion": "1.0.0",
        "settings": {"defaultDurationMinutes": 45, "maxDurationMinutes": 90},
        "source": {
            "provider": f"pet-trainer-{source_id.lower()}",
            "sourceUrl": None,
            "permissionStatus": "permission-granted",
            "attribution": f"B1 Preliminary Exam Practice Reading ({source_id})",
        },
        "parts": parts,
        "items": items,
    }


def main() -> None:
    papers = [
        build_paper(
            source_id="R01",
            slug="reading-test-01",
            title="B1 Preliminary Reading — Test 1",
            part1_cards=[
                {
                    "id": "notice-1",
                    "label": "Question 1 · Text message",
                    "heading": "From: Mum · To: Anton",
                    "body": "Anton,\nWhen you see your sister at the basketball match later, can you make sure she remembers that Dad's coming to fetch her instead of me? I've tried ringing, but her phone's off.\nThanks,\nMum",
                },
                {
                    "id": "notice-2",
                    "label": "Question 2 · Poster",
                    "heading": "Film notice",
                    "body": "From the famous novel by Ben Whitham:\na film about a bear's adventures.\nFun for all the family!\"",
                },
                {
                    "id": "notice-3",
                    "label": "Question 3 · New Message",
                    "heading": "From: Mrs Hoskins · To: All students",
                    "body": "Before the end of term, please return all books you have borrowed from the library, or see someone at the desk if you want to have them for the summer holiday.",
                },
                {
                    "id": "notice-4",
                    "label": "Question 4 · Text message",
                    "heading": "From: Nicola · To: Tina",
                    "body": "Tina,\nWhen you come round tonight, can you bring that earring you found outside school the other day? I think I know who it belongs to, so I'll return it.\nThanks,\nNicola",
                },
                {
                    "id": "notice-5",
                    "label": "Question 5 · Sign",
                    "heading": "BIKES FOR HIRE",
                    "body": "Adult cycles always available\nChildren's cycles – book in advance\n8 a.m. – 9 p.m.\nOnly €20 per day",
                },
            ],
            part1_qs=[
                (
                    1,
                    1,
                    "Question 1 (Mum's message to Anton):",
                    [
                        ("A", "Anton has to check his sister knows about the arrangements for getting home."),
                        ("B", "Anton should remind his sister to switch her phone back on."),
                        ("C", "Anton needs to ask his sister if she's taking part in a sports event later."),
                    ],
                    "A",
                ),
                (
                    2,
                    1,
                    "Question 2 — This film is",
                    [
                        ("A", "about a family of wild animals."),
                        ("B", "not suitable for people under a certain age."),
                        ("C", "based on a popular fiction book."),
                    ],
                    "C",
                ),
                (
                    3,
                    2,
                    "Question 3 (Library message from Mrs Hoskins):",
                    [
                        ("A", "You must take back all the library books you've got before the summer holiday."),
                        ("B", "If there are library books you want, borrow them before the end of term."),
                        ("C", "To keep any library books for holiday reading, ask staff at the desk."),
                    ],
                    "C",
                ),
                (
                    4,
                    2,
                    "Question 4 (Nicola's message to Tina):",
                    [
                        ("A", "Nicola is telling Tina to return something she was lent recently."),
                        ("B", "Nicola is hoping she can give a lost item back to its owner."),
                        ("C", "Nicola is asking for help to find a lost earring belonging to her."),
                    ],
                    "B",
                ),
                (
                    5,
                    2,
                    "Question 5 (Bikes for Hire sign):",
                    [
                        ("A", "Families may not find suitable bikes for everyone unless they've reserved them."),
                        ("B", "You can always find a range of bikes for hire here."),
                        ("C", "Bikes aren't available for customers' use in the evenings."),
                    ],
                    "A",
                ),
            ],
            part2_intro="The young people below all want to find an art course to attend. Choose the most suitable course A–H for each person.",
            part2_heading="Art Courses",
            part2_bank=[
                (
                    "A",
                    "Get Artistic — Teachers here always have ideas to get you drawing, painting and printing – but you can use your own material, too. The studio-based course focuses on portraits – you'll learn how to develop whatever you've brought, or use famous portraits, to create pictures of people. One-to-one sessions also available.",
                ),
                (
                    "B",
                    "Art Attack! — Learn how to create pictures, perhaps based on your own writing, to put into a short book or poster, using simple techniques that don't require technology. Discover, too, how to put a book together, with a professional-looking cover designed and hand-printed by you. Perfect for anyone considering further studies in art.",
                ),
                (
                    "C",
                    "Art and imagination — If you like designing clothes, you'll enjoy learning to use special computer software here to create and print out designs for tops, shoes and hats that people would love to wear! You'll go home with a folder of work, perfect to present when applying for a higher-level art course. Individual classes also available.",
                ),
                (
                    "D",
                    "Create! — Draw and paint in different situations – in the studio or even in the park! Gallery visits are also included, and you're taught how to base your work on studies of landscapes and portraits by well-known artists. Teachers also encourage you to experiment with various styles and methods.",
                ),
                (
                    "E",
                    "More Art Now! — Improve how you paint people and places on this studio-based course. The teachers bring in work, ranging from photos to posters, to give you ideas. And use the studio website to show your work and exchange ideas with other students – useful for anyone wishing to study art at a higher level.",
                ),
                (
                    "F",
                    "Art Workshop — Do some drawings, in the studio or outside, or bring along your own. The teachers will then help you to turn them into wonderful printed designs, using simple methods you can try yourself after the course. You'll then transfer your designs onto cotton and silk, using special paints – perfect to use in sewing projects afterwards.",
                ),
                (
                    "G",
                    "Do it yourself — Try making art to go with your stories here – working inside or outside! You'll get ideas from books showing famous paintings and cartoons, and then create and print pictures of people to accompany your stories, using digital design techniques. There's even one-to-one teaching if you'd prefer.",
                ),
                (
                    "H",
                    "The Studio — Come and experiment with digital design. You'll get great ideas through research, then using special software, create your pictures and add details on screen, whether it's clothes, people, books or something to put on the wall. Upload your work on the studio website and get opinions from your classmates there – and comment on theirs!",
                ),
            ],
            part2_qs=[
                (
                    6,
                    "Rafa wants to produce artwork to support his art college application. He's written stories, which he'd like to publish, and wants to learn how to include drawings in them, without using a computer.",
                    "B",
                ),
                (
                    7,
                    "Simona enjoys creating art on her computer, and wants to find ways to improve the posters she makes on it. She also wants to share what she's done with other students on the course.",
                    "H",
                ),
                (
                    8,
                    "Andrei wants to try different painting techniques, and have trips to see the work of famous painters, to get ideas for his own pictures. He'd also like to try painting outdoors.",
                    "D",
                ),
                (
                    9,
                    "Nicola enjoys printing by hand. She wants to print the patterns she's created onto different materials, for her mother to make into clothes, and also learn basic printing techniques to use at home.",
                    "F",
                ),
                (
                    10,
                    "Karl enjoys taking photos of his family, and wants to use them as a basis for the art he produces. He'd like to go somewhere that also offers private lessons.",
                    "A",
                ),
            ],
            part3_title="Our Great Ocean Road adventure — by Donna Waverley",
            part3_paragraphs=[
                "My family and I recently went to Australia, to see my grandparents. But before we visited them, we went sightseeing along the Great Ocean Road, on the Australian coast.",
                "Dad had intended to drive, but even though he was used to driving miles without getting exhausted, he then read on the website that the road wouldn't be an easy drive, with a number of sharp bends. Anyway, we thought he deserved to enjoy the fantastic views too, which he couldn't do as our driver. So instead, we persuaded him to book discount bus tickets and off we went.",
                "Our first stop was where wild kangaroos lived – and Dad and I were taking a walk when a big one appeared! For a moment, it seemed to consider coming towards us, which made me slightly nervous – but then it went off along the road, stopping to check if we were following. Although it was with us a while, I was so excited I didn't even manage to pull out my camera. Then it looked back once more, and went off into the bushes.",
                "That wasn't the only wildlife we saw. I thought it unlikely we'd see Australia's famous koala bears during our short visit, as I'd heard they were rare – but we weren't disappointed at our next stop. In fact, we discovered there were roughly six million in that area! Sadly, some gum trees they were in had very few leaves left, which people told us was because of the koalas, although I'd read that lack of water is actually the problem. Still, I guess they looked cute, and were easy to find – we just followed the tourists looking up into the trees!",
                "Dad had booked a campsite for the night, with ready-made tents – for an adventure! I wasn't sure about that, but they were actually luxury tents, within walking distance of some famous rocks and other places we hoped to visit. However, Dad also said the sounds of wild creatures would help us sleep. That sounded worrying – until the 'wild creatures' turned out to be frogs! So I was embarrassed by my fears – and kept awake by the frogs! But we had fun making meals together – we'd brought food, as we knew there'd be nowhere to eat.",
                "In fact, this whole trip was fantastic!",
            ],
            part3_qs=[
                (
                    11,
                    "Donna's Dad decided not to drive the Great Ocean Road himself because",
                    [
                        ("A", "he realised he wouldn't enjoy the views as much."),
                        ("B", "he thought it would be too tiring for him."),
                        ("C", "he discovered the bus would be a cheaper option."),
                        ("D", "he found out the route was very challenging."),
                    ],
                    "D",
                ),
                (
                    12,
                    "When Donna saw a kangaroo along the route, she was",
                    [
                        ("A", "worried that it might approach her."),
                        ("B", "amazed at the size of it."),
                        ("C", "sad that it didn't stay with them long."),
                        ("D", "disappointed that she had forgotten her camera."),
                    ],
                    "A",
                ),
                (
                    13,
                    "Donna says that the koala bears they saw were",
                    [
                        ("A", "responsible for damage to the trees."),
                        ("B", "even more attractive than people had told her."),
                        ("C", "more common than she'd expected."),
                        ("D", "very skilled at hiding away from tourists."),
                    ],
                    "C",
                ),
                (
                    14,
                    "What was Donna's opinion of the place where they stayed?",
                    [
                        ("A", "She found it was less comfortable than she'd hoped."),
                        ("B", "She liked the fact that it was convenient for sightseeing."),
                        ("C", "She enjoyed hearing the sounds of nature as she slept."),
                        ("D", "She was disappointed there was no restaurant nearby."),
                    ],
                    "B",
                ),
                (
                    15,
                    "What might Donna write in her blog during the trip?",
                    [
                        ("A", "The bus we're travelling on is pretty comfortable, with great views from the window. Grandma and Grandad are enjoying it, too!"),
                        ("B", "We can see quite a lot as we drive along. I just wish we could stop and get out to explore properly."),
                        ("C", "Yesterday we went to see some huge rocks near our campsite – and we were really impressed! I'm surprised they're not well known."),
                        ("D", "I wasn't looking forward to camping, in case there were wild animals, but we haven't seen anything at all dangerous, so I feel silly now!"),
                    ],
                    "D",
                ),
            ],
            part4_title="Digging into the past",
            part4_paragraphs=[
                "Last year, Kate Marshall was given a very exciting opportunity – to help her father, who's a history lecturer, at a historical site! He was leading a team to dig up and explore the area.",
                "When they arrived, though, the site wasn't quite what Kate had expected. [16] So the first job was to remove it all and prepare the land for digging. Says Kate, 'Dad hadn't warned me I'd have to work so hard as soon as we got there!'",
                "But when the site was completely cleared, the team found pieces of ancient pots on the ground. However, those weren't as exciting as everyone had thought. Kate's dad told them that the important pots were still under the ground. And because no-one had touched them for centuries, the team would learn far more about their history – but first they would have to dig deeper. Says Kate, '[17] But we all knew Dad was right!'",
                "The site was divided into small squares, with a leader for each square, who told everyone how to dig. 'That wasn't as easy as it sounded, either,' Kate reports. 'Instead of just digging great big holes, we all had to dig really carefully, and remove small amounts of soil each time. [18] So it made sense.'",
                "'My friends at home were really interested in what I was doing,' Kate explains. 'They kept texting me to ask what I'd found. [19] But actually, we were looking for ordinary, everyday objects that could tell us about the people who'd lived in the area centuries ago.'",
                "In the end, though, Kate wasn't disappointed by what she found. 'One day, when I was digging away, I found a stone with a strange shape. [20] Someone had obviously made it hundreds of years ago, which meant it was really important. So Dad cleaned it up, and said it would go to the nearby museum. So I was pleased that at last, I'd found something interesting!'",
            ],
            part4_bank=[
                ("A", "It turned out to be a small figure of a horse."),
                ("B", "No-one made that mistake, luckily."),
                ("C", "That way, everyone made sure they didn't miss anything."),
                ("D", "In fact, the whole area was actually still covered in grass."),
                ("E", "It was a bit sad to see it disappear."),
                ("F", "Some people were a bit disappointed by that news."),
                ("G", "They probably imagined it was things like gold jewellery."),
                ("H", "It was a new experience for me, too."),
            ],
            part4_qs=[
                (16, "Gap [16]: Which sentence fits gap 16?", "D"),
                (17, "Gap [17]: Which sentence fits gap 17?", "F"),
                (18, "Gap [18]: Which sentence fits gap 18?", "C"),
                (19, "Gap [19]: Which sentence fits gap 19?", "G"),
                (20, "Gap [20]: Which sentence fits gap 20?", "A"),
            ],
            part5_title="Ice Sculptures in Fairbanks, Alaska",
            part5_paragraphs=[
                "Many cities have parks for people to enjoy. And it's very (21) ____ to find wonderful sculptures in them. However, some sculptures found in Fairbanks, Alaska, aren't quite the same as in other cities. When the temperature (22) ____ at the end of winter, they all disappear – because they're made of ice!",
                "Fairbanks has been the home of the World Ice Art Championships for over 20 years, and artists from many different countries come to create spectacular ice sculptures. The ice is brought from a lake (23) ____ near the sculpture park. It's said to be so clear that visitors can read a newspaper through it – even though the individual pieces are over one metre (24) ____ !",
                "Visitors also have the (25) ____ to make their own ice sculptures if they wish, at special classes. There's a children's play park, too, where (26) ____ everything is made of ice, including sculptures of favourite animals. It's a great place to visit!",
            ],
            part5_qs=[
                (21, [("A", "usual"), ("B", "general"), ("C", "common"), ("D", "familiar")], "C"),
                (22, [("A", "develops"), ("B", "rises"), ("C", "grows"), ("D", "builds")], "B"),
                (23, [("A", "located"), ("B", "arranged"), ("C", "contained"), ("D", "attached")], "A"),
                (24, [("A", "heavy"), ("B", "large"), ("C", "strong"), ("D", "thick")], "D"),
                (25, [("A", "occasion"), ("B", "benefit"), ("C", "opportunity"), ("D", "ability")], "C"),
                (26, [("A", "totally"), ("B", "absolutely"), ("C", "completely"), ("D", "fully")], "B"),
            ],
            part6_title="Email from Sally to Anna",
            part6_paragraphs=[
                "Hi Anna,",
                "I've just been to the museum in our city. That was my first visit, believe it or (27) ____ ! I wanted to collect some information for our class history project. We have to hand it (28) ____ soon, don't we?",
                "I went to the Ancient History section, (29) ____ the museum keeps all its ancient Egyptian stuff. It was really interesting! There were some amazing statues of various animals, so I drew some pictures of them and then (30) ____ some research about them online when I got home.",
                "I've still got some work to do on my project, so I'll need to go back to the museum again some time soon. In fact, (31) ____ don't we go together? I don't think you've been there before, (32) ____ you? I'm sure you'll find something that you could use for your project.",
                "See you soon!\nSally",
            ],
            part6_qs=[
                (27, "Gap (27): That was my first visit, believe it or ____ !", ["not"]),
                (28, "Gap (28): We have to hand it ____ soon, don't we?", ["in"]),
                (29, "Gap (29): the Ancient History section, ____ the museum keeps all its ancient Egyptian stuff.", ["where"]),
                (30, "Gap (30): drew some pictures of them and then ____ some research about them online", ["did"]),
                (31, "Gap (31): In fact, ____ don't we go together?", ["why"]),
                (32, "Gap (32): I don't think you've been there before, ____ you?", ["have"]),
            ],
        ),
        build_paper(
            source_id="R02",
            slug="reading-test-02",
            title="B1 Preliminary Reading — Test 2",
            part1_cards=[
                {
                    "id": "notice-1",
                    "label": "Question 1 · Weather Warning",
                    "heading": "Notice",
                    "body": "HEAVY SNOW EXPECTED OVERNIGHT\nTRAIN AND BUS DELAYS POSSIBLE\nCHECK WEBSITES REGULARLY –\nSOME SCHOOLS AND OFFICES MAY\nBE CLOSED TOMORROW",
                },
                {
                    "id": "notice-2",
                    "label": "Question 2 · School Notice",
                    "heading": "Book Exchange",
                    "body": "Have you got books you've already read? Bring them to our Book Exchange on Friday – other students might enjoy them!\nMrs Jones",
                },
                {
                    "id": "notice-3",
                    "label": "Question 3 · Text message",
                    "heading": "From: Sophie · To: Billy",
                    "body": "Billy,\nHave you got Joanna's number? I'm supposed to meet her at the cinema in 10 minutes, but Dad's driving me into town and we're in a huge traffic jam!\nThanks!\nSophie",
                },
                {
                    "id": "notice-4",
                    "label": "Question 4 · New Message",
                    "heading": "From: Coach · To: Rugby club",
                    "body": "Just wanted to thank players in Saturday's match, and people who supported them. Remember, the other side were league winners, so all wasn't bad – but next time let's beat them!",
                },
                {
                    "id": "notice-5",
                    "label": "Question 5 · Sign",
                    "heading": "Café Menu",
                    "body": "See below for our regular dishes – or for today's 'specials' go inside to see the board by the counter!",
                },
            ],
            part1_qs=[
                (
                    1,
                    1,
                    "Question 1 (Overnight weather notice):",
                    [
                        ("A", "The bad weather will make a lot of public transport late tomorrow."),
                        ("B", "Snow that is falling will cause a number of problems tomorrow."),
                        ("C", "Students should watch for announcements in case they are unable to attend classes tomorrow."),
                    ],
                    "C",
                ),
                (
                    2,
                    1,
                    "Question 2 — What is Mrs Jones asking students to do?",
                    [
                        ("A", "share books they no longer want with their schoolmates"),
                        ("B", "find out from other students which books they've enjoyed"),
                        ("C", "bring in a good book to talk about on Friday"),
                    ],
                    "A",
                ),
                (
                    3,
                    1,
                    "Question 3 (Sophie's text to Billy):",
                    [
                        ("A", "Sophie wants Billy to contact Joanna and warn her about traffic problems in town."),
                        ("B", "Sophie needs to let Joanna know that she's probably going to be late."),
                        ("C", "Sophie's not sure when she's supposed to meet Joanna to see a film."),
                    ],
                    "B",
                ),
                (
                    4,
                    2,
                    "Question 4 — What is the coach doing?",
                    [
                        ("A", "congratulating the team on their most recent win"),
                        ("B", "letting the team's fans know the positive effect of their support"),
                        ("C", "encouraging the team to play even better in a future match"),
                    ],
                    "C",
                ),
                (
                    5,
                    2,
                    "Question 5 (Café Menu sign):",
                    [
                        ("A", "We have more food available, apart from what's written on the menu."),
                        ("B", "To decide what to eat, you must go and look at the board inside."),
                        ("C", "Speak to someone at the counter when you want to order your food."),
                    ],
                    "A",
                ),
            ],
            part2_intro="The people below all want to visit a studio where films are made. Decide which film studio A–H would be the most suitable for each person.",
            part2_heading="Film studios",
            part2_bank=[
                (
                    "A",
                    "Grand Studios — These studios have been the home of special effects for years! There's plenty to look at and read, so allow lots of time for your visit. And our friendly guides around the studios are ready to help direct you to the most interesting sights. It's best to book online in advance.",
                ),
                (
                    "B",
                    "Movieworld — You'll find the best movies ever here, set far into the future! Use the interactive videos on our computers, to see how actors are turned into on-screen monsters, using amazing make-up, costumes and filming techniques, and models of dinosaurs are created to look as though they're alive! There are video activities, and 'tours' of the studio to download.",
                ),
                (
                    "C",
                    "Waverley Studios — These studios are huge, with plenty of space for displaying the scenery and stages where big stars acted in scenes from famous films. Check the website to see exactly what the studio offers inside. And because you're not shown around in groups, you can spend as much time there as you want!",
                ),
                (
                    "D",
                    "Screen World — Many famous movies from the last century were made in these studios, and you can still see the costumes worn in them, and the original sets used in the films. There's a useful digital guide you can buy here, so you'll find your way through these studios really quickly!",
                ),
                (
                    "E",
                    "WestWays — To visit this studio, get tickets in advance through the website, to avoid long queues – it's very popular with people who love top movies from the 40s, many of which were filmed here. The studio also has a great selection of items from various movies, now on sale as souvenirs!",
                ),
                (
                    "F",
                    "FilmFun — Come and visit amazingly realistic sets, from the streets of New York to the historical sites of Rome – and walk around them! The tour also includes a bus ride to places in the surrounding area which have appeared in films, with a staff member to tell you whatever you'd like to know.",
                ),
                (
                    "G",
                    "Star Studios — See a 360° online tour of these studios before you come – they're huge! And during your visit, ride through what look like London and Paris streets, on original buses used in old films, and even try on costumes from films made here. Digital displays will give you plenty of information!",
                ),
                (
                    "H",
                    "FilmPark — FilmPark has an amazing collection of old cars once used in films – and they still work! So, have a trip in one and see the studios as you're driven around its huge city street scenes. There's also a collection of original clothes that stars were dressed in for their movies. Visitors get free photos of themselves as they leave.",
                ),
            ],
            part2_qs=[
                (
                    6,
                    "Tom wants to look around the studio at his own speed, and visit the actual sets where films were made. His mum wants to see online what the studio is like before she buys tickets.",
                    "C",
                ),
                (
                    7,
                    "Ingrid is interested in seeing costumes that famous actors have worn, and she'd also like to ride on a vehicle that originally appeared in a film. Ingrid's mum wants a souvenir to remember their trip.",
                    "H",
                ),
                (
                    8,
                    "Roberto wants to visit a studio where famous films were made many years ago, and buy something that appeared in one of the films. His dad wants to book online before they go.",
                    "E",
                ),
                (
                    9,
                    "Simone likes science fiction films, and prefers looking at digital displays about how special effects are achieved to reading information. Simone's dad wants to get a digital guide.",
                    "B",
                ),
                (
                    10,
                    "Ben is interested in how scenes from famous cities are created in studios. He'd also like to visit film locations outside the studios, accompanied by a guide who can answer his questions.",
                    "F",
                ),
            ],
            part3_title="Coasteering",
            part3_paragraphs=[
                "Lily Carter had no idea what present she wanted for her 14th birthday. But she'd always been keen on challenging sports, especially to do with water, like surfing and sailing. So when her parents heard about an activity called coasteering – exploring rocks along the coast by climbing and swimming – they thought Lily would love it. They found a course offered at an activity centre called Porthdean, just along the coast from the family home, which was perfect. So after checking it was led by experienced instructors, they signed her up.",
                "Lily had seen a TV show about coasteering, and was interested in doing it, although she'd thought only adults could take part. But then she discovered that on courses at Porthdean, there'd also be people her age jumping from rocks into the sea, and also exploring caves – which she was never normally allowed to do, so she really wanted to go. But she still asked her dad to go along too and, although he wondered whether he'd like coasteering himself, he knew how much Lily wanted someone to accompany her, so he agreed.",
                "Lily and her dad drove to Porthdean, where they attended a session with their instructors to learn basic safety and techniques and be given helmets and special wetsuits to keep the cold out. The group they joined was quite small, which meant they got lots of individual attention. Says Lily, 'The entire trip was awesome – although the water was freezing! But our instructors encouraged the whole group so much, we were ready to try absolutely all the challenges, even stuff we hadn't expected at all, like jumping off high cliffs! I must admit, the one I jumped off wasn't that high, but Dad went much higher!'",
                "'Anyway, Dad and I hadn't realised how hard it would be physically, so we were glad we were fit,' explains Lily. 'Even so, afterwards, we actually felt like we'd done loads of hard exercise in the gym! But I'll keep the memories of that trip forever, I reckon. And the instructors are going to put a video of it onto the website, so my friends will see it. They'd never believe me otherwise!'",
            ],
            part3_qs=[
                (
                    11,
                    "Why did Lily's parents choose Porthdean for her coasteering present?",
                    [
                        ("A", "It offered various courses in her favourite watersport."),
                        ("B", "The instructors there were highly recommended."),
                        ("C", "It wasn't too far away from where they lived."),
                        ("D", "She had already tried some activities there."),
                    ],
                    "C",
                ),
                (
                    12,
                    "How did Lily feel about the coasteering course?",
                    [
                        ("A", "pleased that it included something she'd always wanted to try"),
                        ("B", "excited about doing the experience all on her own"),
                        ("C", "keen to find out more about what it involved"),
                        ("D", "interested to see whether she was the only teenager"),
                    ],
                    "A",
                ),
                (
                    13,
                    "Lily particularly liked her instructors because they made sure everyone",
                    [
                        ("A", "was comfortable with the kit they were given."),
                        ("B", "felt confident about the new things they would attempt."),
                        ("C", "got the same amount of attention."),
                        ("D", "knew all the activities they would take part in."),
                    ],
                    "B",
                ),
                (
                    14,
                    "Lily says that after the course, she was",
                    [
                        ("A", "happy she'd shared something so exciting with her dad."),
                        ("B", "sorry she hadn't worked at getting fitter before she went."),
                        ("C", "proud that her friends all thought she'd done well."),
                        ("D", "surprised at how exhausted she was by the activities."),
                    ],
                    "D",
                ),
                (
                    15,
                    "What would Lily text to a friend while she was away on the course?",
                    [
                        ("A", "I don't think Dad was sure before he came that he'd enjoy it – but actually, he's been braver than me!"),
                        ("B", "I wanted to do the coasteering course, and mentioned it to my parents before my birthday. But I never expected they'd let me go!"),
                        ("C", "Our session before the activities was great, although I really didn't think I'd need a wetsuit for the cold – and I was right!"),
                        ("D", "Going into caves was amazing. I'd love to explore them by myself when we're next at the beach – I'm sure my parents will let me!"),
                    ],
                    "A",
                ),
            ],
            part4_title="The story of the carrot and the ring",
            part4_paragraphs=[
                "Have you ever lost something that was precious to you, and thought you'd never see it again? That's what happened to Mary Grams from Canada.",
                "Mary had worn her engagement ring for more than half a century when she suddenly lost it. She was working in her garden on the family farm one day, pulling out a plant. [16] When she discovered it was missing, she searched everywhere for it for days, before finally giving up.",
                "Mary realised she probably wasn't going to find the ring again. So she decided not to tell anyone about what had happened, apart from her son. Instead, she thought she would replace it with a much cheaper ring from a jeweller's. [17] In fact, it was so similar that no-one else in her family even knew her original ring was missing.",
                "But the story has a happy ending. Mary eventually got her engagement ring back – 13 years after it was lost! One day Mary's daughter-in-law Colleen was working in the same garden where Mary had been all those years ago.",
                "[18] But this time it looked a bit different – because there was a carrot growing right through the middle of it!",
                "As soon as Colleen saw the ring, she knew immediately who the owner was. The farm had been in the family for over 100 years. [19] So when Colleen discovered the story of the lost ring, it became clear there was only one person it could possibly have belonged to, and the ring was returned to Mary.",
                "Mary decided to remove her ring from the carrot and wear it again. [20] Then the ring was washed, and Mary put it back on her finger – and it still fitted perfectly!",
            ],
            part4_bank=[
                ("A", "She was digging up vegetables there when she discovered the ring."),
                ("B", "That gave her a very good idea about what to do with the carrot."),
                ("C", "And that was probably when the ring came off her finger."),
                ("D", "So she carefully cut the carrot in half."),
                ("E", "She had never seen anything like it before."),
                ("F", "And only two women had lived there in all that time."),
                ("G", "It was tiring work, as some of them were very big."),
                ("H", "Luckily, she managed to find another one that looked just like it."),
            ],
            part4_qs=[
                (16, "Gap [16]: Which sentence fits gap 16?", "C"),
                (17, "Gap [17]: Which sentence fits gap 17?", "H"),
                (18, "Gap [18]: Which sentence fits gap 18?", "A"),
                (19, "Gap [19]: Which sentence fits gap 19?", "F"),
                (20, "Gap [20]: Which sentence fits gap 20?", "D"),
            ],
            part5_title="Sheep can recognise faces!",
            part5_paragraphs=[
                "Many people think sheep aren't very intelligent creatures. But in fact, (21) ____ to new research, they may be cleverer than we think. For example, sheep can actually be trained to recognise human faces from photographs!",
                "Recognising faces is an important human social (22) ____ . However, it seems that sheep are also social animals that can recognise other sheep as well as (23) ____ humans. In experiments, researchers trained eight sheep to recognise the faces of celebrities from photographs. Training involved getting the sheep to (24) ____ decisions about the photos they saw. At one end of a room, they would see two different photographs, and would receive a (25) ____ of food for approaching the photograph of the celebrity; if they approached the wrong photograph, they got nothing. Over time, they learned to (26) ____ getting food with the celebrity's photograph. And after training, the sheep correctly chose the celebrity's face eight times out of ten!",
            ],
            part5_qs=[
                (21, [("A", "regarding"), ("B", "following"), ("C", "resulting"), ("D", "according")], "D"),
                (22, [("A", "skill"), ("B", "talent"), ("C", "knowledge"), ("D", "method")], "A"),
                (23, [("A", "ordinary"), ("B", "usual"), ("C", "familiar"), ("D", "frequent")], "C"),
                (24, [("A", "set"), ("B", "make"), ("C", "have"), ("D", "do")], "B"),
                (25, [("A", "reward"), ("B", "benefit"), ("C", "tip"), ("D", "goal")], "A"),
                (26, [("A", "attach"), ("B", "join"), ("C", "add"), ("D", "connect")], "D"),
            ],
            part6_title="Central College student fashion show – review by Sam Coulston",
            part6_paragraphs=[
                "As you may know, we had a fantastic fashion show here at the college last week. The aim was to display the work that the fashion students (27) ____ recently been involved in all year here at the college, and show parents and friends the results. And it was clear to us that (28) ____ were impressed by it.",
                "The models that (29) ____ part in the show were actually the students themselves, wearing their own clothes designs. (30) ____ were some amazingly creative clothes on show, such as a dress made of recycled materials, and a coat that included every colour you could possibly think of! And the scenery, created (31) ____ the students in the Art Department, was really spectacular too.",
                "Mrs Jackson, Head of Design, said: 'There's absolutely (32) ____ doubt in my mind that all these students are extremely talented – and I'm sure we'll hear more about them in the future. I wish them every success in their careers.'",
            ],
            part6_qs=[
                (27, "Gap (27): work that the fashion students ____ recently been involved in all year", ["had"]),
                (28, "Gap (28): show parents and friends the results. And it was clear to us that ____ were impressed by it.", ["they"]),
                (29, "Gap (29): The models that ____ part in the show were actually the students themselves", ["took"]),
                (30, "Gap (30): ____ were some amazingly creative clothes on show", ["there"]),
                (31, "Gap (31): And the scenery, created ____ the students in the Art Department", ["by"]),
                (32, "Gap (32): 'There's absolutely ____ doubt in my mind...'", ["no"]),
            ],
        ),
        build_paper(
            source_id="R03",
            slug="reading-test-03",
            title="B1 Preliminary Reading — Test 3",
            part1_cards=[
                {
                    "id": "notice-1",
                    "label": "Question 1 · Poster",
                    "heading": "Toni's Pizza Bar",
                    "body": "Want to enjoy a pizza with your friends?\nThis week only – special offers on our giant pizzas.",
                },
                {
                    "id": "notice-2",
                    "label": "Question 2 · New Message",
                    "heading": "From: Mrs Walsh, head teacher · To: All students",
                    "body": "Lots of you have got in touch with me, with good ideas for increasing recycling around the school. I'll announce which ones we've chosen in the hall this afternoon.",
                },
                {
                    "id": "notice-3",
                    "label": "Question 3 · Text message",
                    "heading": "From: Sarah · To: Tim",
                    "body": "Tim\nI'm going to a tree-planting day tomorrow, to help the environment by increasing the number of trees. If you're interested, come along – and bring some friends, if they'd also like to help!\nSarah",
                },
                {
                    "id": "notice-4",
                    "label": "Question 4 · Shop Notice",
                    "heading": "BROWN'S BOOKS",
                    "body": "Everything must go!\nMoving to a new location in town\nAll goods, including books, half-price this week.",
                },
                {
                    "id": "notice-5",
                    "label": "Question 5 · Text message",
                    "heading": "From: Carrie · To: Mum",
                    "body": "Mum,\nAre you at work? I thought I'd put my gym kit in my room – and it's not in the washing machine either. Could it still be in your car?\nCall me?\nThanks!\nCarrie",
                },
            ],
            part1_qs=[
                (
                    1,
                    1,
                    "Question 1 (Toni's Pizza Bar):",
                    [
                        ("A", "Choose which size of pizza you buy and still get a special price."),
                        ("B", "Pay less at the moment for pizzas big enough to share with other people."),
                        ("C", "The very big pizzas at Toni's are only available this week."),
                    ],
                    "B",
                ),
                (
                    2,
                    1,
                    "Question 2 (New Message from Mrs Walsh):",
                    [
                        ("A", "Mrs Walsh wants students to contact her with plans for recycling around the school."),
                        ("B", "Mrs Walsh intends to let students know which of their suggestions the school will use."),
                        ("C", "Mrs Walsh wants students to go to the hall today to help recycle rubbish."),
                    ],
                    "B",
                ),
                (
                    3,
                    2,
                    "Question 3 (Sarah's message to Tim):",
                    [
                        ("A", "Sarah is keen to get others involved in an environmental project she's joining."),
                        ("B", "Sarah says a tree-planting project is still short of volunteers to complete their work."),
                        ("C", "Sarah is wondering whether to take part in a project with her friend."),
                    ],
                    "A",
                ),
                (
                    4,
                    2,
                    "Question 4 (Brown's Books notice):",
                    [
                        ("A", "This bookstore will no longer serve customers in the town after this week."),
                        ("B", "Only books are available here this week, at a reduced price."),
                        ("C", "To buy books from Brown's, find their new store in town after this week."),
                    ],
                    "C",
                ),
                (
                    5,
                    2,
                    "Question 5 (Carrie's text to Mum):",
                    [
                        ("A", "Carrie is asking if her mum has washed her gym kit for her."),
                        ("B", "Carrie has just remembered where she left her gym kit."),
                        ("C", "Carrie wonders if her mum has driven to work with her gym kit."),
                    ],
                    "C",
                ),
            ],
            part2_intro="The people below all want to watch an animated film. Decide which film A–H would be the most suitable for each person.",
            part2_heading="Reviews of animated films",
            part2_bank=[
                (
                    "A",
                    "Aero — You'll want to see this film again and again, with a wonderful cast of animals, and folk music soundtrack sung by studio performers. And you'll learn something new about the characters each time you watch. Based on the book by a well-known author, it's a favourite for all the family.",
                ),
                (
                    "B",
                    "Magic Makers — This is a gentle film about a village of animals who all help each other through life – but things don't always go at all as they expected. In fact, they're usually far better! A beautiful, funny film with great songs you won't forget. You'll never get tired of watching it!",
                ),
                (
                    "C",
                    "Imagining — While you're watching this beautiful film, you'll also be entertained by the wonderful piano and violin music that accompanies it. It's a film for the whole family, including young children, to sit down and see together. And everyone will find that they have something in common with the people in the film.",
                ),
                (
                    "D",
                    "The Dance — Although they haven't been together for long, a group of brave dancers decide to put on a performance, and their experiences are both funny and sad. The film's message is particularly suitable for teenagers, and the animation, in the form of old-fashioned cartoons rather than created by computers, is spectacular.",
                ),
                (
                    "E",
                    "Roundabout — The pictures are so fantastic, they almost need nothing more than the piano music that accompanies them. The film focuses on some brave friends who come together to support each other in various ways, and the well-known performers saying their words bring something really special to it. The film has lots to teach teenagers.",
                ),
                (
                    "F",
                    "Terry — The pop music in this film is great, as it features the voices of top performers. The film follows a friendly tiger in the jungle, who becomes a hero to his friends. This film first came out in the 70s, and the graphics in this beautiful film have changed very little.",
                ),
                (
                    "G",
                    "Rainbow — The whole family will sing along to the songs by well-known performers in this film. Choose which of the characters is most like you – and who's your hero! From the book by teenagers' author Dylan Peters, it's been a favourite with audiences since it came out years ago.",
                ),
                (
                    "H",
                    "Constanz — This beautiful film, with simple graphics, is based on the well-known novel, which has become very popular in school classrooms. Although it's full of comedy situations and surprises from beginning to end, the film also has a serious message, and will leave you with something to think about after you've watched it.",
                ),
            ],
            part2_qs=[
                (
                    6,
                    "Kerim wants a film that uses traditional animation methods, such as simple drawings rather than computers to create pictures. He particularly enjoys films about animals, and with great songs sung by well-known singers.",
                    "F",
                ),
                (
                    7,
                    "Alice, her mum and small sister want a film they can all enjoy. Alice loves films where she feels the main characters are like her, and that have soundtracks involving only instruments, with no singing.",
                    "C",
                ),
                (
                    8,
                    "Lukas enjoys films that make him laugh, but that he can learn something from at the same time. He's a keen reader, and he'd like a film of something he's probably already read.",
                    "H",
                ),
                (
                    9,
                    "Minnie wants to see a happy film that isn't just about heroes against bad people. She'd like a film that's full of surprises, that she'll want to watch over and over again.",
                    "B",
                ),
                (
                    10,
                    "Susana wants to see a film about characters that show courage in different situations, and that have the voices of famous actors. She'd like the film to have really beautiful animation.",
                    "E",
                ),
            ],
            part3_title="Karina Moore – teenage high diver!",
            part3_paragraphs=[
                "Several times a week, teenager Karina Moore trains at her local pool to jump from the high-diving board into the water – in an attempt to become a national diving champion.",
                "Karina first learned about diving during a family break in Spain, where the resort's pool had a high-diving board. Young people were diving off it, and it looked fun, but Karina didn't join in, even though she was a strong swimmer. Then after returning home, she discovered a long-distance runner she'd always admired had started diving for relaxation – so she became more interested.",
                "Karina joined a beginners' diving class at her local pool. They had several sessions jumping onto soft materials before trying the high board. 'The water looked a long way down,' says Karina, 'but after our training, I felt I'd handle it – without injuring myself! They'd warned me I'd land in the water fast – at around 60 kph – but I was prepared. I couldn't wait to get started – although the others weren't so keen! Anyway, I wasn't disappointed by the experience.'",
                "In Karina's area, there's now lots of interest in high diving, but it's sometimes difficult for swimmers to find suitable practice facilities. Although the pools are deep enough, they're in use so often by diving clubs that other people don't get opportunities to practise. Fortunately, though, Karina's coach noticed her talent and helped her develop her techniques. After only two years, she's winning competitions in her area.",
                "But what's it like to concentrate so much on diving? 'I train 20 hours a week,' says Karina, 'and I won't pretend it's easy – you have to enjoy it to spend so much time doing it! It's not easy for my parents either, though – they drive me to training sessions early in the morning, and that costs money. But they've had financial help from sports organisations, luckily. And my schoolwork and social life are good. I still meet my mates – and there's always the phone! The only thing I hadn't realised was that the pool water would damage my hair – I used to love my long hair, but I've had to cut it short because it looked awful! But I'll definitely keep on diving!'",
            ],
            part3_qs=[
                (
                    11,
                    "What made Karina keen to take up diving?",
                    [
                        ("A", "She wanted to repeat her holiday experience."),
                        ("B", "She found out her athletics hero had taken it up."),
                        ("C", "She'd visited a pool where some teenagers were doing it."),
                        ("D", "She wanted a new challenge after her success at swimming."),
                    ],
                    "B",
                ),
                (
                    12,
                    "How did Karina feel the first time she used the high board?",
                    [
                        ("A", "worried about how far it was above the pool"),
                        ("B", "pleased to experience it with other beginners"),
                        ("C", "confident that she wouldn't get hurt"),
                        ("D", "shocked to hit the water at such speed"),
                    ],
                    "C",
                ),
                (
                    13,
                    "What does the writer suggest about diving facilities in Karina's area?",
                    [
                        ("A", "They're not used as much as they could be."),
                        ("B", "There aren't enough coaches teaching people to use them."),
                        ("C", "There aren't as many boards as there used to be."),
                        ("D", "They're not available to the public for long enough each day."),
                    ],
                    "D",
                ),
                (
                    14,
                    "How does Karina feel about spending so much time diving?",
                    [
                        ("A", "surprised by one effect it has had on her"),
                        ("B", "sorry she no longer sees her friends so much"),
                        ("C", "anxious about the amount of money it costs"),
                        ("D", "grateful to be able to focus on something she loves"),
                    ],
                    "A",
                ),
                (
                    15,
                    "What would the writer say about Karina?",
                    [
                        ("A", "She's a young girl who's achieved a lot by becoming a national diving champion – and all with very little support."),
                        ("B", "She's made enormous progress in a very short time – after only a couple of years, she's already showing great signs of success."),
                        ("C", "She has a lot of natural talent, but she's already thinking of having a break from the high board for a while."),
                        ("D", "She's sad that she's given up almost everything for her sport – and her lifestyle really sounds quite hard."),
                    ],
                    "B",
                ),
            ],
            part4_title="Computer game exhibition",
            part4_paragraphs=[
                "Have you ever tried playing the kind of video games that your parents played? The Museum of Science in Manchester, in the UK, has held an exhibition for the last few years, which invites visitors to do exactly that. It offers them the chance to play games from the last 40 years, in various sessions throughout the day.",
                "These video games sessions have now become one of the main attractions of the museum. They are full of people every day, playing a wide range of games.",
                "[16] For parents, for example, these are usually the games they used to play in their childhood.",
                "There's also an educational purpose to the games. For instance, some old types of computer, dating back 40 years, are also available in the sessions. They were originally used in classrooms to teach pupils to write their own computer programs.",
                "[17] Now, the museum is holding workshops that encourage children to learn similar skills – and they're still very popular.",
                "The sessions are also seen as social events, as people discover how much fun it is to play video games with other family members. And there's also an area at Power Up! where a number of visitors can sit down together. [18] And nowadays, this is often how fans of video games are more likely to experience playing.",
                "The exhibition also shows how much progress technology has made over the last 40 years. Parents can often remember playing very simple games. But the games that are played today are more complex. [19] And the players also have to use much more complicated techniques.",
                "However, one serious side of the exhibition is that organisers also want to show that video gaming is an important industry, employing many skilled people.",
                "[20] That way, people who enjoy gaming will also understand all the hard work, talent and imagination that goes into creating these amazing games.",
            ],
            part4_bank=[
                ("A", "Visitors each pay for 90-minute sessions."),
                ("B", "And at the time, it helped lots of young people to do that."),
                ("C", "So they hope the exhibition will share this message."),
                ("D", "But not everyone thinks it's a lot of fun."),
                ("E", "However, visitors often choose the ones they're familiar with."),
                ("F", "They have better storylines and animation, too."),
                ("G", "They also create the music to go with the game."),
                ("H", "Then they can all enjoy playing the same game."),
            ],
            part4_qs=[
                (16, "Gap [16]: Which sentence fits gap 16?", "E"),
                (17, "Gap [17]: Which sentence fits gap 17?", "B"),
                (18, "Gap [18]: Which sentence fits gap 18?", "H"),
                (19, "Gap [19]: Which sentence fits gap 19?", "F"),
                (20, "Gap [20]: Which sentence fits gap 20?", "C"),
            ],
            part5_title="Music can change the taste of vegetables!",
            part5_paragraphs=[
                "Many children, and some adults too, dislike the taste of certain vegetables. The flavours of foods such as cabbage and broccoli are generally the ones people mention as their least (21) ____ vegetables, as these vegetables are believed to have an extremely (22) ____ taste.",
                "However, according to an Oxford psychologist, children might change their (23) ____ about these foods if they can hear simple music while they're eating – such as the sounds that come from one musical instrument, called a wind chime. This instrument often (24) ____ in people's gardens, and plays sweet notes when the wind blows through it. These notes may make the food seem to taste sweeter than it would do normally.",
                "However, many adults (25) ____ that their tastes developed as they grew up, so they now enjoy a far greater range of food. As a result, they're much more (26) ____ to eat the kind of vegetables they always hated during their childhood.",
            ],
            part5_qs=[
                (21, [("A", "pleasant"), ("B", "delicious"), ("C", "special"), ("D", "favourite")], "D"),
                (22, [("A", "bitter"), ("B", "hard"), ("C", "heavy"), ("D", "raw")], "A"),
                (23, [("A", "senses"), ("B", "minds"), ("C", "moods"), ("D", "reasons")], "B"),
                (24, [("A", "drops"), ("B", "connects"), ("C", "attaches"), ("D", "hangs")], "D"),
                (25, [("A", "complain"), ("B", "advise"), ("C", "admit"), ("D", "warn")], "C"),
                (26, [("A", "likely"), ("B", "possible"), ("C", "reasonable"), ("D", "sure")], "A"),
            ],
            part6_title="Email from Janine to Marta",
            part6_paragraphs=[
                "Hi Marta",
                "How are you? Sorry I haven't written for a while. But now I have some news – I've got a Saturday job! As you know, I've (27) ____ meaning to look for a job for ages. But then Mum offered to let (28) ____ work in her clothes shop, so I started last week. I'm really enjoying it, although it's hard work. There's (29) ____ time at all to chat with the other assistants, sadly. That's (30) ____ we're always so busy.",
                "The good thing is that I'm finally earning a bit of money of my own, (31) ____ I can use to buy the things I want. I'm also getting some great work experience.",
                "Why don't you come to the shop (32) ____ day soon? It's called Modes, and it's on Green Street. I'm sure you'll find lots of clothes that you like!",
                "Hope to see you soon.\nJanine",
            ],
            part6_qs=[
                (27, "Gap (27): As you know, I've ____ meaning to look for a job for ages.", ["been"]),
                (28, "Gap (28): Mum offered to let ____ work in her clothes shop", ["me"]),
                (29, "Gap (29): There's ____ time at all to chat with the other assistants, sadly.", ["no"]),
                (30, "Gap (30): That's ____ we're always so busy.", ["because"]),
                (31, "Gap (31): earning a bit of money of my own, ____ I can use to buy the things I want.", ["which"]),
                (32, "Gap (32): Why don't you come to the shop ____ day soon?", ["one", "some"]),
            ],
        ),
        build_paper(
            source_id="R04",
            slug="reading-test-04",
            title="B1 Preliminary Reading — Test 4",
            part1_cards=[
                {
                    "id": "notice-1",
                    "label": "Question 1 · Text message",
                    "heading": "From: Lena · To: Marta",
                    "body": "Marta\nI won't be ready in time to catch the bus into town with you, so I'll get a lift there with Mum instead. See you at the shopping centre at about 3 p.m.\nLena",
                },
                {
                    "id": "notice-2",
                    "label": "Question 2 · New Message",
                    "heading": "From: Coach · To: Hockey team",
                    "body": "You played well in last week's game, but we'll need extra practice before our match against Anbridge next month – they're good.\nSo see you on Saturday, usual place, 1p.m. – or call me.",
                },
                {
                    "id": "notice-3",
                    "label": "Question 3 · Study Centre Notice",
                    "heading": "Computer Use",
                    "body": "Please give staff at the desk your college student number before using any of the computers in the Study Centre.",
                },
                {
                    "id": "notice-4",
                    "label": "Question 4 · Text message",
                    "heading": "From: Mum · To: Tom",
                    "body": "Tom\nThe sports shop called – the one on Hatton Street. They've finally repaired your tennis racket! Will you have time to collect it, or shall I do it on my way home from work?\nMum",
                },
                {
                    "id": "notice-5",
                    "label": "Question 5 · Shop Advert",
                    "heading": "Milton Music Store",
                    "body": "Second-hand guitars and violins for sale.\nVery reasonable prices.\nNew instruments also available.\nCall: 08413 672 521",
                },
            ],
            part1_qs=[
                (
                    1,
                    1,
                    "Question 1 — Lena is",
                    [
                        ("A", "suggesting that Marta travels into town without her."),
                        ("B", "offering Marta a lift into town instead of catching the bus."),
                        ("C", "checking the time she arranged to meet Marta at the shopping centre."),
                    ],
                    "A",
                ),
                (
                    2,
                    1,
                    "Question 2 (New Message from Coach):",
                    [
                        ("A", "The coach needs team members to tell him if they're available for a match."),
                        ("B", "The coach wants to help the team improve their performance before they play again."),
                        ("C", "The coach is congratulating the netball team for winning their game last week."),
                    ],
                    "B",
                ),
                (
                    3,
                    2,
                    "Question 3 (Study Centre notice):",
                    [
                        ("A", "Staff at the desk will show you how to use the computers here."),
                        ("B", "These computers are reserved only for students at this college."),
                        ("C", "If you're not a college student, ask staff for permission to use a computer."),
                    ],
                    "B",
                ),
                (
                    4,
                    2,
                    "Question 4 — What does Mum want to know?",
                    [
                        ("A", "how to find the sports shop that's repaired Tom's racket"),
                        ("B", "whether the sports shop will still be open when she finishes work"),
                        ("C", "if Tom is going to be available to pick up his racket"),
                    ],
                    "C",
                ),
                (
                    5,
                    2,
                    "Question 5 (Milton Music Store advert):",
                    [
                        ("A", "This store has more second-hand instruments available than new ones."),
                        ("B", "You can only buy instruments here that other people have already used."),
                        ("C", "This store doesn't charge a lot for instruments that aren't new."),
                    ],
                    "C",
                ),
            ],
            part2_intro="The people below are all doing school geography projects and want to find a website to help them. Decide which website A–H would be the most suitable for each person.",
            part2_heading="Geography websites",
            part2_bank=[
                (
                    "A",
                    "Geoview — This website has fantastic videos of animals in challenging locations, and information about how they manage to live there. There are also helpful tips on understanding geographical information, such as maps and diagrams of the Earth and its oceans. Users can also share information about useful links to follow.",
                ),
                (
                    "B",
                    "Geographical — This website has lots of maps, quizzes and advice, to check your knowledge of what you've studied – and remind you of anything you've forgotten! There's a brilliant section about popular places in many different countries, which attract large numbers of visitors, with background historical details about the reasons these places are now so well known.",
                ),
                (
                    "C",
                    "Geography.com — This website has interesting maps and details about places that have become famous tourist destinations in different countries, and also some famous geographical features around the world, such as the biggest mountains and rivers. There are also online tips available on how to research information for projects.",
                ),
                (
                    "D",
                    "Goworld — How do people live in places with very high or low temperatures in different seasons? Find out how people adapt to the climate they live in, how it affects their lives and what they do to stay warm or keep cool, as necessary. You can also upload your own stories about life in extreme temperatures in your country.",
                ),
                (
                    "E",
                    "Planet Zoom — Not sure how to understand the information included on maps? Here's a step-by-step guide to using them! The site also has games and puzzles about all the continents, including Africa, Asia and Europe, and important details about them, such as their huge size, and their mountain ranges, rivers and climate.",
                ),
                (
                    "F",
                    "Worldwide — This website has lots of beautiful photos, maps and film clips to help you learn more about some of the highest – and coldest – peaks on the planet. You'll find plenty of amazing facts about them, together with details of the wildlife that makes its home in the surrounding areas.",
                ),
                (
                    "G",
                    "GeoInfo — Which countries in the world have the coldest winters, the highest mountains or the most unusual animals? Check your knowledge with some fantastic geography puzzles and games. And the photos on this site also show people's everyday lives in very different climate conditions.",
                ),
                (
                    "H",
                    "Geowatch — What's underneath the ground we walk on? You'll find maps and diagrams here to tell you – including what you'd see inside the planet if you cut it in half! There's information, too, about parts of the world that aren't land, but actually oceans and seas, and help on researching and presenting project information.",
                ),
            ],
            part2_qs=[
                (
                    6,
                    "Sandra wants to learn more about what Planet Earth is actually made of, and how much of it is covered by water. She'd also like online advice about how to organise her work.",
                    "H",
                ),
                (
                    7,
                    "Miranda wants to learn about some of the famous tourist sites in the world, and why they have become famous. She'd like to play games on the website to help her remember the information.",
                    "B",
                ),
                (
                    8,
                    "For his project, Billy needs to find out about the biggest mountains in the world, and the kind of animals living near them. He'd also like to see videos of the locations he's studying.",
                    "F",
                ),
                (
                    9,
                    "Anna wants to learn about the biggest land areas of the world, and get key facts about their geography. She'd also like advice on how to improve her map-reading skills.",
                    "E",
                ),
                (
                    10,
                    "Kristofer's country has very cold winters, so he's interested in how other people in cold countries deal with their environment. He'd like to share his experiences online with teenagers there.",
                    "D",
                ),
            ],
            part3_title="Cross-country skiing in Sweden — by Jenna Walton, aged 15",
            part3_paragraphs=[
                "Last year, Mum and I wanted to try a winter sport called cross-country skiing – travelling on skis across the countryside. And pictures of one area in Sweden, with people skiing along through forests on wonderful white snow, persuaded us that destination was a good choice. We hadn't done much skiing, though, so weren't sure how difficult cross-country skiing was, compared with skiing fast down steep mountains. But we signed up to join a group of people, of all ages, plus a guide.",
                "We'd read about the place we went to before we left, so we knew it was close to where Sweden ends and Norway starts. And our family knew we couldn't text home, as there was no internet connection – and actually, it was relaxing to be far from anywhere, or anyone. What we hadn't realised was that from there, we'd be able to see amazing coloured lights in the sky, which appeared at certain times of year, called the Northern Lights – what a sight!",
                "On our first day there, I hated getting up in the dark, but it meant I saw the sun come up over the forest, so I was glad I did. And sunshine was forecast for the week, I was delighted to hear! But the real problem was my 15kg rucksack, full of food and clothes – I had no idea it would weigh that much. Anyway, we skied for hours across mainly flat snow. Having special light skis was supposed to help us climb the few hills there were – although I still couldn't do it!",
                "Finally we stopped for the night. It wasn't until we'd reached our hut that our guide mentioned we'd just crossed a frozen lake to get there – but nothing surprised us by that point! Anyway, he gave us all jobs to do – cutting fire wood and cooking food – and soon we were having dinner, made from whatever food we'd brought – a strange mix, but it tasted delicious. And everywhere was so peaceful outside that none of us stayed awake long.",
                "Mum and I want to try another winter sports trip, maybe snowboarding. But we'll probably end up just as exhausted as we were after this trip!",
            ],
            part3_qs=[
                (
                    11,
                    "Jenna and her mum decided to go cross-country skiing in Sweden because",
                    [
                        ("A", "they wanted a change from mountain skiing holidays."),
                        ("B", "they'd heard the sport would be easier than skiing down hills."),
                        ("C", "they'd met a group of people who wanted to go, too."),
                        ("D", "they found a place there that they were keen to visit."),
                    ],
                    "D",
                ),
                (
                    12,
                    "After their arrival, what did they discover about where they were staying?",
                    [
                        ("A", "It wasn't far from the border with another country."),
                        ("B", "They could get great views of a spectacular natural event."),
                        ("C", "It was at a point where they couldn't use technology."),
                        ("D", "They weren't near local people or their homes."),
                    ],
                    "B",
                ),
                (
                    13,
                    "How did Jenna feel about the long trips through the snow on skis?",
                    [
                        ("A", "surprised she had to carry such a heavy bag"),
                        ("B", "pleased about the weight of the skis she was given"),
                        ("C", "glad that going uphill wasn't as hard as she'd thought"),
                        ("D", "worried the good weather they were having wouldn't last"),
                    ],
                    "A",
                ),
                (
                    14,
                    "Regarding their accommodation, Jenna says everyone",
                    [
                        ("A", "had difficulties getting to sleep there."),
                        ("B", "was unhappy at the quality of the food."),
                        ("C", "had to help out with all the housework."),
                        ("D", "was shocked to hear details of their journey there."),
                    ],
                    "C",
                ),
                (
                    15,
                    "What would Jenna text to a friend about her trip?",
                    [
                        ("A", "One reason we chose this trip was that we thought we'd be among loads of trees, which we love – but that hasn't happened so far."),
                        ("B", "The people in our group were really friendly – but they were all Mum's age and older, really."),
                        ("C", "I'm not used to getting out of bed so early to do things! But it was worth it, as the sunrise was wonderful."),
                        ("D", "Mum and I have agreed that although the trip was great, we might attempt something less tiring on our next winter holiday."),
                    ],
                    "C",
                ),
            ],
            part4_title="The giant piano",
            part4_paragraphs=[
                "A young man in New Zealand recently became famous for making one of the largest pianos ever.",
                "Adrian Mann, who now works as a professional piano builder, started building the piano when he was just 16 years old, and made many of the parts for it himself. The piano is 5.7 metres long and is very heavy. And the keyboard actually has keys that are a metre in length. [16] But despite this difference in size, the instrument can still be played perfectly, thanks to Adrian's hard work.",
                "[17] In fact, the whole thing started when Adrian became interested in the materials used for the wires inside the piano. These create the notes when they're hit.",
                "And he found that if the wires were really long, he could get an amazing sound. From there, he went on to build the whole piano.",
                "The instrument was kept inside a church in his town for some time, before Adrian decided it was time to transfer the huge piano from the church to his workshop. [18] So in the end, the fire service had to come and help take the instrument to its new home.",
                "Since the move, a lot of piano players have visited Adrian to try out the piano. But Adrian says that when they arrive, some people aren't very positive about the piano.",
                "[19] But actually, it always performs brilliantly. They soon discover that the piano can play a wide range of music, just like any normal piano.",
                "There's been so much interest in Adrian's piano that he could probably start making and selling others just like it. [20] So, at the moment, he has no plans to make any more.",
            ],
            part4_bank=[
                ("A", "However, he put a lot of work into his original model."),
                ("B", "It's so big, you could imagine actually lying down inside it!"),
                ("C", "So what gave Adrian the idea to create such a huge piano?"),
                ("D", "They expect that the instrument won't sound very good."),
                ("E", "But things weren't always that simple."),
                ("F", "That's much larger than on a normal-sized piano."),
                ("G", "Most of them were surprised by the wonderful result."),
                ("H", "But he soon found he couldn't move it out on his own."),
            ],
            part4_qs=[
                (16, "Gap [16]: Which sentence fits gap 16?", "F"),
                (17, "Gap [17]: Which sentence fits gap 17?", "C"),
                (18, "Gap [18]: Which sentence fits gap 18?", "H"),
                (19, "Gap [19]: Which sentence fits gap 19?", "D"),
                (20, "Gap [20]: Which sentence fits gap 20?", "A"),
            ],
            part5_title="Clever birds",
            part5_paragraphs=[
                "The wild birds known as ravens are thought to be very clever. In fact, they can solve some quite (21) ____ problems, especially when they're trying to get food. For example, one bird was filmed taking a box of nuts from a bird table and (22) ____ it onto the ground, so that it would break and the bird could eat the nuts inside!",
                "Scientists also (23) ____ that the birds could actually use stones as tools to (24) ____ out simple tasks. So in an experiment, they taught five birds to use a tool to open a box with food inside. The birds soon became very (25) ____ at doing this. So for the next experiment, the birds were given a small (26) ____ of tools to choose from. They always picked the tool that scientists had given them for the first task. And hours later, they could still remember which tool they'd used!",
            ],
            part5_qs=[
                (21, [("A", "expert"), ("B", "complicated"), ("C", "heavy"), ("D", "confused")], "B"),
                (22, [("A", "letting"), ("B", "falling"), ("C", "dropping"), ("D", "leaving")], "C"),
                (23, [("A", "noticed"), ("B", "advised"), ("C", "watched"), ("D", "studied")], "A"),
                (24, [("A", "take"), ("B", "carry"), ("C", "make"), ("D", "check")], "B"),
                (25, [("A", "experienced"), ("B", "intelligent"), ("C", "correct"), ("D", "keen")], "A"),
                (26, [("A", "group"), ("B", "total"), ("C", "amount"), ("D", "number")], "D"),
            ],
            part6_title="My thoughts on how to write — by Sarah Beecham",
            part6_paragraphs=[
                "Welcome to my blog! That's for anyone who's new and has (27) ____ visited this site before! But if you (28) ____ seen some of my blogs, then you'll know I like sharing ideas about creative writing and how to do it.",
                "At the moment, I'm sitting at my desk in my room, (29) ____ I do most of my writing. I love writing stories, but not every day. I'll often update my diary or something, too – and this blog, (30) ____ course! But I have a notebook of things I would like to include in my writing and new words I like the sound of.",
                "But I recently discovered the most important thing is just to (31) ____ going once you've started writing. And (32) ____ doesn't matter how bad your writing is at the beginning, because you can always go back and make improvements. In fact, that's the part I enjoy most!",
            ],
            part6_qs=[
                (27, "Gap (27): anyone who's new and has ____ visited this site before!", ["never", "not"]),
                (28, "Gap (28): But if you ____ seen some of my blogs", ["have"]),
                (29, "Gap (29): at my desk in my room, ____ I do most of my writing.", ["where"]),
                (30, "Gap (30): and this blog, ____ course!", ["of"]),
                (31, "Gap (31): the most important thing is just to ____ going once you've started writing.", ["keep"]),
                (32, "Gap (32): And ____ doesn't matter how bad your writing is at the beginning", ["it"]),
            ],
        ),
    ]

    for paper in papers:
        target = OUT_DIR / f"{paper['slug']}.json"
        target.write_text(json.dumps(paper, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Wrote {target}: {len(paper['parts'])} parts, {len(paper['items'])} items")


if __name__ == "__main__":
    main()
