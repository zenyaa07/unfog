import json
import re
from functools import cache
from pathlib import Path

PACK_DIR = Path(__file__).parent / "packs"
PROVIDER = "prepared"


@cache
def packs() -> tuple[dict, ...]:
    return tuple(json.loads(f.read_text(encoding="utf-8")) for f in sorted(PACK_DIR.glob("*.json")))


def norm(text: str) -> str:
    text = text.replace("’", "'").replace("‘", "'").replace("–", "-").replace("—", "-")
    return " ".join(text.lower().split())


def find_pack(*texts: str) -> dict | None:
    blob = norm(" ".join(texts))
    return next((p for p in packs() if any(t in blob for t in p["triggers"])), None)


def part_for(label: str = "", source: str = "") -> dict | None:
    src, lab = norm(source), norm(label)
    all_parts = [part for pack in packs() for part in pack["parts"]]
    # A paraphrased page sentence still maps by label, so the offline path never drops to the thin rules reply.
    return next((p for p in all_parts if src and src == norm(p["source"])), None) or next(
        (p for p in all_parts if lab and lab == norm(p["label"])), None
    )


def piece_id(part: dict) -> str:
    return f"p-turbofan-{part['id']}"


NEGATORS = re.compile(r"\b(not|no|never|doesn't|doesnt|don't|dont|isn't|isnt|won't|wont|rather than|instead of)\b")


# Words browser speech-to-text commonly mishears in these answers.
SOUNDS_LIKE = {
    "shaft": ["shop", "shift", "shaped", "chef"],
    "low": ["hello", "lo", "lol"],
    "high": ["hi", "height", "hight"],
    "surge": ["search", "serge", "sergeant"],
    "spool": ["school", "spoon"],
    "nozzle": ["nostril", "muzzle"],
    "burner": ["banner", "burger"],
    "bypass": ["by pass", "buy pass"],
}


def phrase_pattern(phrase: str) -> str:
    words = norm(phrase).split(" ")
    return r"\s".join("(?:" + "|".join([re.escape(w), *(re.escape(a) + r"\b" for a in SOUNDS_LIKE.get(w, []))]) + ")" for w in words)


def phrase_matches(phrase: str, text: str) -> list[re.Match]:
    return list(re.finditer(r"\b" + phrase_pattern(phrase), text))


def has_phrase(phrases: list[str], text: str) -> bool:
    return any(phrase_matches(ph, text) for ph in phrases)


def negated(text: str, start: int) -> bool:
    return bool(NEGATORS.search(" ".join(text[:start].split()[-3:])))


def grade(part: dict, answer: str) -> tuple[str, dict | None]:
    text = norm(answer)
    missing = [f for f in part["facts"] if not has_phrase(f["phrases"], text)]
    # Spoken answers often drop one idea; most key ideas present is enough.
    if 3 * (len(part["facts"]) - len(missing)) >= 2 * len(part["facts"]):
        return "understood", None
    return ("partly" if len(missing) < len(part["facts"]) else "not_yet"), missing[0]


def misconception(part: dict, answer: str) -> dict | None:
    text = norm(answer)
    return next(
        (m for m in part.get("misconceptions", []) if any(not negated(text, hit.start()) for ph in m["phrases"] for hit in phrase_matches(ph, text))),
        None,
    )


def norm_with_map(text: str) -> tuple[str, list[int]]:
    # Same folding as norm(), but remembers which original index each kept char came from.
    out: list[str] = []
    idx: list[int] = []
    pending_space = False
    for i, ch in enumerate(text):
        ch = {"’": "'", "‘": "'", "–": "-", "—": "-"}.get(ch, ch)
        if ch.isspace():
            pending_space = bool(out)
            continue
        if pending_space:
            out.append(" ")
            idx.append(i)
            pending_space = False
        for low in ch.lower():
            out.append(low)
            idx.append(i)
    return "".join(out), idx


def word_bounds(text: str, start: int, end: int) -> tuple[int, int]:
    def inside(ch: str) -> bool:
        return ch.isalnum() or ch in "'-_"

    while start > 0 and inside(text[start - 1]):
        start -= 1
    while end < len(text) and inside(text[end]):
        end += 1
    return start, end


def merge_spans(spans: list[tuple[int, int, str]]) -> list[tuple[int, int, str]]:
    wrong = merge_kind([s for s in spans if s[2] == "wrong"])
    right = [r for r in merge_kind([s for s in spans if s[2] == "right"]) if not any(r[0] < w[1] and w[0] < r[1] for w in wrong)]
    return sorted(wrong + right)


def merge_kind(spans: list[tuple[int, int, str]]) -> list[tuple[int, int, str]]:
    merged: list[tuple[int, int, str]] = []
    for start, end, kind in sorted(spans):
        if merged and start < merged[-1][1]:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]), kind)
        else:
            merged.append((start, end, kind))
    return merged


def highlights(part: dict, transcript: str) -> list[dict]:
    text, idx = norm_with_map(transcript)
    if not text:
        return []
    found: list[tuple[int, int, str]] = []

    def add(hit: re.Match, kind: str) -> None:
        start, end = word_bounds(transcript, idx[hit.start()], idx[hit.end() - 1] + 1)
        found.append((start, end, kind))

    for fact in part["facts"]:
        for ph in fact["phrases"]:
            for hit in phrase_matches(ph, text):
                add(hit, "right")
    for m in part.get("misconceptions", []):
        for ph in m["phrases"]:
            for hit in phrase_matches(ph, text):
                if not negated(text, hit.start()):
                    add(hit, "wrong")
    return [{"text": transcript[s:e], "kind": k} for s, e, k in merge_spans(found)]
