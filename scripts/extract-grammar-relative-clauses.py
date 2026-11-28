"""Extract and structure G01-G05 Relative Clauses materials into canonical JSON files.

Outputs:
  - content/b1-preliminary/grammar/relative-clauses-learn.json  (G01 pp. 1-4 theory + 5-question checkpoint)
  - content/b1-preliminary/grammar/relative-clauses-bank.json   (G02-G05 64 worksheet prompts + G01 sections I-VI pp. 4-10)
"""

from __future__ import annotations

import json
import re
from pathlib import Path
import pymupdf

GRAMMAR_DIR = Path("data/raw/grammar")
OUT_DIR = Path("content/b1-preliminary/grammar")

# ---------------------------------------------------------------------------
# Reviewed answer keys for G01 Section I (pp. 4) & Section II (p. 5)
# ---------------------------------------------------------------------------

G01_SEC1_A_KEYS: list[list[str]] = [
    ["which", "that"],                 # 1. bank ... was robbed
    ["whose"],                         # 2. boy ... sister
    ["who", "that"],                   # 3. man ... robbed
    ["which", "that"],                 # 4. mask ... made
    ["who", "that"],                   # 5. friend ... waited
    ["who", "that"],                   # 6. woman ... gave
    ["which", "that"],                 # 7. bag ... contained
    ["who", "that"],                   # 8. people ... were
    ["whose"],                         # 9. man ... mobile
    ["whose"],                         # 10. woman ... daughter
    ["which", "that"],                 # 11. car ... robbers escaped in
    ["whose"],                         # 12. robber ... mask
    ["who", "that"],                   # 13. man ... drove
    ["which", "that"],                 # 14. traffic lights ... were red
    ["whose"],                         # 15. police officer ... car
    ["who", "whom", "that"],           # 16. girl ... I danced with
    ["who", "that"],                   # 17. girl ... danced with me
    ["which", "that"],                 # 18. apples ... are lying
    ["which", "that"],                 # 19. apples ... we bought
    ["which", "that"],                 # 20. hotel ... is not far
    ["which", "that"],                 # 21. hotel ... my friend has recommended
    ["which", "that"],                 # 22. museum ... I like
    ["which", "that"],                 # 23. museum ... lies
    ["who", "whom", "that"],           # 24. man ... Barbara visited
    ["who", "that"],                   # 25. man ... lives
]

G01_SEC1_B_KEYS: list[list[str]] = [
    ["where"],  # 1. station ... Emily met James
    ["when"],   # 2. months ... most people go on holiday
    ["why"],    # 3. reason ... so many people learn English
    ["where"],  # 4. church ... Sue and Peter got married
    ["where"],  # 5. town ... Alexander Graham Bell was born
    ["when"],   # 6. day ... children get Christmas presents
    ["why"],    # 7. reason ... Irish people emigrated
    ["where"],  # 8. shop ... you can buy vegetables
    ["when"],   # 9. day ... I arrived
    ["why"],    # 10. reason ... I couldn't sleep
]

G01_SEC2_KEYS: list[list[str]] = [
    ["whose"],                         # 1. author ... book
    ["which", "that"],                 # 2. ingredients ... are needed
    ["whose"],                         # 3. The children, ... parents
    ["who", "whom", "that"],           # 4. girl ... we met
    ["which"],                         # 5. town in ... my parents (after prep -> which only)
    ["who", "whom"],                   # 6. My mother, ... everyone admires (non-defining -> no that)
    ["which", "that"],                 # 7. old building ... is in front
    ["which", "that"],                 # 8. hotel ... my friend has recommended
    ["who", "that"],                   # 9. man ... came here
    ["who"],                           # 10. Her grandfather, ... is 75 (non-defining subject -> who)
    ["who", "that"],                   # 11. friend ... waited
    ["whose"],                         # 12. man ... mobile
    ["which", "that"],                 # 13. car ... robbers escaped in
    ["whose"],                         # 14. woman ... daughter
    ["who", "that"],                   # 15. postman ... works
    ["whose"],                         # 16. family ... car
    ["who", "that"],                   # 17. cowboy ... is wearing
    ["which", "that"],                 # 18. big car ... carries
    ["whose"],                         # 19. volunteers, ... enthusiasm
    ["who", "that"],                   # 20. Children ... like music
    ["who", "that"],                   # 21. engineers ... designed
    ["who", "that"],                   # 22. girl ... recited
    ["whose"],                         # 23. townspeople, ... pride
    ["which"],                         # 24. The Pacific Ocean, ... might have been (non-defining -> which)
    ["which"],                         # 25. newspaper to ... we subscribe (after prep -> which)
]

# ---------------------------------------------------------------------------
# Reviewed model answers for G01 Sections III-VI (self-check)
# ---------------------------------------------------------------------------

G01_SEC3_MODELS: list[list[str]] = [
    ["I gave you a book which had many pictures.", "I gave you a book that had many pictures."],
    ["I am reading a book which is very interesting at the moment.", "I am reading a book that is very interesting at the moment."],
    ["You live in a town which is very old.", "You live in a town that is very old."],
    ["The sweets which I bought yesterday are delicious.", "The sweets that I bought yesterday are delicious.", "The sweets I bought yesterday are delicious."],
    ["The football match which my friend played in was very exciting.", "The football match in which my friend played was very exciting.", "The football match my friend played in was very exciting."],
    ["The letter which I posted three days ago hasn't arrived yet.", "The letter that I posted three days ago hasn't arrived yet.", "The letter I posted three days ago hasn't arrived yet."],
    ["He lives in a house which is not very big.", "He lives in a house that is not very big."],
    ["Do you like the song which they are playing on the radio?", "Do you like the song that they are playing on the radio?", "They are playing a song which you like on the radio?"],
    ["Did you see the beautiful shirt which Jane wore yesterday?", "Did you see the beautiful shirt that Jane wore yesterday?", "Did you see the beautiful shirt Jane wore yesterday?"],
    ["Sue is going out with a boy whom I don't like.", "Sue is going out with a boy who I don't like.", "Sue is going out with a boy I don't like."],
    ["Samuel Johnson, who was born in 1709, was the son of a bookseller.", "Samuel Johnson, who was the son of a bookseller, was born in 1709."],
    ["In 1728, he went to Oxford, where he studied at Pembroke College.", "In 1728, he went to Oxford, in which he studied at Pembroke College."],
    ["Johnson, who was too poor to pay the fees, had to leave Oxford without a degree."],
    ["In 1737, Johnson moved to London, where he wrote poetry, essays and biographies."],
    ["In 1746, Johnson started to write his dictionary, which took him nine years to complete."],
]

G01_SEC4_MODELS: list[list[str]] = [
    ["She is the most intelligent woman that I've ever met.", "She is the most intelligent woman I've ever met."],
    ["This doctor, whom you visited yesterday, is famous.", "This doctor, who you visited yesterday, is famous."],
    ["These children, whom she is taking care of, are orphans.", "These children, of whom she is taking care, are orphans."],
    ["The two young men whom you are acquainted with are not good persons.", "The two young men with whom you are acquainted are not good persons."],
    ["My father, whom you met this morning, goes swimming every day.", "My father, who you met this morning, goes swimming every day."],
    ["The man whom I respect most is my father.", "The man that I respect most is my father.", "The man I respect most is my father."],
    ["The man whose opinion I respect most is my father."],
    ["Mary and Margaret, whom you met yesterday, are twins.", "Mary and Margaret, who you met yesterday, are twins."],
    ["I'll introduce you to the man whose support is necessary for your project."],
    ["The middle-aged man to whom my father is talking is the director.", "The middle-aged man whom my father is talking to is the director."],
    ["The boy whom you make fun of is my cousin.", "The boy you make fun of is my cousin."],
    ["The student who sits next to me is from China.", "The student that sits next to me is from China."],
    ["I thanked the woman who had helped me.", "I thanked the woman that had helped me."],
    ["The professor whose course I am taking is excellent."],
    ["Mr. Smith, whom I had come to see, said he was too busy to speak to me."],
    ["I saw a lot of people and horses that went to market."],
    ["Tom has three sisters, all of whom are married."],
    ["I recently went back to Paris, which is still as beautiful as a pearl."],
    ["I recently went back to Paris, where I was born nearly 50 years ago.", "I recently went back to Paris, in which I was born nearly 50 years ago."],
    ["Do you know the music which is being played on the radio?", "Do you know the music that is being played on the radio?"],
    ["The first boy who knows the truth has just moved.", "The first boy that knows the truth has just moved."],
    ["I don't remember the man whom you said you met at the canteen last week.", "I don't remember the man you said you met at the canteen last week."],
    ["The only thing that makes me worried is how to go home."],
    ["The most beautiful girl, whose long hair I like very much, lives in the city."],
    ["He was Tom, whom I met at the bar yesterday.", "He was Tom, who I met at the bar yesterday."],
    ["The children often go swimming on Sundays, when they have much free time."],
    ["They are looking for the man and his dog that have lost their way in the forest."],
    ["The tree which stands near the gate of my house has lovely flowers.", "The tree that stands near the gate of my house has lovely flowers."],
    ["My wife, to whom you were speaking, wants you to come to dinner.", "My wife, whom you were speaking to, wants you to come to dinner."],
    ["The last man whom I want to talk to at once has just returned from the farm.", "The last man who has just returned from the farm is the one I want to talk to at once."],
    ["The students whose reports are very valuable will be awarded the present."],
    ["The book which I was reading yesterday was a lovely story.", "The book that I was reading yesterday was a lovely story.", "The book I was reading yesterday was a lovely story."],
    ["The botanist will never forget the day when he found a strange plant.", "The botanist will never forget the day on which he found a strange plant."],
    ["Someone who looked for you three hours ago is phoning you.", "Someone that looked for you three hours ago is phoning you."],
    ["The man whose daughter is fond of dancing works for my father's company."],
]

G01_SEC5_MODELS: list[list[str]] = [
    ["This is a rare opportunity of which you should take advantage to get a better job."],
    ["The boy of whom you made fun is my cousin."],
    ["This matter, to which you should pay attention, is of great importance.", "This matter to which you should pay attention is of great importance."],
    ["The woman to whom you gave place on the bus lives next door to me."],
    ["The examination, in which I was successful, lasted two days.", "The examination in which I was successful lasted two days."],
    ["This is the result of our work, with which I'm pleased.", "This is the result of our work with which I'm pleased."],
    ["There is a No parking sign of which I do not take notice."],
    ["Mr. Brown is the man to whom I am responsible for my work."],
    ["Do you see my pen, with which I have just written the lesson?", "Do you see the pen with which I have just written the lesson?"],
    ["We are crossing the meadow over which we flew kites in our childhood."],
]

G01_SEC6_MODELS: list[list[str]] = [
    ["Do you know the woman coming towards us?"],
    ["I come from a city located in the southern part of the country."],
    ["The children attending that school receive a good education."],
    ["The fence surrounding our house is made of wood."],
    ["Be sure to follow the instructions given at the top of the page."],
    ["They live in the house built in 1890."],
    ["The papers on the table belong to Patricia."],
    ["The man talking to the policeman is my uncle."],
    ["The number of students counted is quite high."],
    ["George is the man chosen to represent the committee at the convention."],
    ["The man standing there is a clown."],
    ["The envelope lying on the table has no stamp on it."],
    ["Benzene, discovered by Faraday, became the starting point in the manufacture of many dyes, perfumes and explosives."],
    ["My grandmother, old and sick, never goes out of the house."],
    ["The students don't know how to do exercises given by the teacher yesterday."],
    ["The diagrams made by young Faraday were sent to Sir Humphry Davy at the end of 1812."],
    ["The gentleman living next door to me is a well-known orator."],
    ["All the astronauts orbiting the earth in space capsules are weightless."],
    ["All students not handing in their papers will fail in the exam."],
    ["I saw many houses destroyed by the storm."],
]


def clean_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def extract_g01_numbered_prompts(doc: pymupdf.Document) -> dict[str, list[dict[str, object]]]:
    """Extract numbered items from G01 pp. 4-10 grouped by section key."""
    sections: dict[str, list[dict[str, object]]] = {
        "I.A": [],
        "I.B": [],
        "II": [],
        "III": [],
        "IV": [],
        "V": [],
        "VI": [],
    }
    current_section: str | None = None
    current_item: dict[str, object] | None = None
    in_exercises = False

    def flush() -> None:
        nonlocal current_item
        if current_item and current_section:
            current_item["stem"] = clean_ws(str(current_item["stem"]))
            sections[current_section].append(current_item)
            current_item = None

    for page_num in range(4, 11):
        lines = doc[page_num - 1].get_text("text").splitlines()
        for raw_line in lines:
            s = clean_ws(raw_line)
            if not s or set(s) <= {"_"}:
                continue
            if not in_exercises:
                if s.startswith("BÀI TẬP"):
                    in_exercises = True
                continue

            if s.startswith("I.") or s == "I.":
                flush()
                current_section = "I.A"
                continue
            if s.startswith("A. who"):
                current_section = "I.A"
                continue
            if s.startswith("B. when"):
                flush()
                current_section = "I.B"
                continue
            if s == "II." or s.startswith("II. "):
                flush()
                current_section = "II"
                continue
            if s == "III." or s.startswith("III. "):
                flush()
                current_section = "III"
                continue
            if s == "IV." or s.startswith("IV. "):
                flush()
                current_section = "IV"
                continue
            if s == "V." or s.startswith("V. "):
                flush()
                current_section = "V"
                continue
            if s == "VI." or s.startswith("VI. "):
                flush()
                current_section = "VI"
                continue

            if current_section is None:
                continue

            # Skip section instruction lines that appear before #1
            if (
                current_item is None
                and not re.match(r"^\d+\.", s)
                and any(
                    s.startswith(prefix)
                    for prefix in (
                        "Fill in the blanks",
                        "Combine each",
                        "Use a relative",
                        "Use reduced",
                        "who –",
                        "when –",
                    )
                )
            ):
                continue

            m = re.match(r"^(\d+)\.\s*(.+)$", s)
            if m:
                flush()
                current_item = {
                    "page": page_num,
                    "num": int(m.group(1)),
                    "stem": m.group(2),
                }
            elif current_item is not None:
                # Continuation of multi-line prompt
                if s.startswith("dyes,") or s.startswith("century.") or s.startswith("new town hall.") or s.startswith("largest ocean."):
                    current_item["stem"] = f"{current_item['stem']} {s}"
                elif current_section in ("I.A", "I.B", "II", "III", "IV", "V", "VI"):
                    # Ignore stray section subtitle lines
                    if not s.startswith("("):
                        current_item["stem"] = f"{current_item['stem']} {s}"

    flush()
    return sections


def expand_worksheet_answers(raw_answer: str) -> list[str]:
    """Expand Perfect English Grammar printed answers into valid sentence variants.

    Examples:
      'She worked for a man who / that used to be an athlete.'
        -> ['She worked for a man who used to be an athlete.',
            'She worked for a man that used to be an athlete.']
      'We ate the fruit (which / that) I bought.'
        -> ['We ate the fruit which I bought.',
            'We ate the fruit that I bought.',
            'We ate the fruit I bought.']
    """
    ans = clean_ws(raw_answer)
    # Normalize missing space before '(' like 'computer(which'
    ans = re.sub(r"([a-zA-Z])\(", r"\1 (", ans)

    variants: set[str] = set()

    if "(who / that)" in ans:
        variants.add(clean_ws(ans.replace("(who / that)", "who")))
        variants.add(clean_ws(ans.replace("(who / that)", "whom")))
        variants.add(clean_ws(ans.replace("(who / that)", "that")))
        variants.add(clean_ws(ans.replace("(who / that)", "")))
    elif "(which / that)" in ans:
        variants.add(clean_ws(ans.replace("(which / that)", "which")))
        variants.add(clean_ws(ans.replace("(which / that)", "that")))
        variants.add(clean_ws(ans.replace("(which / that)", "")))
    elif "who / that" in ans:
        variants.add(clean_ws(ans.replace("who / that", "who")))
        variants.add(clean_ws(ans.replace("who / that", "that")))
    elif "which / that" in ans:
        variants.add(clean_ws(ans.replace("which / that", "which")))
        variants.add(clean_ws(ans.replace("which / that", "that")))
    else:
        variants.add(ans)

    return sorted(variants)


def extract_worksheet(pdf_path: Path, source_id: str) -> tuple[str, list[dict[str, object]]]:
    doc = pymupdf.open(pdf_path)
    prompt_lines: list[tuple[int, str]] = []
    answer_lines: list[str] = []

    for p in range(len(doc)):
        target = answer_lines if p == 2 else prompt_lines
        for block in doc[p].get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                parts = []
                for span in line.get("spans", []):
                    t = span["text"]
                    if not t:
                        continue
                    is_italic = bool(span["flags"] & 2) or ("Italic" in span.get("font", ""))
                    if is_italic and t.strip():
                        lead = " " if t.startswith(" ") else ""
                        trail = " " if t.endswith(" ") else ""
                        parts.append(f"{lead}*{t.strip()}*{trail}")
                    else:
                        parts.append(t)
                s = clean_ws("".join(parts))
                if not s or s.startswith("©") or s.startswith("May be freely") or set(s) <= {"_"}:
                    continue
                if p == 2:
                    target.append(s)
                else:
                    target.append((p + 1, s))

    instructions_parts: list[str] = []
    prompts: list[dict[str, object]] = []
    for page_num, line in prompt_lines:
        if line == "www.perfect-english-grammar.com" or line.startswith("Defining Relative Clauses Exercise"):
            continue
        m = re.match(r"^(\d+)\.\s*(.+)$", line)
        if m:
            prompts.append({"page": page_num, "num": int(m.group(1)), "sentence": m.group(2)})
        elif not prompts:
            instructions_parts.append(line)

    answers: dict[int, str] = {}
    for line in answer_lines:
        if line == "Answers:":
            continue
        m = re.match(r"^(\d+)\.\s*(.+)$", line)
        if m:
            answers[int(m.group(1))] = m.group(2)

    if len(prompts) != 16 or len(answers) != 16:
        raise ValueError(f"{source_id}: expected 16 prompts and 16 answers, got {len(prompts)} / {len(answers)}")

    combined: list[dict[str, object]] = []
    for prompt in prompts:
        num = int(prompt["num"])
        raw_sentence = str(prompt["sentence"])
        # Collapse adjacent italic spans like '*word* *next*' -> '*word next*'
        raw_sentence = re.sub(r"\*\s+\*", " ", raw_sentence)
        if "*" not in raw_sentence:
            raise ValueError(f"{source_id} Q{num} missing italic span: {raw_sentence}")
        combined.append(
            {
                "sourceId": source_id,
                "page": prompt["page"],
                "num": num,
                "sourceSentence": raw_sentence,
                "acceptedAnswers": expand_worksheet_answers(answers[num]),
            }
        )

    return clean_ws(" ".join(instructions_parts)), combined


def build_learn_json() -> dict[str, object]:
    parts = [
        {
            "partKey": "part-1-definition",
            "position": 1,
            "title": "I. Định nghĩa & Cấu trúc câu (Definition & Structure)",
            "instructions": "Đọc kỹ khái niệm mệnh đề quan hệ và hai vị trí đứng sau chủ ngữ / tân ngữ.",
            "stimulus": {"kind": "theory", "summary": "Mệnh đề quan hệ bổ nghĩa cho danh từ hoặc đại từ đứng trước nó (G01 p. 1)."},
        },
        {
            "partKey": "part-2-pronouns-adverbs",
            "position": 2,
            "title": "II. Đại từ quan hệ, Trạng từ quan hệ & Lưu ý (pp. 1–2)",
            "instructions": "Nắm vững cách dùng who, whom, which, whose, that và where, when, why cùng 6 quy tắc lưu ý.",
            "stimulus": {"kind": "theory", "summary": "Bảng đại từ/trạng từ quan hệ và các ngoại lệ quan trọng (G01 pp. 1–2)."},
        },
        {
            "partKey": "part-3-types",
            "position": 3,
            "title": "III. Mệnh đề xác định & Không xác định (p. 3)",
            "instructions": "Phân biệt mệnh đề quan hệ xác định (defining) và không xác định (non-defining).",
            "stimulus": {"kind": "theory", "summary": "Cách nhận biết và quy tắc dấu phẩy / cấm dùng 'that' (G01 p. 3)."},
        },
        {
            "partKey": "part-4-reduction",
            "position": 4,
            "title": "IV. Rút gọn mệnh đề quan hệ (pp. 3–4)",
            "instructions": "Học cách lược bỏ đại từ tân ngữ và rút gọn chủ ngữ bằng V-ing, V3/ed, và to-Verb.",
            "stimulus": {"kind": "theory", "summary": "4 cách rút gọn mệnh đề quan hệ (G01 pp. 3–4)."},
        },
        {
            "partKey": "part-5-checkpoint",
            "position": 5,
            "title": "Checkpoint: Kiểm tra nhanh (5 câu)",
            "instructions": "Hoàn thành 5 câu hỏi ngắn để củng cố kiến thức, hoặc mở thẳng ngân hàng bài tập đầy đủ.",
            "stimulus": {"kind": "none"},
        },
    ]

    items: list[dict[str, object]] = [
        {
            "stableKey": "learn-def-1",
            "partKey": "part-1-definition",
            "position": 1,
            "itemKind": "theory_block",
            "content": {
                "kind": "theory_block",
                "heading": "I. Định nghĩa & Hai cấu trúc chính",
                "body": (
                    "Mệnh đề quan hệ (Relative clause) là mệnh đề phụ dùng để nối với mệnh đề chính thông qua các đại từ quan hệ hoặc trạng từ quan hệ.\n"
                    "Mệnh đề quan hệ thường đứng sau các đại từ, danh từ nhằm bổ nghĩa và giải thích rõ hơn cho danh từ, đại từ đó.\n\n"
                    "• Cấu trúc câu với mệnh đề quan hệ đứng sau chủ ngữ:\n"
                    "  S + (Đại từ quan hệ + S + V + O) + V + O\n"
                    "  S + (Đại từ quan hệ + V + O) + V + O\n\n"
                    "• Cấu trúc câu với mệnh đề quan hệ đứng sau tân ngữ:\n"
                    "  S + V + O + (Đại từ quan hệ + S + V + O)\n"
                    "  S + V + O + (Đại từ quan hệ + V + O)"
                ),
                "examples": [
                    "The girl whom you are talking to is my sister. ([whom you are talking to] bổ nghĩa cho Chủ ngữ)",
                    "The man who is working so hard is my boss. ([who is working so hard] bổ nghĩa cho Chủ ngữ 'The man')",
                    "I really like the dress which my friend gave me for my 18th birthday. ([which my friend gave me...] bổ nghĩa cho Tân ngữ 'the dress')",
                    "Today my teacher gave me a notebook which has lots of exercises to do. ([which has lots of exercises to do] bổ nghĩa cho Tân ngữ 'a notebook')",
                ],
            },
            "sourceRef": {"sourceId": "G01", "page": 1},
        },
        {
            "stableKey": "learn-pronouns-1",
            "partKey": "part-2-pronouns-adverbs",
            "position": 2,
            "itemKind": "theory_block",
            "content": {
                "kind": "theory_block",
                "heading": "II.1. Đại từ quan hệ (WHO – WHOM – WHICH – WHOSE – THAT)",
                "body": "Bảng tổng hợp chức năng và đối tượng thay thế của 5 đại từ quan hệ cơ bản.",
                "table": {
                    "headers": ["Đại từ", "Chức năng & Đối tượng", "Ví dụ"],
                    "rows": [
                        ["WHO", "Làm chủ ngữ, tân ngữ, thay từ chỉ người", "I told you about the woman who lives next door."],
                        ["WHOM", "Làm tân ngữ, thay từ chỉ người", "The girl whom you saw yesterday is my girlfriend."],
                        ["WHICH", "Làm chủ ngữ, tân ngữ, thay từ chỉ vật", "This is the movie which I watch the most."],
                        ["WHOSE", "Chỉ sự sở hữu của người và vật, thay tính từ sở hữu", "Do you know the boy whose mother is a nurse?"],
                        ["THAT", "Làm chủ ngữ, tân ngữ, thay từ chỉ người, vật", "I don’t like kids that talk a lot in the class."],
                    ],
                },
            },
            "sourceRef": {"sourceId": "G01", "page": 1},
        },
        {
            "stableKey": "learn-adverbs-2",
            "partKey": "part-2-pronouns-adverbs",
            "position": 3,
            "itemKind": "theory_block",
            "content": {
                "kind": "theory_block",
                "heading": "II.2. Trạng từ quan hệ (WHERE – WHEN – WHY)",
                "body": "Dùng trạng từ quan hệ để thay thế cho cụm trạng từ chỉ nơi chốn, thời gian, hoặc lý do.",
                "table": {
                    "headers": ["Trạng từ", "Cách dùng", "Ví dụ"],
                    "rows": [
                        ["WHERE", "Thay cho từ chỉ nơi chốn ('there'); Where = (at / in / on) which", "The hotel where we stayed wasn’t very clean. (= The hotel at which we stayed...)"],
                        ["WHEN", "Thay cho từ chỉ thời gian; When = (at / in / on) which", "Do you still remember the day when we first met? (= ...the day on which we first met?)"],
                        ["WHY", "Dùng cho mệnh đề chỉ lý do, thay cho 'for that reason' / 'for the reason'", "I don’t know the reason why you didn’t go to school."],
                    ],
                },
            },
            "sourceRef": {"sourceId": "G01", "page": 2},
        },
        {
            "stableKey": "learn-notes-3",
            "partKey": "part-2-pronouns-adverbs",
            "position": 4,
            "itemKind": "theory_block",
            "content": {
                "kind": "theory_block",
                "heading": "* LƯU Ý QUAN TRỌNG (6 quy tắc & ngoại lệ)",
                "body": (
                    "1. Giới từ trong mệnh đề quan hệ có thể đặt trước hoặc sau mệnh đề quan hệ (chỉ áp dụng với whom và which).\n"
                    "2. Có thể dùng which (sau dấu phẩy) thay cho cả mệnh đề đứng trước.\n"
                    "3. Ở vị trí túc từ, whom có thể được thay bằng who.\n"
                    "4. Trong mệnh đề quan hệ xác định, chúng ta có thể lược bỏ các đại từ quan hệ làm túc từ: whom, which, who, that.\n"
                    "5. Các cụm từ chỉ số lượng some of, both of, all of, neither of, many of, none of… có thể dùng trước whom, which và whose.\n"
                    "6. KHÔNG dùng THAT, WHO sau giới từ."
                ),
                "examples": [
                    "Mr. Brown, with whom we studied last year, is a nice teacher. / Mr. Brown, whom we studied with last year, is a nice teacher.",
                    "She can’t come to my birthday party, which makes me sad.",
                    "I’d like to talk to the man whom / who I met at your birthday party.",
                    "The book (which) you lent me was very interesting.",
                    "Daisy has three brothers, all of whom are teachers. / She tried on three dresses, none of which fitted her.",
                    "The house in which I was born is for sale. (KHÔNG dùng 'in that' hay 'in who').",
                ],
                "callout": "Quy tắc vàng: Không dùng 'that' hoặc 'who' ngay sau giới từ; luôn dùng 'which' (vật) hoặc 'whom' (người).",
            },
            "sourceRef": {"sourceId": "G01", "page": 2},
        },
        {
            "stableKey": "learn-types-4",
            "partKey": "part-3-types",
            "position": 5,
            "itemKind": "theory_block",
            "content": {
                "kind": "theory_block",
                "heading": "III. Phân biệt Mệnh đề Xác định & Không xác định",
                "body": (
                    "1. Mệnh đề quan hệ xác định (Defining): dùng để xác định danh từ đứng trước, đem đến ý nghĩa cần thiết cho câu. Nếu thiếu nó thì câu không đủ nghĩa.\n"
                    "2. Mệnh đề quan hệ không xác định (Non-defining): cung cấp thêm thông tin về người/vật. Không có nó câu vẫn đủ nghĩa. KHÔNG được dùng 'THAT' và phải ngăn với mệnh đề chính bằng dấu phẩy (,).\n\n"
                    "* Dấu hiệu nhận biết mệnh đề quan hệ không xác định (cần dùng dấu phẩy):\n"
                    "• This / that / these / those + N\n"
                    "• Tính từ sở hữu + N (my, his, her, their...)\n"
                    "• Tên riêng (Mr. Pike, Paris, London...)"
                ),
                "examples": [
                    "Xác định: The man who keeps the school library is Mr. Green.",
                    "Không xác định: That man, whom you saw yesterday, is Mr. Pike.",
                ],
                "callout": "Mệnh đề có dấu phẩy (không xác định) KHÔNG BAO GIỜ dùng 'that' và không lược bỏ đại từ quan hệ.",
            },
            "sourceRef": {"sourceId": "G01", "page": 3},
        },
        {
            "stableKey": "learn-reduction-obj",
            "partKey": "part-4-reduction",
            "position": 6,
            "itemKind": "theory_block",
            "content": {
                "kind": "theory_block",
                "heading": "IV.1. Rút gọn khi đại từ quan hệ làm tân ngữ",
                "body": (
                    "- Lược bỏ đại từ quan hệ (who, whom, which, that).\n"
                    "- Nếu có giới từ đứng trước đại từ quan hệ thì đảo giới từ ra cuối mệnh đề."
                ),
                "examples": [
                    "It is the best movie that my friend has ever seen. → It is the best movie my friend has ever seen.",
                    "There is a table on which we can put our bags. → There is a table we can put our bags on.",
                ],
            },
            "sourceRef": {"sourceId": "G01", "page": 3},
        },
        {
            "stableKey": "learn-reduction-subj",
            "partKey": "part-4-reduction",
            "position": 7,
            "itemKind": "theory_block",
            "content": {
                "kind": "theory_block",
                "heading": "IV.2. Rút gọn khi đại từ quan hệ làm chủ ngữ (V-ing / V3-ed / to-Verb)",
                "body": (
                    "a) Rút gọn bằng V-ing: lược bỏ đại từ quan hệ; nếu mệnh đề mang nghĩa chủ động thì dùng V-ing.\n"
                    "b) Rút gọn bằng V3/ed: lược bỏ đại từ quan hệ; nếu mệnh đề mang nghĩa bị động thì rút thành quá khứ phân từ (V3/ed).\n"
                    "c) Rút gọn bằng to-Verb: lược bỏ đại từ quan hệ; nếu trước danh từ có 'the first, the second, the last, the only' hoặc so sánh nhất thì rút thành cụm To-infinitive."
                ),
                "examples": [
                    "Chủ động (V-ing): The man who talked with you is my father. → The man talking with you is my father.",
                    "Bị động (V3/ed): The book which was bought by my mother is interesting. → The book bought by my mother is interesting.",
                    "To-infinitive: John was the last person that got the news. → John was the last person to get the news.",
                ],
                "callout": "Nhớ kiểm tra nghĩa chủ động (V-ing) vs bị động (V3/ed), và các từ đứng đầu thứ tự (the first/last/only/so sánh nhất → to-Verb).",
            },
            "sourceRef": {"sourceId": "G01", "page": 4},
        },
    ]

    checkpoint_questions = [
        {
            "stableKey": "cp-q1",
            "partKey": "part-5-checkpoint",
            "position": 8,
            "itemKind": "question",
            "content": {
                "kind": "single_choice",
                "stem": "Choose the correct relative pronoun: A police officer ____ car was parked nearby helped us.",
                "options": [
                    {"id": "opt-a", "label": "A", "text": "who"},
                    {"id": "opt-b", "label": "B", "text": "whose"},
                    {"id": "opt-c", "label": "C", "text": "whom"},
                ],
            },
            "sourceRef": {"sourceId": "G01", "page": 1},
            "answerKey": {
                "answer": {"correctOptionId": "opt-b", "explanation": "'whose' shows possession before a noun ('whose car')."},
                "scoringConfig": {"mode": "exact_option"},
            },
        },
        {
            "stableKey": "cp-q2",
            "partKey": "part-5-checkpoint",
            "position": 9,
            "itemKind": "question",
            "content": {
                "kind": "single_choice",
                "stem": "Which sentence is correct after a preposition?",
                "options": [
                    {"id": "opt-a", "label": "A", "text": "The town in that my parents live is peaceful."},
                    {"id": "opt-b", "label": "B", "text": "The town in which my parents live is peaceful."},
                    {"id": "opt-c", "label": "C", "text": "The town in where my parents live is peaceful."},
                ],
            },
            "sourceRef": {"sourceId": "G01", "page": 2},
            "answerKey": {
                "answer": {"correctOptionId": "opt-b", "explanation": "Never use 'that' after a preposition; use 'in which' (or 'where' without 'in')."},
                "scoringConfig": {"mode": "exact_option"},
            },
        },
        {
            "stableKey": "cp-q3",
            "partKey": "part-5-checkpoint",
            "position": 10,
            "itemKind": "question",
            "content": {
                "kind": "single_choice",
                "stem": "Complete the non-defining clause: My grandfather, ____ is 75, walks every morning.",
                "options": [
                    {"id": "opt-a", "label": "A", "text": "who"},
                    {"id": "opt-b", "label": "B", "text": "that"},
                    {"id": "opt-c", "label": "C", "text": "which"},
                ],
            },
            "sourceRef": {"sourceId": "G01", "page": 3},
            "answerKey": {
                "answer": {"correctOptionId": "opt-a", "explanation": "Non-defining clauses (with commas) cannot use 'that'."},
                "scoringConfig": {"mode": "exact_option"},
            },
        },
        {
            "stableKey": "cp-q4",
            "partKey": "part-5-checkpoint",
            "position": 11,
            "itemKind": "question",
            "content": {
                "kind": "single_choice",
                "stem": "Choose the correct reduced relative clause: John was the last person ____ the news.",
                "options": [
                    {"id": "opt-a", "label": "A", "text": "getting"},
                    {"id": "opt-b", "label": "B", "text": "got"},
                    {"id": "opt-c", "label": "C", "text": "to get"},
                ],
            },
            "sourceRef": {"sourceId": "G01", "page": 4},
            "answerKey": {
                "answer": {"correctOptionId": "opt-c", "explanation": "After 'the last person' (ordinal/superlative), reduce using a to-infinitive ('to get')."},
                "scoringConfig": {"mode": "exact_option"},
            },
        },
        {
            "stableKey": "cp-q5",
            "partKey": "part-5-checkpoint",
            "position": 12,
            "itemKind": "question",
            "content": {
                "kind": "short_text",
                "stem": "Fill in one relative adverb: This is the station ____ Emily met James.",
                "placeholder": "Type one word...",
                "maxWords": 1,
            },
            "sourceRef": {"sourceId": "G01", "page": 4},
            "answerKey": {
                "answer": {"acceptedAnswers": ["where"], "explanation": "'station' is a place where an action happened ('at which' -> 'where')."},
                "scoringConfig": {
                    "mode": "normalized_text",
                    "ignoreCase": True,
                    "ignorePunctuation": True,
                    "trimWhitespace": True,
                },
            },
        },
    ]

    return {
        "courseSlug": "b1-preliminary",
        "skillCode": "GRAMMAR",
        "exerciseType": "grammar_lesson",
        "slug": "relative-clauses-learn",
        "title": "Relative Clauses — Learn",
        "instructions": "Đọc toàn bộ phần lý thuyết mệnh đề quan hệ theo thứ tự, sau đó làm 5 câu kiểm tra nhanh hoặc mở thẳng ngân hàng bài tập.",
        "difficulty": "B1",
        "contentVersion": "1.0.0",
        "settings": {"linkedBankSlug": "relative-clauses-bank"},
        "source": {
            "provider": "grammar-relative-clauses-g01",
            "sourceUrl": None,
            "permissionStatus": "permission-granted",
            "attribution": "Supplied Relative Clauses theory and exercises (G01)",
        },
        "parts": parts,
        "items": items + checkpoint_questions,
    }


def build_bank_json() -> dict[str, object]:
    g01_doc = pymupdf.open(GRAMMAR_DIR / "Theory - Relative Clause.pdf")
    g01_sections = extract_g01_numbered_prompts(g01_doc)

    # Validate G01 section counts
    expected_counts = {"I.A": 25, "I.B": 10, "II": 25, "III": 15, "IV": 35, "V": 10, "VI": 20}
    for sec, count in expected_counts.items():
        if len(g01_sections[sec]) != count:
            raise ValueError(f"G01 section {sec}: expected {count} prompts, got {len(g01_sections[sec])}")

    parts: list[dict[str, object]] = []
    items: list[dict[str, object]] = []
    global_pos = 1

    # 1. Worksheets G02-G05 (16 items each = 64)
    worksheet_specs = [
        ("G02", "Exercise - Relative Clause 1.pdf", "worksheet-1", "Worksheet 1: Subject Pronouns (Q1–16)"),
        ("G03", "Exercise - Relative Clause 2.pdf", "worksheet-2", "Worksheet 2: Object Pronouns (Q1–16)"),
        ("G04", "Exercise - Relative Clause 3.pdf", "worksheet-3", "Worksheet 3: Mixed Subject & Object (Q1–16)"),
        ("G05", "Exercise - Relative Clause 4.pdf", "worksheet-4", "Worksheet 4: Mixed Subject & Object (Q1–16)"),
    ]

    for idx, (source_id, filename, part_key, title) in enumerate(worksheet_specs, start=1):
        instr, prompts = extract_worksheet(GRAMMAR_DIR / filename, source_id)
        parts.append(
            {
                "partKey": part_key,
                "position": idx,
                "title": title,
                "instructions": instr,
                "stimulus": {"kind": "none"},
                "metadata": {"sourceId": source_id, "autoGraded": True},
            }
        )
        for p in prompts:
            items.append(
                {
                    "stableKey": f"{part_key}-q{p['num']:02d}",
                    "partKey": part_key,
                    "position": global_pos,
                    "itemKind": "question",
                    "content": {
                        "kind": "short_text",
                        "stem": f"Combine into one sentence ({source_id} #{p['num']}):",
                        "sourceSentence": str(p["sourceSentence"]),
                        "placeholder": "Write the combined sentence...",
                    },
                    "sourceRef": {
                        "sourceId": source_id,
                        "page": int(p["page"]),  # type: ignore[arg-type]
                        "questionNumber": int(p["num"]),  # type: ignore[arg-type]
                    },
                    "answerKey": {
                        "answer": {
                            "acceptedAnswers": p["acceptedAnswers"],
                            "explanation": "Both 'who/which' and 'that' are accepted where defining; object pronouns may also be omitted.",
                        },
                        "scoringConfig": {
                            "mode": "normalized_text",
                            "ignoreCase": True,
                            "ignorePunctuation": True,
                            "trimWhitespace": True,
                        },
                    },
                }
            )
            global_pos += 1

    # 2. G01 Section I (A + B = 35 auto-graded fill-ins)
    parts.append(
        {
            "partKey": "g01-section-1",
            "position": 5,
            "title": "G01 Section I: Fill in Relative Pronouns & Adverbs (35 items)",
            "instructions": "Part A: fill in who, which, whom, whose, or that. Part B: fill in when, where, or why.",
            "stimulus": {"kind": "none"},
            "metadata": {"sourceId": "G01", "section": "I", "autoGraded": True},
        }
    )
    for sub_label, entries, keys in [
        ("A", g01_sections["I.A"], G01_SEC1_A_KEYS),
        ("B", g01_sections["I.B"], G01_SEC1_B_KEYS),
    ]:
        for entry, accepted in zip(entries, keys):
            stem_clean = re.sub(r"\.{4,}", " ____ ", str(entry["stem"]))
            items.append(
                {
                    "stableKey": f"g01-s1{sub_label.lower()}-q{entry['num']:02d}",
                    "partKey": "g01-section-1",
                    "position": global_pos,
                    "itemKind": "question",
                    "content": {
                        "kind": "short_text",
                        "stem": f"[{sub_label}.{entry['num']}] {clean_ws(stem_clean)}",
                        "placeholder": "Type one relative word...",
                        "maxWords": 1,
                    },
                    "sourceRef": {
                        "sourceId": "G01",
                        "page": int(entry["page"]),  # type: ignore[arg-type]
                        "questionNumber": f"{sub_label}.{entry['num']}",
                    },
                    "answerKey": {
                        "answer": {"acceptedAnswers": accepted},
                        "scoringConfig": {
                            "mode": "normalized_text",
                            "ignoreCase": True,
                            "ignorePunctuation": True,
                            "trimWhitespace": True,
                        },
                    },
                }
            )
            global_pos += 1

    # 3. G01 Section II (25 auto-graded fill-ins)
    parts.append(
        {
            "partKey": "g01-section-2",
            "position": 6,
            "title": "G01 Section II: Fill in the Blanks with Relative Pronoun (25 items)",
            "instructions": "Fill in the correct relative pronoun. Watch for commas (no 'that') and prepositions.",
            "stimulus": {"kind": "none"},
            "metadata": {"sourceId": "G01", "section": "II", "autoGraded": True},
        }
    )
    for entry, accepted in zip(g01_sections["II"], G01_SEC2_KEYS):
        stem_clean = re.sub(r"_{3,}", " ____ ", str(entry["stem"]))
        items.append(
            {
                "stableKey": f"g01-s2-q{entry['num']:02d}",
                "partKey": "g01-section-2",
                "position": global_pos,
                "itemKind": "question",
                "content": {
                    "kind": "short_text",
                    "stem": clean_ws(stem_clean),
                    "placeholder": "Type one relative pronoun...",
                    "maxWords": 1,
                },
                "sourceRef": {
                    "sourceId": "G01",
                    "page": int(entry["page"]),  # type: ignore[arg-type]
                    "questionNumber": f"II.{entry['num']}",
                },
                "answerKey": {
                    "answer": {"acceptedAnswers": accepted},
                    "scoringConfig": {
                        "mode": "normalized_text",
                        "ignoreCase": True,
                        "ignorePunctuation": True,
                        "trimWhitespace": True,
                    },
                },
            }
        )
        global_pos += 1

    # 4. G01 Sections III-VI (open sentence rewrites -> self_check, excluded from auto-accuracy)
    self_check_specs = [
        (
            7,
            "g01-section-3",
            "III",
            "G01 Section III: Combine Sentences — Easy (15 items, self-check)",
            "Combine each pair of sentences using a relative pronoun. Model answers appear after you commit your response.",
            g01_sections["III"],
            G01_SEC3_MODELS,
            "Check pronoun choice (who/whom/which/that/where) and commas on proper nouns.",
        ),
        (
            8,
            "g01-section-4",
            "IV",
            "G01 Section IV: Combine Sentences — Hard (35 items, self-check)",
            "Combine each pair using a relative pronoun or relative adverb. Model answers appear after you commit your response.",
            g01_sections["IV"],
            G01_SEC4_MODELS,
            "Check 'whose', 'that' after mixed antecedents/superlatives, quantifier + of whom/which, and commas on non-defining clauses.",
        ),
        (
            9,
            "g01-section-5",
            "V",
            "G01 Section V: Preposition + Relative Pronoun (10 items, self-check)",
            "Use a relative pronoun preceded by a preposition to combine each pair. Model answers appear after you commit your response.",
            g01_sections["V"],
            G01_SEC5_MODELS,
            "Place the preposition before 'whom' (people) or 'which' (things); never use 'that' or 'who' right after a preposition.",
        ),
        (
            10,
            "g01-section-6",
            "VI",
            "G01 Section VI: Reduced Relative Clauses (20 items, self-check)",
            "Rewrite each sentence using a reduced relative clause. Model answers appear after you commit your response.",
            g01_sections["VI"],
            G01_SEC6_MODELS,
            "Use V-ing for active clauses, V3/ed for passive clauses, or omit 'who/which + be' before prepositional/adjective phrases.",
        ),
    ]

    for pos_idx, part_key, sec_code, title, instr, entries, models, rubric in self_check_specs:
        parts.append(
            {
                "partKey": part_key,
                "position": pos_idx,
                "title": title,
                "instructions": instr,
                "stimulus": {"kind": "none"},
                "metadata": {"sourceId": "G01", "section": sec_code, "autoGraded": False},
            }
        )
        for entry, model_list in zip(entries, models):
            items.append(
                {
                    "stableKey": f"g01-s{pos_idx - 4}-q{entry['num']:02d}",
                    "partKey": part_key,
                    "position": global_pos,
                    "itemKind": "self_check",
                    "content": {
                        "kind": "self_check",
                        "stem": f"Rewrite / combine ({sec_code}.{entry['num']}):",
                        "sourceSentence": str(entry["stem"]),
                        "guidance": rubric,
                    },
                    "sourceRef": {
                        "sourceId": "G01",
                        "page": int(entry["page"]),  # type: ignore[arg-type]
                        "questionNumber": f"{sec_code}.{entry['num']}",
                    },
                    "answerKey": {
                        "answer": {
                            "modelAnswers": model_list,
                            "rubric": rubric,
                        },
                        "scoringConfig": {"mode": "self_check"},
                    },
                }
            )
            global_pos += 1

    return {
        "courseSlug": "b1-preliminary",
        "skillCode": "GRAMMAR",
        "exerciseType": "grammar_bank",
        "slug": "relative-clauses-bank",
        "title": "Relative Clauses — Exercise Bank",
        "instructions": "Practice all four worksheets (G02–G05) and six sections from G01. Open any section directly and submit to review answers.",
        "difficulty": "B1",
        "contentVersion": "1.0.0",
        "settings": {"linkedLessonSlug": "relative-clauses-learn"},
        "source": {
            "provider": "perfect-english-grammar-and-g01",
            "sourceUrl": None,
            "permissionStatus": "permission-granted",
            "attribution": "© 2010 www.perfect-english-grammar.com (personal/classroom use) and supplied G01 exercises",
        },
        "parts": parts,
        "items": items,
    }


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    learn = build_learn_json()
    bank = build_bank_json()

    (OUT_DIR / "relative-clauses-learn.json").write_text(
        json.dumps(learn, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    (OUT_DIR / "relative-clauses-bank.json").write_text(
        json.dumps(bank, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    learn_items = learn["items"]
    bank_items = bank["items"]
    assert isinstance(learn_items, list) and isinstance(bank_items, list)
    print(f"Generated relative-clauses-learn.json: {len(learn['parts'])} parts, {len(learn_items)} items")  # type: ignore[arg-type]
    print(f"Generated relative-clauses-bank.json: {len(bank['parts'])} parts, {len(bank_items)} items")  # type: ignore[arg-type]


if __name__ == "__main__":
    main()
