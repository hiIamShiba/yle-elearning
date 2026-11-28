"""Extract and proofread V01 (data/raw/vocabulary/TOPIC PET.pdf) into 24 canonical vocab_deck JSON files.

Reads pp. 2-76 only (excluding cover p. 1 and Speaking prompts pp. 77-88).
Writes deterministic, schema-valid JSON files under content/b1-preliminary/vocabulary/.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
import pymupdf

PDF_PATH = Path("data/raw/vocabulary/TOPIC PET.pdf")
OUT_DIR = Path("content/b1-preliminary/vocabulary")

TOPIC_HEADING_RE = re.compile(r"^TOPIC\s+(\d+)\s*:\s*(.+)$", re.I)
SUBHEADING_RE = re.compile(r"^\uf02a\s*(.+)$")
NUM_LINE_RE = re.compile(r"^(\d+)\.\s*(.*)$")
IPA_ANY_RE = re.compile(r"(/[^\n/]+(?:\s*[,;\-]\s*/[^\n/]+|[^\n]*)/)")
POS_SUFFIX_RE = re.compile(
    r"\s*\((adj|adv|n|v|prep|pron|conj|det|excl|phr\s*v|Br\s*Eng|Am\s*Eng|n\s*&\s*v|adj\s*&\s*adv)\)\s*$",
    re.I,
)

TOPIC_SLUGS = {
    1: ("Clothes and accessories", "vocab-topic-01-clothes-and-accessories"),
    2: ("Colours", "vocab-topic-02-colours"),
    3: ("Communications and technology", "vocab-topic-03-communications-and-technology"),
    4: ("Education", "vocab-topic-04-education"),
    5: ("Entertainment and media", "vocab-topic-05-entertainment-and-media"),
    6: ("Environment", "vocab-topic-06-environment"),
    7: ("Food and drink", "vocab-topic-07-food-and-drink"),
    8: ("Health, medicine and exercise", "vocab-topic-08-health-medicine-and-exercise"),
    9: ("Hobbies and leisure", "vocab-topic-09-hobbies-and-leisure"),
    10: ("House and home", "vocab-topic-10-house-and-home"),
    11: ("Language", "vocab-topic-11-language"),
    12: ("Personal feelings, opinions and experiences (adjectives)", "vocab-topic-12-personal-feelings-opinions-and-experiences"),
    13: ("Places and buildings", "vocab-topic-13-places-and-buildings"),
    14: ("Places: countryside", "vocab-topic-14-places-countryside"),
    15: ("Places: town and city", "vocab-topic-15-places-town-and-city"),
    16: ("Services", "vocab-topic-16-services"),
    17: ("Shopping", "vocab-topic-17-shopping"),
    18: ("Sport", "vocab-topic-18-sport"),
    19: ("The natural world", "vocab-topic-19-the-natural-world"),
    20: ("Time", "vocab-topic-20-time"),
    21: ("Travel and transport", "vocab-topic-21-travel-and-transport"),
    22: ("Weather", "vocab-topic-22-weather"),
    23: ("Work and jobs", "vocab-topic-23-work-and-jobs"),
}

# Proofread fixes for missing meanings or clear print typos observed in TOPIC PET.pdf.
PROOFREAD_BY_PAGE_NUM: dict[tuple[int, int], dict[str, object]] = {
    (5, 4): {"headword": "at (@)", "variants": ["at", "@"], "meaningVi": "a còng (@)"},
    (5, 5): {"meaningVi": "nhật ký điện tử"},
    (27, 9): {"headword": "CD (player)", "variants": ["CD", "CD player"], "meaningVi": "đĩa CD / máy phát CD"},
    (27, 20): {"headword": "DVD (player)", "variants": ["DVD", "DVD player"], "meaningVi": "đĩa DVD / máy phát DVD"},
    (30, 51): {"headword": "DVD (player)", "variants": ["DVD", "DVD player"], "meaningVi": "đĩa DVD / máy phát DVD"},
    (45, 18): {"headword": "tourist information centre", "variants": ["tourist information center"]},
    (68, 18): {"ipa": "/ˈkændɪdət/, /ˈkændɪdeɪt/", "meaningVi": "ứng viên"},
    (70, 89): {"headword": "officer (e.g. prison/police)", "variants": ["officer", "prison officer", "police officer"], "ipa": "/ˈɒfɪsə(r)/", "meaningVi": "nhân viên, sĩ quan (nhà tù / cảnh sát)"},
    (76, 79): {"pastParticiple": "shaken"},
}


def clean_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def extract_pos_and_headword(raw_head: str) -> tuple[str, str | None]:
    head = clean_ws(raw_head)
    pos = None
    m = POS_SUFFIX_RE.search(head)
    if m:
        tag = clean_ws(m.group(1))
        if tag.lower() not in {"br eng", "am eng"}:
            pos = tag
            head = clean_ws(head[: m.start()])
    return head, pos


def derive_variants(headword: str) -> list[str]:
    variants: list[str] = []
    # Keep Br/Am Eng note stripped variant if present
    cleaned = re.sub(r"\s*\((?:Br|Am)\s*Eng\)\s*", "", headword, flags=re.I).strip()
    if cleaned and cleaned != headword:
        variants.append(cleaned)
    # Optional suffix/word in parentheses, e.g. wool(len) or wear (out)
    if "(" in cleaned and ")" in cleaned:
        without_parens_content = clean_ws(re.sub(r"\([^)]*\)", "", cleaned))
        with_parens_content = clean_ws(cleaned.replace("(", "").replace(")", ""))
        for candidate in (without_parens_content, with_parens_content):
            if candidate and candidate != headword and candidate not in variants:
                variants.append(candidate)
    if " / " in cleaned:
        for part in cleaned.split(" / "):
            p = clean_ws(part)
            if p and p != headword and p not in variants:
                variants.append(p)
    if re.fullmatch(r"\([^)]+/[^)]+\)", cleaned):
        for part in cleaned[1:-1].split("/"):
            p = clean_ws(part)
            if p and p not in variants:
                variants.append(p)
    return variants


def parse_topic_entry(lines: list[str], page_num: int) -> tuple[int, dict[str, object]]:
    # Handle 4-line split where "1." is on line 0
    m0 = NUM_LINE_RE.match(lines[0])
    if not m0:
        raise ValueError(f"p.{page_num}: expected numbered line, got {lines}")
    num = int(m0.group(1))
    first_rest = clean_ws(m0.group(2))
    rest_lines = ([first_rest] if first_rest else []) + [clean_ws(x) for x in lines[1:] if clean_ws(x)]

    raw_head = rest_lines[0] if rest_lines else ""
    ipa: str | None = None
    meaning_parts: list[str] = []

    if len(rest_lines) == 1:
        pass
    elif len(rest_lines) == 2:
        # Either (headword, meaning) without IPA, or (headword + ipa, meaning), or (headword, ipa + meaning)
        second = rest_lines[1]
        if "/" in second:
            ipa_match = re.search(r"(/.*\S/)", second)
            if ipa_match:
                ipa = clean_ws(ipa_match.group(1))
                after = clean_ws(second[ipa_match.end() :])
                if after:
                    meaning_parts.append(after)
            else:
                ipa = second
        else:
            meaning_parts.append(second)
    else:
        # 3+ lines: line 0 = headword (maybe with trailing IPA), line 1 = IPA (or meaning if no slash), remaining = meaning
        if "/" in rest_lines[1]:
            ipa = rest_lines[1]
            meaning_parts = rest_lines[2:]
        else:
            meaning_parts = rest_lines[1:]

    # Check if raw_head itself contains inline IPA
    if ipa is None and "/" in raw_head:
        m_ipa = re.search(r"(/\S[^/]*/)\s*$", raw_head)
        if m_ipa:
            ipa = clean_ws(m_ipa.group(1))
            raw_head = clean_ws(raw_head[: m_ipa.start()])

    headword, pos = extract_pos_and_headword(raw_head)
    meaning_vi = clean_ws(" ".join(meaning_parts))
    variants = derive_variants(headword)

    override = PROOFREAD_BY_PAGE_NUM.get((page_num, num), {})
    if "headword" in override:
        headword = str(override["headword"])
    if "variants" in override:
        variants = list(override["variants"])  # type: ignore[arg-type]
    if "ipa" in override:
        ipa = str(override["ipa"])
    if "meaningVi" in override:
        meaning_vi = str(override["meaningVi"])

    card: dict[str, object] = {
        "kind": "study_card",
        "headword": headword,
        "meaningVi": meaning_vi,
    }
    if variants:
        card["variants"] = variants
    if ipa:
        card["ipa"] = ipa
    if pos:
        card["partOfSpeech"] = pos

    return num, {
        "page": page_num,
        "num": num,
        "card": card,
    }


def extract_topics(doc: pymupdf.Document) -> dict[int, list[dict[str, object]]]:
    topics: dict[int, list[dict[str, object]]] = {n: [] for n in range(1, 24)}
    current_topic: int | None = None

    for page_num in range(2, 73):
        blocks = sorted(doc[page_num - 1].get_text("blocks"), key=lambda b: (round(b[1], 1), round(b[0], 1)))
        for block in blocks:
            raw = block[4].strip()
            if not raw:
                continue
            lines = [clean_ws(line) for line in raw.splitlines() if clean_ws(line)]
            if not lines:
                continue

            head_match = TOPIC_HEADING_RE.match(lines[0])
            if head_match:
                current_topic = int(head_match.group(1))
                # Some blocks might combine heading + first entry? Check remaining lines just in case
                if len(lines) > 1:
                    _, entry = parse_topic_entry(lines[1:], page_num)
                    topics[current_topic].append(entry)
                continue

            if SUBHEADING_RE.match(lines[0]):
                continue

            if current_topic is None:
                raise ValueError(f"Entry before topic heading on p.{page_num}: {lines}")

            _, entry = parse_topic_entry(lines, page_num)
            topics[current_topic].append(entry)

    return topics


def extract_irregular_verbs(doc: pymupdf.Document) -> list[dict[str, object]]:
    entries: list[dict[str, object]] = []
    for page_num in range(73, 77):
        tables = doc[page_num - 1].find_tables().tables
        if not tables:
            raise ValueError(f"Expected irregular verbs table on p.{page_num}")
        for table in tables:
            for row in table.extract():
                cells = [clean_ws(c or "") for c in row]
                if not cells or cells[0].upper() == "V1":
                    continue
                m = NUM_LINE_RE.match(cells[0])
                if not m:
                    raise ValueError(f"Unexpected irregular verb row on p.{page_num}: {cells}")
                num = int(m.group(1))
                base = clean_ws(m.group(2))
                past = cells[1]
                past_participle = cells[2]
                meaning_vi = cells[3]

                override = PROOFREAD_BY_PAGE_NUM.get((page_num, num), {})
                if "pastParticiple" in override:
                    past_participle = str(override["pastParticiple"])
                if "meaningVi" in override:
                    meaning_vi = str(override["meaningVi"])

                variants = [v for v in (derive_variants(base) + [past, past_participle]) if v and v != base]
                # Deduplicate preserving order
                dedup_variants = list(dict.fromkeys(variants))

                card: dict[str, object] = {
                    "kind": "study_card",
                    "headword": base,
                    "variants": dedup_variants,
                    "meaningVi": meaning_vi,
                    "partOfSpeech": "irregular verb",
                    "irregularForms": {
                        "base": base,
                        "past": past,
                        "pastParticiple": past_participle,
                    },
                }
                entries.append({"page": page_num, "num": num, "card": card})
    return entries


def build_deck_payload(
    *,
    slug: str,
    title: str,
    instructions: str,
    part_key: str,
    part_title: str,
    metadata: dict[str, object],
    entries: list[dict[str, object]],
) -> dict[str, object]:
    items = []
    for pos, entry in enumerate(entries, start=1):
        items.append(
            {
                "stableKey": f"{part_key}-{pos:03d}",
                "partKey": part_key,
                "position": pos,
                "itemKind": "study_card",
                "content": entry["card"],
                "sourceRef": {
                    "sourceId": "V01",
                    "page": entry["page"],
                    "questionNumber": entry["num"],
                },
            }
        )
    return {
        "courseSlug": "b1-preliminary",
        "skillCode": "VOCABULARY",
        "exerciseType": "vocab_deck",
        "slug": slug,
        "title": title,
        "instructions": instructions,
        "difficulty": "B1",
        "contentVersion": "1.0.0",
        "source": {
            "provider": "pet-vocab-v01",
            "sourceUrl": None,
            "permissionStatus": "permission-granted",
            "attribution": "Supplied B1 PET vocabulary list (V01)",
        },
        "parts": [
            {
                "partKey": part_key,
                "position": 1,
                "title": part_title,
                "instructions": "Review the English headword, reveal pronunciation and meaning, or launch a review game.",
                "stimulus": {"kind": "none"},
                "metadata": metadata,
            }
        ],
        "items": items,
    }


def audit_deck(slug: str, deck: dict[str, object]) -> list[str]:
    issues: list[str] = []
    items = deck["items"]
    assert isinstance(items, list)
    for item in items:
        card = item["content"]
        head = card.get("headword", "")
        meaning = card.get("meaningVi", "")
        if not head or not meaning:
            issues.append(f"{slug} #{item['position']}: empty headword/meaningVi -> {card}")
        if "/" in head:
            if re.search(r"[ˈˌːæɑɒɔəɛɜɪʊʌʃʒθðŋ]", head):
                issues.append(f"{slug} #{item['position']}: possible IPA inside headword -> {head}")
    return issues


def main() -> None:
    doc = pymupdf.open(PDF_PATH)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    topics = extract_topics(doc)
    all_issues: list[str] = []
    summary: list[tuple[str, int]] = []

    for topic_num in range(1, 24):
        topic_title, slug = TOPIC_SLUGS[topic_num]
        entries = topics[topic_num]
        deck = build_deck_payload(
            slug=slug,
            title=f"Topic {topic_num}: {topic_title}",
            instructions="Study the topic cards in short batches, then test yourself with Choose the meaning or Type the word.",
            part_key=f"topic-{topic_num:02d}",
            part_title=f"Topic {topic_num}: {topic_title}",
            metadata={"topicNumber": topic_num},
            entries=entries,
        )
        all_issues.extend(audit_deck(slug, deck))
        (OUT_DIR / f"{slug}.json").write_text(json.dumps(deck, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        summary.append((slug, len(entries)))

    irreg_entries = extract_irregular_verbs(doc)
    irreg_slug = "vocab-irregular-verbs"
    irreg_deck = build_deck_payload(
        slug=irreg_slug,
        title="Irregular Verbs Appendix",
        instructions="Review base, past simple, past participle, and Vietnamese meaning for common irregular verbs.",
        part_key="irregular-verbs",
        part_title="Irregular Verbs (V1 · V2 · V3)",
        metadata={"appendix": "irregular-verbs"},
        entries=irreg_entries,
    )
    all_issues.extend(audit_deck(irreg_slug, irreg_deck))
    (OUT_DIR / f"{irreg_slug}.json").write_text(json.dumps(irreg_deck, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    summary.append((irreg_slug, len(irreg_entries)))

    print(f"Generated {len(summary)} decks:")
    total = 0
    for slug, count in summary:
        total += count
        print(f"  {slug}: {count}")
    print(f"Total cards: {total}")
    if all_issues:
        print("ISSUES FOUND:")
        for issue in all_issues:
            print(" ", issue)
        raise SystemExit(1)
    print("Audit passed with 0 issues.")


if __name__ == "__main__":
    main()
