"""Generate the four B1 Preliminary listening papers from verified sources."""

from __future__ import annotations

import json
import re
import subprocess
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "content" / "b1-preliminary" / "listening"
RAW_AUDIO_DIR = ROOT / "data" / "raw" / "listening" / "audio" / "PET Trainer"
WORK_AUDIO_DIR = ROOT / "data" / "working" / "listening" / "audio"
WORK_IMAGE_DIR = ROOT / "data" / "working" / "listening" / "images"
MANIFEST_PATH = ROOT / "data" / "working" / "listening" / "media-manifest.json"
FFMPEG = Path(r"C:\Users\admin\AppData\Local\Microsoft\WinGet\Links\ffmpeg.exe")

SOURCE_META = {
    "provider": "Cambridge B1 Preliminary (PET Trainer)",
    "sourceUrl": None,
    "permissionStatus": "permission-granted",
    "attribution": None,
}

SETTINGS = {
    "defaultDurationMinutes": 30,
    "maxDurationMinutes": 60,
}

PAGE_MAP = {
    range(1, 4): 1,
    range(4, 8): 2,
    range(8, 14): 3,
    range(14, 20): 4,
    range(20, 26): 5,
}


def page_for_question(q: int) -> int:
    for r, p in PAGE_MAP.items():
        if q in r:
            return p
    raise ValueError(f"Unexpected question number {q}")


def part_for_question(q: int) -> tuple[str, str]:
    if 1 <= q <= 7:
        return "part-1", "Part 1"
    if 8 <= q <= 13:
        return "part-2", "Part 2"
    if 14 <= q <= 19:
        return "part-3", "Part 3"
    if 20 <= q <= 25:
        return "part-4", "Part 4"
    raise ValueError(f"Unexpected question number {q}")


def det_uuid(name: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"b1-preliminary/{name}"))


def audio_object_key(slug: str, part_key: str) -> str:
    return f"courses/b1-preliminary/LISTENING/{slug}/audio/{det_uuid(f'{slug}/{part_key}.mp3')}.mp3"


def image_object_key(slug: str, q_num: int, opt: str) -> str:
    return f"courses/b1-preliminary/LISTENING/{slug}/images/{det_uuid(f'{slug}/q{q_num:02d}-{opt}.png')}.png"


def probe_duration_ms(path: Path) -> int:
    ffmpeg_cmd = str(FFMPEG) if FFMPEG.exists() else "ffmpeg"
    res = subprocess.run([ffmpeg_cmd, "-i", str(path)], capture_output=True, text=True)
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", res.stderr)
    if not m:
        raise RuntimeError(f"Could not determine duration for {path}")
    h, mi, s = int(m.group(1)), int(m.group(2)), float(m.group(3))
    return round((h * 3600 + mi * 60 + s) * 1000)


TESTS = [
    {
        "sourceId": "L01",
        "testNumber": 1,
        "slug": "listening-test-01",
        "title": "Listening Practice Test 1",
        "part1": [
            {
                "q": 1,
                "stem": "What is the girl going to bring for the picnic?",
                "alts": {
                    "a": "Three round burgers on a large plate resting on a table",
                    "b": "Two large bottles and a cup with a straw standing on a table",
                    "c": "A bowl containing apples and bananas on a table",
                },
                "correct": "a",
            },
            {
                "q": 2,
                "stem": "Which activity did the boy enjoy most during his holiday?",
                "alts": {
                    "a": "A person riding a horse along a path in the countryside",
                    "b": "A cyclist wearing a helmet riding along a road in front of mountains",
                    "c": "A windsurfer holding a sail on water with small waves",
                },
                "correct": "c",
            },
            {
                "q": 3,
                "stem": "What homework does the girl have to do tonight?",
                "alts": {
                    "a": "Hands completing addition sums on a maths worksheet at a desk",
                    "b": "Hands sketching a vase of flowers on a sheet of paper next to a real vase",
                    "c": "Hands writing lines of text with a pen on lined paper",
                },
                "correct": "c",
            },
            {
                "q": 4,
                "stem": "Where did the students go on their school trip?",
                "alts": {
                    "a": "Two students standing beside a fence looking at sheep and cows on a farm",
                    "b": "Two students outside an enclosure watching a giraffe and a zebra",
                    "c": "Two students inside a hall looking at a large dinosaur skeleton",
                },
                "correct": "b",
            },
            {
                "q": 5,
                "stem": "Which present has the boy already bought?",
                "alts": {
                    "a": "A pair of plain light-coloured socks with dark heels, toes, and top stripes",
                    "b": "A cookbook beside a frying pan, a wooden spoon, and a basket of ingredients",
                    "c": "A box of assorted chocolates tied with a ribbon with the lid partly lifted",
                },
                "correct": "c",
            },
            {
                "q": 6,
                "stem": "Where did the boy go with his family at the weekend?",
                "alts": {
                    "a": "Children playing football inside a domed indoor sports hall",
                    "b": "A narrow stream winding through a grassy park with trees",
                    "c": "An outdoor fairground with stalls, a carousel, a Ferris wheel, and a roller coaster",
                },
                "correct": "a",
            },
            {
                "q": 7,
                "stem": "How will the girl get to her friend's house?",
                "alts": {
                    "a": "A long single-decker bus with large windows",
                    "b": "A four-door saloon car viewed from the front-left angle",
                    "c": "A bicycle with two spoked wheels and curved handlebars",
                },
                "correct": "b",
            },
        ],
        "part2": [
            {
                "q": 8,
                "stem": "You will hear two friends talking about a film they've just seen. Why didn't the boy enjoy the film?",
                "options": {
                    "a": "It was very frightening.",
                    "b": "It lasted too long.",
                    "c": "It had terrible acting.",
                },
                "correct": "c",
            },
            {
                "q": 9,
                "stem": "You will hear two friends talking about some biology homework. The girl suggests that the boy should",
                "options": {
                    "a": "ask his teacher for help.",
                    "b": "get information from the internet.",
                    "c": "look in the biology textbook.",
                },
                "correct": "a",
            },
            {
                "q": 10,
                "stem": "You will hear two friends talking about an interview with a singer they've seen on TV. They agree that",
                "options": {
                    "a": "the singer's answers were interesting.",
                    "b": "the interviewer was quite rude.",
                    "c": "the questions were confusing.",
                },
                "correct": "a",
            },
            {
                "q": 11,
                "stem": "You will hear a girl telling her friend about a diving trip. How did the girl feel about it?",
                "options": {
                    "a": "sure she will go again",
                    "b": "glad she went with a relative",
                    "c": "pleased with her diving skills",
                },
                "correct": "b",
            },
            {
                "q": 12,
                "stem": "You will hear a girl talking to a friend about basketball. The girl is trying to",
                "options": {
                    "a": "explain the rules of the game.",
                    "b": "describe a game she took part in.",
                    "c": "encourage the boy to start playing.",
                },
                "correct": "c",
            },
            {
                "q": 13,
                "stem": "You will hear a boy talking about a trip to a city with his family. Why did the boy's family get lost?",
                "options": {
                    "a": "They couldn't understand their map.",
                    "b": "Someone gave them the wrong directions.",
                    "c": "The guidebook contained incorrect information.",
                },
                "correct": "b",
            },
        ],
        "part3": {
            "title": "Video game review",
            "intro": "You will hear a student giving a review of a new video game to his class.",
            "paragraphs": [
                "You will hear a student giving a review of a new video game to his class.",
                "Action takes place in: a (14) ____",
                "Players answer questions about: (15) ____",
                "Name of most difficult level of game: the (16) ____",
                "Best thing about the game: the (17) ____",
                "Maximum number of players: (18) ____",
                "Website for more details: www.(19)____.com",
            ],
            "items": [
                {"q": 14, "stem": "Action takes place in: a ____", "maxWords": 2, "accepted": ["rainforest", "rain forest"]},
                {"q": 15, "stem": "Players answer questions about: ____", "maxWords": 2, "accepted": ["insects"]},
                {"q": 16, "stem": "Name of most difficult level of game: the ____", "maxWords": 2, "accepted": ["Monkey", "the Monkey"]},
                {"q": 17, "stem": "Best thing about the game: the ____", "maxWords": 2, "accepted": ["characters"]},
                {"q": 18, "stem": "Maximum number of players: ____", "maxWords": 2, "accepted": ["6", "six"]},
                {"q": 19, "stem": "Website for more details: www.____.com", "maxWords": 2, "accepted": ["lombardio", "lombardio.com", "www.lombardio.com"]},
            ],
        },
        "part4": {
            "intro": "You will hear an interview with a 15-year-old girl called Andrea, who plays ice hockey for her National Under-16s Team.",
            "items": [
                {
                    "q": 20,
                    "stem": "Which sport does Andrea say she started playing first?",
                    "options": {"a": "football", "b": "ice hockey", "c": "basketball"},
                    "correct": "c",
                },
                {
                    "q": 21,
                    "stem": "Andrea says that she first started playing ice hockey after",
                    "options": {
                        "a": "watching a family member play.",
                        "b": "seeing a game on television.",
                        "c": "talking about it with her friends.",
                    },
                    "correct": "b",
                },
                {
                    "q": 22,
                    "stem": "Why does Andrea think that playing against boys is important?",
                    "options": {
                        "a": "It improves her own playing skills.",
                        "b": "It proves there are many girls playing the sport.",
                        "c": "It increases respect for female players.",
                    },
                    "correct": "a",
                },
                {
                    "q": 23,
                    "stem": "How did Andrea feel when she was chosen for the national under-16s team?",
                    "options": {
                        "a": "surprised to be asked",
                        "b": "sorry to leave her club",
                        "c": "confident in her abilities",
                    },
                    "correct": "c",
                },
                {
                    "q": 24,
                    "stem": "Andrea's favourite games are those which are",
                    "options": {"a": "easy to win.", "b": "shown on TV.", "c": "exciting to watch."},
                    "correct": "c",
                },
                {
                    "q": 25,
                    "stem": "Andrea says that people who want to start playing ice hockey should",
                    "options": {"a": "find a club.", "b": "buy good equipment.", "c": "learn the rules."},
                    "correct": "a",
                },
            ],
        },
    },
    {
        "sourceId": "L02",
        "testNumber": 2,
        "slug": "listening-test-02",
        "title": "Listening Practice Test 2",
        "part1": [
            {
                "q": 1,
                "stem": "Where did the boy find his mobile phone?",
                "alts": {
                    "a": "A mobile phone inside an open school desk drawer",
                    "b": "A school blazer hanging inside an open wardrobe",
                    "c": "A mobile phone lying on the seat inside a car",
                },
                "correct": "b",
            },
            {
                "q": 2,
                "stem": "Which programme does the girl want to watch?",
                "alts": {
                    "a": "A television screen showing whales swimming in the ocean",
                    "b": "A television screen showing girls playing a basketball match",
                    "c": "A television screen showing three contestants sitting at quiz desks",
                },
                "correct": "a",
            },
            {
                "q": 3,
                "stem": "Which animals did the girl enjoy seeing the most?",
                "alts": {
                    "a": "An adult elephant and a baby elephant standing in an enclosure",
                    "b": "Monkeys climbing inside a tall mesh enclosure with branches",
                    "c": "Two crocodiles swimming in a pool beside a rocky bank in an enclosure",
                },
                "correct": "b",
            },
            {
                "q": 4,
                "stem": "What will the boy look like in his school play?",
                "alts": {
                    "a": "A man in a waistcoat and bow tie wearing glasses, short dark hair, and a moustache",
                    "b": "A man in a waistcoat and bow tie with long curly hair and no glasses or moustache",
                    "c": "A man in a waistcoat and bow tie wearing glasses with long curly hair and no moustache",
                },
                "correct": "c",
            },
            {
                "q": 5,
                "stem": "What's the weather going to be like tomorrow?",
                "alts": {
                    "a": "A boy struggling with an umbrella in heavy rain and strong wind",
                    "b": "A boy walking along a path under a bright sun with fluffy clouds and calm trees",
                    "c": "A boy walking along a path under a bright sun with strong wind blowing leaves from a bent tree",
                },
                "correct": "c",
            },
            {
                "q": 6,
                "stem": "Where does the girl want to meet her friend?",
                "alts": {
                    "a": "An outdoor cafe table with an umbrella outside windows labelled CAFE",
                    "b": "A clothing shop window displaying a suit mannequin and a dress mannequin",
                    "c": "A clock tower with benches around its base in a town square",
                },
                "correct": "a",
            },
            {
                "q": 7,
                "stem": "How much did the book cost?",
                "alts": {
                    "a": "A price label showing £13.99",
                    "b": "A price label showing £15.99",
                    "c": "A price label showing £17.99",
                },
                "correct": "b",
            },
        ],
        "part2": [
            {
                "q": 8,
                "stem": "You will hear two friends talking about a music performance. The friends agree that",
                "options": {
                    "a": "the concert hall was too big.",
                    "b": "the performance was too short.",
                    "c": "the musicians needed more practice.",
                },
                "correct": "a",
            },
            {
                "q": 9,
                "stem": "You will hear two friends talking about a play they have seen recently. What surprised the girl about the play?",
                "options": {
                    "a": "how young the audience was",
                    "b": "how unusual the ending was",
                    "c": "how good the acting was",
                },
                "correct": "c",
            },
            {
                "q": 10,
                "stem": "You will hear a boy telling a friend about an art course he went on. What did the boy enjoy most about it?",
                "options": {
                    "a": "the strong focus on drawing and painting",
                    "b": "the teacher's sense of humour",
                    "c": "the variety of practice activities",
                },
                "correct": "c",
            },
            {
                "q": 11,
                "stem": "You will hear two friends talking about getting to school. The girl thinks that walking to school with her friends",
                "options": {
                    "a": "is a good way to be sociable.",
                    "b": "takes longer than walking alone.",
                    "c": "causes problems for other pedestrians.",
                },
                "correct": "b",
            },
            {
                "q": 12,
                "stem": "You will hear a boy talking to a friend about his new house. How does the boy feel about it?",
                "options": {
                    "a": "pleased with its location",
                    "b": "amazed at how big it is",
                    "c": "satisfied with how it's decorated",
                },
                "correct": "a",
            },
            {
                "q": 13,
                "stem": "You will hear a girl talking about a day out with her family. Why did the girl's family choose to go to the river?",
                "options": {
                    "a": "There are many things to do.",
                    "b": "It's close to where they live.",
                    "c": "It's a good place for a picnic.",
                },
                "correct": "c",
            },
        ],
        "part3": {
            "title": "School photography competition",
            "intro": "You will hear a teacher giving some information about a school photography competition.",
            "paragraphs": [
                "You will hear a teacher giving some information about a school photography competition.",
                "The subject of this year's competition is (14) ____",
                "Photos must show some (15) ____",
                "A local (16) ____ will judge the competition.",
                "First prize is a photography (17) ____",
                "Send your entries in by (18) ____ at the latest.",
                "School secretary's email address is k.(19)____@school.com",
            ],
            "items": [
                {"q": 14, "stem": "The subject of this year's competition is ____", "maxWords": 2, "accepted": ["environment", "the environment"]},
                {"q": 15, "stem": "Photos must show some ____", "maxWords": 2, "accepted": ["wildlife"]},
                {"q": 16, "stem": "A local ____ will judge the competition.", "maxWords": 2, "accepted": ["writer"]},
                {"q": 17, "stem": "First prize is a photography ____", "maxWords": 2, "accepted": ["course"]},
                {
                    "q": 18,
                    "stem": "Send your entries in by ____ at the latest.",
                    "maxWords": 4,
                    "accepted": [
                        "15 February",
                        "15th February",
                        "February 15",
                        "February 15th",
                        "15th of February",
                        "15 Feb",
                        "15th Feb",
                    ],
                },
                {"q": 19, "stem": "School secretary's email address is k.____@school.com", "maxWords": 2, "accepted": ["mitchell"]},
            ],
        },
        "part4": {
            "intro": "You will hear an interview with a 15-year-old boy called Callum, who runs a successful book review website for teenagers.",
            "items": [
                {
                    "q": 20,
                    "stem": "How did Callum learn about setting up a website?",
                    "options": {
                        "a": "through lessons at school",
                        "b": "by using information online",
                        "c": "a family member taught him",
                    },
                    "correct": "c",
                },
                {
                    "q": 21,
                    "stem": "Why did Callum decide to set up a book review website?",
                    "options": {
                        "a": "to develop teenagers' writing skills",
                        "b": "to encourage teenagers to read more",
                        "c": "to create an online discussion among teenagers",
                    },
                    "correct": "b",
                },
                {
                    "q": 22,
                    "stem": "How did Callum feel when his site first went online?",
                    "options": {
                        "a": "pleased with its quality",
                        "b": "certain it would be popular",
                        "c": "positive it would achieve its aims",
                    },
                    "correct": "a",
                },
                {
                    "q": 23,
                    "stem": "What does Callum say about a typical day?",
                    "options": {
                        "a": "It's usually full of variety.",
                        "b": "It's always extremely busy.",
                        "c": "It's impossible to predict what will happen.",
                    },
                    "correct": "a",
                },
                {
                    "q": 24,
                    "stem": "When Callum is eighteen he'd like to",
                    "options": {
                        "a": "work for a big company.",
                        "b": "study for a degree.",
                        "c": "run a business.",
                    },
                    "correct": "c",
                },
                {
                    "q": 25,
                    "stem": "What is Callum's new website for?",
                    "options": {
                        "a": "using music to help people",
                        "b": "presenting new music",
                        "c": "learning how to play music",
                    },
                    "correct": "a",
                },
            ],
        },
    },
    {
        "sourceId": "L03",
        "testNumber": 3,
        "slug": "listening-test-03",
        "title": "Listening Practice Test 3",
        "part1": [
            {
                "q": 1,
                "stem": "Which was the girl's favourite film?",
                "alts": {
                    "a": "A television screen showing a vampire figure with raised arms",
                    "b": "A television screen showing a couple holding hands indoors",
                    "c": "A television screen showing a person running along the roof of a moving train",
                },
                "correct": "c",
            },
            {
                "q": 2,
                "stem": "What did the boy see at the transport museum?",
                "alts": {
                    "a": "An old steam locomotive pulling passenger carriages",
                    "b": "A vintage boxy car from the early twentieth century",
                    "c": "An early biplane aircraft with two stacked wings and a front propeller",
                },
                "correct": "b",
            },
            {
                "q": 3,
                "stem": "Where does the girl hope her family will go on holiday?",
                "alts": {
                    "a": "Tall city office buildings overlooking modern sports cars and a bus stop",
                    "b": "Houses along the shore of a calm lake surrounded by pine hills",
                    "c": "Two beach loungers under a parasol beside ocean waves and a bright sun",
                },
                "correct": "c",
            },
            {
                "q": 4,
                "stem": "What did the girl lose at the show?",
                "alts": {
                    "a": "A wooden-backed hairbrush with thick bristles",
                    "b": "A backpack with a zipped front pocket and shoulder straps",
                    "c": "A peaked baseball cap with a small flower emblem on the front",
                },
                "correct": "a",
            },
            {
                "q": 5,
                "stem": "Which appointment did the boy have today?",
                "alts": {
                    "a": "A boy looking at an eye test chart with letters on a wall",
                    "b": "A dentist wearing a mask examining a boy lying in a dental chair",
                    "c": "A boy sitting in a consultation room talking with a doctor seated beside a desk",
                },
                "correct": "b",
            },
            {
                "q": 6,
                "stem": "Which book can the girl collect today?",
                "alts": {
                    "a": "A book cover featuring an illustration of a castle with towers",
                    "b": "A book cover featuring an illustration of a striped tiger",
                    "c": "A book cover featuring an illustration of a dress with scissors and a measuring tape",
                },
                "correct": "a",
            },
            {
                "q": 7,
                "stem": "Which sport is the boy going to try?",
                "alts": {
                    "a": "A person swinging a golf club on an open course",
                    "b": "Players wearing striped shirts playing rugby on a field",
                    "c": "Players wearing helmets and pads playing ice hockey on a rink",
                },
                "correct": "c",
            },
        ],
        "part2": [
            {
                "q": 8,
                "stem": "You will hear two friends talking about a play. Why did the girl leave the theatre early?",
                "options": {
                    "a": "She felt unwell.",
                    "b": "She hated the play.",
                    "c": "She had an appointment.",
                },
                "correct": "a",
            },
            {
                "q": 9,
                "stem": "You will hear two friends talking about the food at a school party. They agree that",
                "options": {
                    "a": "there was lots of variety.",
                    "b": "everything there was tasty.",
                    "c": "the food they took was popular.",
                },
                "correct": "b",
            },
            {
                "q": 10,
                "stem": "You will hear two friends talking about a soccer match they both watched on TV. Why was the boy disappointed?",
                "options": {
                    "a": "The team he supports lost.",
                    "b": "His favourite player was injured.",
                    "c": "The quality of the match was bad.",
                },
                "correct": "c",
            },
            {
                "q": 11,
                "stem": "You will hear two friends talking about a new science building at their school. They agree that",
                "options": {
                    "a": "it looks great from the outside.",
                    "b": "the equipment is very good.",
                    "c": "it is very well decorated.",
                },
                "correct": "a",
            },
            {
                "q": 12,
                "stem": "You will hear a girl talking about a blog she has started writing. How does she feel about it?",
                "options": {
                    "a": "delighted that other people like it",
                    "b": "surprised it was so easy to set up",
                    "c": "satisfied with its appearance",
                },
                "correct": "a",
            },
            {
                "q": 13,
                "stem": "You will hear a girl telling her friend about learning Chinese. The boy suggests that the girl should",
                "options": {
                    "a": "use websites to help her.",
                    "b": "find a conversation class.",
                    "c": "buy a good textbook.",
                },
                "correct": "b",
            },
        ],
        "part3": {
            "title": "My acting club",
            "intro": "You will hear a student giving some information to his class about an acting club he's a member of.",
            "paragraphs": [
                "You will hear a student giving some information to his class about an acting club he's a member of.",
                "Teacher: Appeared on TV as a (14) ____",
                "Has mostly appeared in (15) ____ shows",
                "Sessions: First part - using your (16) ____ well",
                "Second part - practising performance skills",
                "Take place at the (17) ____",
                "Acting Club play: Called '(18) ____'",
                "First performance - on (19) ____",
            ],
            "items": [
                {"q": 14, "stem": "Teacher: Appeared on TV as a ____", "maxWords": 2, "accepted": ["farmer"]},
                {"q": 15, "stem": "Has mostly appeared in ____ shows", "maxWords": 2, "accepted": ["comedy"]},
                {"q": 16, "stem": "Sessions: First part - using your ____ well", "maxWords": 2, "accepted": ["voice"]},
                {"q": 17, "stem": "Take place at the ____", "maxWords": 2, "accepted": ["university"]},
                {"q": 18, "stem": "Acting Club play: Called '____'", "maxWords": 3, "accepted": ["The Passenger", "Passenger"]},
                {
                    "q": 19,
                    "stem": "First performance - on ____",
                    "maxWords": 4,
                    "accepted": ["20 July", "20th July", "July 20", "July 20th", "20th of July"],
                },
            ],
        },
        "part4": {
            "intro": "You will hear an interview with a girl called Jasmine, talking about her experiences of flying a plane.",
            "items": [
                {
                    "q": 20,
                    "stem": "Why did Jasmine decide to try a flying experience day?",
                    "options": {
                        "a": "Someone recommended it.",
                        "b": "She wants to become a pilot.",
                        "c": "To see her area from high up.",
                    },
                    "correct": "c",
                },
                {
                    "q": 21,
                    "stem": "How did Jasmine feel at the beginning of the flying experience day?",
                    "options": {
                        "a": "nervous about making mistakes",
                        "b": "worried about how small the plane was",
                        "c": "disappointed with the arrangements",
                    },
                    "correct": "b",
                },
                {
                    "q": 22,
                    "stem": "What did Jasmine think about the training she did before the flight?",
                    "options": {
                        "a": "It was badly presented.",
                        "b": "It was done too quickly.",
                        "c": "Some of it wasn't useful.",
                    },
                    "correct": "a",
                },
                {
                    "q": 23,
                    "stem": "Jasmine says that during the flight her instructor",
                    "options": {
                        "a": "said very little.",
                        "b": "stayed very calm.",
                        "c": "joked with her a lot.",
                    },
                    "correct": "c",
                },
                {
                    "q": 24,
                    "stem": "Jasmine says that the flight",
                    "options": {
                        "a": "made her feel tired.",
                        "b": "seemed to last a long time.",
                        "c": "was better than she had hoped.",
                    },
                    "correct": "b",
                },
                {
                    "q": 25,
                    "stem": "Which experience day would Jasmine like to try most?",
                    "options": {
                        "a": "horse riding",
                        "b": "deep-sea fishing",
                        "c": "sports car driving",
                    },
                    "correct": "c",
                },
            ],
        },
    },
    {
        "sourceId": "L04",
        "testNumber": 4,
        "slug": "listening-test-04",
        "title": "Listening Practice Test 4",
        "part1": [
            {
                "q": 1,
                "stem": "Which coat did the girl buy?",
                "alts": {
                    "a": "A long double-breasted belted trench coat with lapels",
                    "b": "A short jacket with a furry collar, wide lapels, and a waist belt",
                    "c": "A short jacket with a furry collar, wide lapels, and two large front buttons without a belt",
                },
                "correct": "b",
            },
            {
                "q": 2,
                "stem": "Which musical instrument would the boy prefer to learn?",
                "alts": {
                    "a": "A grand piano with its lid propped open",
                    "b": "A drum kit with bass drum, tom-toms, cymbals, and stool",
                    "c": "An acoustic guitar angled across the frame",
                },
                "correct": "c",
            },
            {
                "q": 3,
                "stem": "What does the girl miss about her old apartment?",
                "alts": {
                    "a": "A wooden fireplace mantelpiece framing burning logs",
                    "b": "An apartment balcony with glass railings, a round table, and chairs overlooking a street",
                    "c": "A furnished bedroom with a bed, a desk with a laptop, and a bookcase",
                },
                "correct": "b",
            },
            {
                "q": 4,
                "stem": "Which sport does the boy not do any more?",
                "alts": {
                    "a": "Players playing basketball on an outdoor court under a hoop",
                    "b": "Players wearing sports kit holding hockey sticks on a pitch",
                    "c": "Two players holding paddles playing table tennis across a net",
                },
                "correct": "a",
            },
            {
                "q": 5,
                "stem": "Who has won the school poetry competition?",
                "alts": {
                    "a": "A standing young man wearing a shirt, tie, and dark trousers with shoulder-length hair",
                    "b": "A standing young man wearing a hooded sweatshirt and jeans with shoulder-length hair",
                    "c": "A standing young man wearing a shirt, tie, and dark trousers with short hair",
                },
                "correct": "a",
            },
            {
                "q": 6,
                "stem": "Which programme is on TV next?",
                "alts": {
                    "a": "A television screen showing giraffes walking near flat-topped trees",
                    "b": "A television screen showing a presenter at a desk interviewing two guests",
                    "c": "A television screen showing a conductor leading an orchestra",
                },
                "correct": "b",
            },
            {
                "q": 7,
                "stem": "What present is the girl going to buy for her mum's birthday?",
                "alts": {
                    "a": "A wrapped bouquet of flowers tied with a ribbon",
                    "b": "A beaded necklace with a round pendant",
                    "c": "A book cover showing a figure standing on a cliff beside the sea",
                },
                "correct": "c",
            },
        ],
        "part2": [
            {
                "q": 8,
                "stem": "You will hear two friends talking about travelling into the town centre. Why does the girl prefer taking the bus to the town centre?",
                "options": {
                    "a": "There's a bus stop near her home.",
                    "b": "She meets someone she knows on it.",
                    "c": "The service is very frequent.",
                },
                "correct": "b",
            },
            {
                "q": 9,
                "stem": "You will hear two friends talking about a music video they've seen. The friends agree that",
                "options": {
                    "a": "the song is excellent.",
                    "b": "the dancing is original.",
                    "c": "the video is well made.",
                },
                "correct": "c",
            },
            {
                "q": 10,
                "stem": "You will hear two friends talking about buying a mobile phone. The boy thinks the girl should",
                "options": {
                    "a": "get the newest model.",
                    "b": "go to the phone shop.",
                    "c": "look at lots of reviews.",
                },
                "correct": "c",
            },
            {
                "q": 11,
                "stem": "You will hear two friends talking about school. The girl is feeling pleased because she",
                "options": {
                    "a": "was given a reward for her school work.",
                    "b": "was chosen to play in a sports match.",
                    "c": "got a high mark for her homework.",
                },
                "correct": "a",
            },
            {
                "q": 12,
                "stem": "You will hear a boy telling his friend about a family visit to some relatives. How did he feel about it?",
                "options": {
                    "a": "worried that he annoyed someone",
                    "b": "upset that they stayed so long",
                    "c": "sorry when they had to leave",
                },
                "correct": "c",
            },
            {
                "q": 13,
                "stem": "You will hear two friends talking about a new swimming pool. What did the girl like best about it?",
                "options": {
                    "a": "The water is very warm.",
                    "b": "There are fun things to do.",
                    "c": "Lots of young people use it.",
                },
                "correct": "b",
            },
        ],
        "part3": {
            "title": "Science museum visit",
            "intro": "You will hear a student called Matilde giving a presentation to her class about a science museum she visited.",
            "paragraphs": [
                "You will hear a student called Matilde giving a presentation to her class about a science museum she visited.",
                "Matilde's favourite room contained displays about (14) ____",
                "The (15) ____ exhibition is currently closed.",
                "Matilde made a (16) ____ at the museum.",
                "The shop had a really good range of (17) ____",
                "The guided tour lasts for (18) ____ minutes.",
                "Visitors must use the entrance on (19) ____ Road.",
            ],
            "items": [
                {"q": 14, "stem": "Matilde's favourite room contained displays about ____", "maxWords": 2, "accepted": ["energy"]},
                {"q": 15, "stem": "The ____ exhibition is currently closed.", "maxWords": 2, "accepted": ["health"]},
                {"q": 16, "stem": "Matilde made a ____ at the museum.", "maxWords": 2, "accepted": ["rocket"]},
                {"q": 17, "stem": "The shop had a really good range of ____", "maxWords": 3, "accepted": ["chemistry sets"]},
                {"q": 18, "stem": "The guided tour lasts for ____ minutes.", "maxWords": 2, "accepted": ["80", "eighty"]},
                {"q": 19, "stem": "Visitors must use the entrance on ____ Road.", "maxWords": 2, "accepted": ["Lockhart"]},
            ],
        },
        "part4": {
            "intro": "You will hear an interview with a 17-year-old boy called Erik who went cycling across the USA with his dad.",
            "items": [
                {
                    "q": 20,
                    "stem": "Erik and his dad wanted to do a long cycle ride to",
                    "options": {
                        "a": "make money for charity.",
                        "b": "break their usual routine.",
                        "c": "spend lots of time together.",
                    },
                    "correct": "b",
                },
                {
                    "q": 21,
                    "stem": "Why did they choose to cycle in the USA and not in other countries?",
                    "options": {
                        "a": "To avoid difficulties with language.",
                        "b": "They thought it would be safer.",
                        "c": "It was easier to organise.",
                    },
                    "correct": "c",
                },
                {
                    "q": 22,
                    "stem": "How did Erik feel as they were setting off?",
                    "options": {
                        "a": "surprised at how relaxed they were",
                        "b": "excited about all the things they'd see",
                        "c": "nervous they wouldn't succeed",
                    },
                    "correct": "a",
                },
                {
                    "q": 23,
                    "stem": "Erik's favourite days were those on which",
                    "options": {
                        "a": "they didn't cycle as far as usual.",
                        "b": "the weather was warm and dry.",
                        "c": "they had a chance to be sociable.",
                    },
                    "correct": "c",
                },
                {
                    "q": 24,
                    "stem": "Erik says that during the ride, he and his dad",
                    "options": {
                        "a": "talked about many personal issues.",
                        "b": "became comfortable with silence.",
                        "c": "disagreed about many things.",
                    },
                    "correct": "b",
                },
                {
                    "q": 25,
                    "stem": "In the future, Erik plans to",
                    "options": {
                        "a": "start taking part in races.",
                        "b": "go on another long ride.",
                        "c": "only cycle during his free time.",
                    },
                    "correct": "a",
                },
            ],
        },
    },
]


def build_test_payload(spec: dict, manifest_entries: list[dict]) -> dict:
    slug = spec["slug"]
    source_id = spec["sourceId"]
    t_num = spec["testNumber"]

    part_audio_keys = {}
    for p_num in range(1, 5):
        part_key = f"part-{p_num}"
        obj_key = audio_object_key(slug, part_key)
        part_audio_keys[part_key] = obj_key
        filename = f"Test {t_num} - Part {p_num}.mp3"
        local_path = WORK_AUDIO_DIR / filename if (t_num in (3, 4) and p_num == 4) else RAW_AUDIO_DIR / filename
        if not local_path.exists():
            raise FileNotFoundError(f"Missing listening audio file: {local_path}")
        manifest_entries.append(
            {
                "objectKey": obj_key,
                "assetKind": "audio",
                "mimeType": "audio/mpeg",
                "localPath": str(local_path.relative_to(ROOT)).replace("\\", "/"),
                "sizeBytes": local_path.stat().st_size,
                "durationMs": probe_duration_ms(local_path),
                "exerciseSlug": slug,
                "partKey": part_key,
                "sourceId": f"A{t_num}{p_num}",
            }
        )

    parts = [
        {
            "partKey": "part-1",
            "position": 1,
            "title": "Part 1: Questions 1–7",
            "instructions": "For each question, choose the correct picture (A, B, or C).",
            "stimulus": {"kind": "none"},
            "audioObjectKey": part_audio_keys["part-1"],
        },
        {
            "partKey": "part-2",
            "position": 2,
            "title": "Part 2: Questions 8–13",
            "instructions": "You will hear six short dialogues. For each question, choose the correct answer (A, B, or C).",
            "stimulus": {"kind": "none"},
            "audioObjectKey": part_audio_keys["part-2"],
        },
        {
            "partKey": "part-3",
            "position": 3,
            "title": "Part 3: Questions 14–19",
            "instructions": "Listen and write one or two words or a number or a date or a time in each gap.",
            "stimulus": {
                "kind": "passage",
                "title": spec["part3"]["title"],
                "paragraphs": spec["part3"]["paragraphs"],
            },
            "audioObjectKey": part_audio_keys["part-3"],
        },
        {
            "partKey": "part-4",
            "position": 4,
            "title": "Part 4: Questions 20–25",
            "instructions": "For each question, choose the correct answer (A, B, or C).",
            "stimulus": {
                "kind": "passage",
                "title": f"Test {t_num} Interview",
                "paragraphs": [spec["part4"]["intro"]],
            },
            "audioObjectKey": part_audio_keys["part-4"],
        },
    ]

    items = []

    for q_spec in spec["part1"]:
        q = q_spec["q"]
        options = []
        for opt in ("a", "b", "c"):
            img_file = WORK_IMAGE_DIR / f"{source_id}-q{q:02d}-{opt}.png"
            if not img_file.exists():
                raise FileNotFoundError(f"Missing cropped image: {img_file}")
            img_key = image_object_key(slug, q, opt)
            manifest_entries.append(
                {
                    "objectKey": img_key,
                    "assetKind": "image",
                    "mimeType": "image/png",
                    "localPath": str(img_file.relative_to(ROOT)).replace("\\", "/"),
                    "sizeBytes": img_file.stat().st_size,
                    "durationMs": None,
                    "exerciseSlug": slug,
                    "partKey": "part-1",
                    "itemStableKey": f"{source_id.lower()}-q{q:02d}",
                    "slotKey": opt,
                    "sourceId": source_id,
                }
            )
            options.append(
                {
                    "id": opt,
                    "label": opt.upper(),
                    "imageObjectKey": img_key,
                    "imageAlt": q_spec["alts"][opt],
                }
            )
        items.append(
            {
                "stableKey": f"{source_id.lower()}-q{q:02d}",
                "partKey": "part-1",
                "position": q,
                "itemKind": "question",
                "content": {
                    "kind": "single_choice",
                    "stem": q_spec["stem"],
                    "options": options,
                },
                "sourceRef": {
                    "sourceId": source_id,
                    "page": page_for_question(q),
                    "questionNumber": q,
                    "trackPart": "Part 1",
                },
                "answerKey": {
                    "answer": {"correctOptionId": q_spec["correct"]},
                    "scoringConfig": {"mode": "exact_option"},
                },
            }
        )

    for q_spec in spec["part2"]:
        q = q_spec["q"]
        items.append(
            {
                "stableKey": f"{source_id.lower()}-q{q:02d}",
                "partKey": "part-2",
                "position": q,
                "itemKind": "question",
                "content": {
                    "kind": "single_choice",
                    "stem": q_spec["stem"],
                    "options": [
                        {"id": opt, "label": opt.upper(), "text": q_spec["options"][opt]}
                        for opt in ("a", "b", "c")
                    ],
                },
                "sourceRef": {
                    "sourceId": source_id,
                    "page": page_for_question(q),
                    "questionNumber": q,
                    "trackPart": "Part 2",
                },
                "answerKey": {
                    "answer": {"correctOptionId": q_spec["correct"]},
                    "scoringConfig": {"mode": "exact_option"},
                },
            }
        )

    for q_spec in spec["part3"]["items"]:
        q = q_spec["q"]
        items.append(
            {
                "stableKey": f"{source_id.lower()}-q{q:02d}",
                "partKey": "part-3",
                "position": q,
                "itemKind": "question",
                "content": {
                    "kind": "short_text",
                    "stem": q_spec["stem"],
                    "maxWords": q_spec["maxWords"],
                },
                "sourceRef": {
                    "sourceId": source_id,
                    "page": page_for_question(q),
                    "questionNumber": q,
                    "trackPart": "Part 3",
                },
                "answerKey": {
                    "answer": {"acceptedAnswers": q_spec["accepted"]},
                    "scoringConfig": {
                        "mode": "normalized_text",
                        "ignoreCase": True,
                        "ignorePunctuation": True,
                        "trimWhitespace": True,
                    },
                },
            }
        )

    for q_spec in spec["part4"]["items"]:
        q = q_spec["q"]
        items.append(
            {
                "stableKey": f"{source_id.lower()}-q{q:02d}",
                "partKey": "part-4",
                "position": q,
                "itemKind": "question",
                "content": {
                    "kind": "single_choice",
                    "stem": q_spec["stem"],
                    "options": [
                        {"id": opt, "label": opt.upper(), "text": q_spec["options"][opt]}
                        for opt in ("a", "b", "c")
                    ],
                },
                "sourceRef": {
                    "sourceId": source_id,
                    "page": page_for_question(q),
                    "questionNumber": q,
                    "trackPart": "Part 4",
                },
                "answerKey": {
                    "answer": {"correctOptionId": q_spec["correct"]},
                    "scoringConfig": {"mode": "exact_option"},
                },
            }
        )

    return {
        "courseSlug": "b1-preliminary",
        "skillCode": "LISTENING",
        "exerciseType": "listening_test",
        "slug": slug,
        "title": spec["title"],
        "instructions": "Listen to each recording carefully and answer questions 1–25. You can move between parts and control playback from the active part bar.",
        "difficulty": "B1",
        "contentVersion": "1.0.0",
        "settings": SETTINGS,
        "source": SOURCE_META,
        "parts": parts,
        "items": items,
    }


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest_entries: list[dict] = []

    for spec in TESTS:
        payload = build_test_payload(spec, manifest_entries)
        out_path = OUT_DIR / f"{spec['slug']}.json"
        out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Wrote {out_path.relative_to(ROOT)} ({len(payload['items'])} items)")

    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.write_text(
        json.dumps({"assets": manifest_entries}, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    audio_count = sum(1 for a in manifest_entries if a["assetKind"] == "audio")
    image_count = sum(1 for a in manifest_entries if a["assetKind"] == "image")
    print(f"Wrote {MANIFEST_PATH.relative_to(ROOT)} ({audio_count} audio, {image_count} images)")


if __name__ == "__main__":
    main()
