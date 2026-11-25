import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import prepared
from app.main import app

client = TestClient(app)
PACK = json.loads((Path(prepared.__file__).parent / "packs" / "turbofan.json").read_text(encoding="utf-8"))
FAN = PACK["parts"][0]
TURBINE = next(p for p in PACK["parts"] if p["id"] == "turbine")
QUESTION = "Explain how a turbofan engine produces thrust. Name its main parts and what each does."


@pytest.fixture(autouse=True)
def no_keys(monkeypatch):
    for k in ("GEMINI_API_KEY", "GROQ_API_KEY", "TAVILY_API_KEY"):
        monkeypatch.delenv(k, raising=False)


def test_pack_shape():
    assert [p["id"] for p in PACK["parts"]] == ["fan", "compressor", "combustion", "turbine", "nozzle"]
    for p in PACK["parts"]:
        assert p["source"] and p["why"] and p["connect"] and p["til"]
        assert len(p["facts"]) >= 2 and all(f["phrases"] and f["followUp"] for f in p["facts"])
        assert 3 <= len(p["explainer"]) <= 5
        assert len(p["links"]) == 3 and all(l["url"].startswith("https://") for l in p["links"])
        assert 0 <= p["revise"]["answer"] < len(p["revise"]["options"])
        assert 1 <= len(p["misconceptions"]) <= 3
        asked = {p["question"], *(f["followUp"] for f in p["facts"])}
        for m in p["misconceptions"]:
            assert m["phrases"] and m["text"] and m["recheck"] not in asked


def test_find_pack_by_trigger_only():
    assert prepared.find_pack(QUESTION) is not None
    assert prepared.find_pack("https://www.mdpi.com/2226-4310/13/1/27/htm") is not None
    assert prepared.find_pack("How does a blockchain work?") is None


def test_part_lookup_by_label_or_source():
    assert prepared.part_for(label="Combustion chamber")["id"] == "combustion"
    assert prepared.part_for(label="x", source=" " + FAN["source"].replace("’", "'") + " ")["id"] == "fan"
    assert prepared.part_for(label="Hash chaining", source="Each block stores a hash.") is None
    assert prepared.part_for(label="Compressor", source="The compressor squeezes air.")["id"] == "compressor"


def test_grade_counts_key_facts():
    assert prepared.grade(TURBINE, "hot gas spins it and a shaft drives the compressor") == ("understood", None)
    verdict, missing = prepared.grade(TURBINE, "the gas makes it spin")
    assert verdict == "partly" and missing["id"] == "drives"
    assert prepared.grade(TURBINE, "I am not sure")[0] == "not_yet"


def test_split_uses_pack():
    data = client.post("/split", json={"term": "turbofan", "question": QUESTION}).json()
    assert data["provider"] == "prepared"
    assert [p["label"] for p in data["pieces"]] == ["Fan", "Compressor", "Combustion chamber", "Turbine", "Nozzle"]
    assert data["pieces"][0]["id"] == "p-turbofan-fan"
    assert not any("unavailable" in t.lower() for t in data["trace"])


def test_split_other_topic_keeps_rules():
    assert client.post("/split", json={"term": "hash chaining"}).json()["provider"] == "rules"


def test_resolve_finds_exact_sentence():
    pieces = [{"id": "p-turbofan-fan", "label": "Fan"}, {"id": "p-turbofan-turbine", "label": "Turbine"}]
    sentences = [
        {"id": "s1", "text": "Turbofan engines are a vital propulsion technology."},
        {"id": "s2", "text": FAN["source"].replace("’", "'")},
        {"id": "s3", "text": TURBINE["source"]},
    ]
    data = client.post("/resolve", json={"pieces": pieces, "sentences": sentences, "url": "https://www.mdpi.com/2226-4310/13/1/27/htm"}).json()
    assert data["provider"] == "prepared"
    got = {m["pieceId"]: (m["sentenceId"], m["why"]) for m in data["matches"]}
    assert got["p-turbofan-fan"] == ("s2", FAN["why"])
    assert got["p-turbofan-turbine"][0] == "s3"
    assert data["trace"] == []


def test_tutor_pack_can_turn_green():
    body = {"pieceLabel": "Turbine", "sourceSentence": TURBINE["source"], "transcript": "Hot gas spins the turbine and a shaft drives the compressor"}
    data = client.post("/tutor", json=body).json()
    assert data["provider"] == "prepared" and data["verdict"] == "understood"


def test_tutor_pack_follow_up_names_missing_fact():
    body = {"pieceLabel": "Turbine", "sourceSentence": TURBINE["source"], "transcript": "the gas makes it spin"}
    data = client.post("/tutor", json=body).json()
    assert data["verdict"] == "partly"
    assert data["followUp"] == TURBINE["facts"][1]["followUp"]
    assert data["missingPiece"] and "unavailable" not in data["missingPiece"].lower()
    assert data["trace"] == []


def test_tutor_pack_audio_only_asks_to_type_or_speak_again():
    body = {"pieceLabel": "Turbine", "sourceSentence": TURBINE["source"], "audioB64": "ZmFrZQ=="}
    data = client.post("/tutor", json=body).json()
    assert data["provider"] == "prepared" and data["verdict"] == "partly"


def test_question_uses_pack():
    body = {"pieceLabel": "Fan", "sourceSentence": FAN["source"], "related": [{"label": "Turbine", "sourceSentence": TURBINE["source"]}]}
    data = client.post("/tutor/question", json=body).json()
    assert data == {"question": FAN["connect"], "provider": "prepared"}


def test_til_uses_pack_lines():
    body = {"question": QUESTION, "greenPieces": [{"label": "Fan", "sourceId": "s2", "sourceText": FAN["source"]}]}
    data = client.post("/til", json=body).json()
    assert data["provider"] == "prepared"
    assert data["lines"] == [{"text": FAN["til"], "sourceId": "s2", "goalId": ""}]


def test_directions_use_checked_links():
    pieces = [{"id": "p-turbofan-fan", "label": "Fan"}, {"id": "p-turbofan-turbine", "label": "Turbine"}]
    ds = client.post("/directions", json={"question": QUESTION, "pieces": pieces, "reddestPieceId": "p-turbofan-turbine"}).json()["directions"]
    assert len(ds) == 3
    turbine_urls = {l["url"] for l in TURBINE["links"]}
    assert ds[0]["url"] in turbine_urls and ds[0]["targetPieceId"] == "p-turbofan-turbine"
    assert all(d["snippet"] for d in ds)
    assert len({d["url"] for d in ds}) == 3


def test_explainer_uses_pack_script():
    data = client.post("/explainer", json={"pieceLabel": "Fan", "sourceSentence": FAN["source"]}).json()
    assert data["provider"] == "prepared"
    assert [s["caption"] for s in data["steps"]] == FAN["explainer"]


COMPRESSOR = next(p for p in PACK["parts"] if p["id"] == "compressor")


def test_tutor_pack_detects_misconception_and_rechecks():
    body = {"pieceLabel": "Compressor", "sourceSentence": COMPRESSOR["source"], "transcript": "The compressor's main job is to heat the air up in stages and squeezes it before the burner"}
    data = client.post("/tutor", json=body).json()
    wrong = COMPRESSOR["misconceptions"][0]
    assert data["provider"] == "prepared" and data["verdict"] != "understood"
    assert data["misconception"] == wrong["text"]
    assert data["followUp"] == wrong["recheck"] != COMPRESSOR["question"]


def test_tutor_pack_correct_answer_has_no_misconception():
    body = {"pieceLabel": "Turbine", "sourceSentence": TURBINE["source"], "transcript": "Hot gas spins the turbine and a shaft drives the compressor"}
    assert client.post("/tutor", json=body).json()["misconception"] == ""


def test_tutor_pack_old_misconception_in_earlier_answer_is_not_repeated():
    body = {"pieceLabel": "Compressor", "sourceSentence": COMPRESSOR["source"], "previousAnswers": ["it heats the air"], "transcript": "it raises the pressure in stages"}
    assert client.post("/tutor", json=body).json()["misconception"] == ""


COMBUSTION = next(p for p in PACK["parts"] if p["id"] == "combustion")

MISCONCEPTION_CASES = {
    ("fan", "burns"): {
        "positive": ["the fan burns fuel and then pushes the air", "there is fuel in the fan", "the fan ignites"],
        "negated": ["I do not think the fan burns fuel", "no fuel in the fan, it only squeezes air"],
        "correct": ["the fan squeezes the air and fuel burns later in the combustor", "the fan moves air and burns nothing"],
    },
    ("fan", "allcore"): {
        "positive": ["all the air goes into the core", "all of it goes into the core"],
        "negated": ["not all the air goes into the core", "I do not think all of the air goes into the core"],
        "correct": ["most of the air goes around the core through the bypass duct"],
    },
    ("compressor", "heat"): {
        "positive": ["the compressor's main job is to heat the air", "it mainly heats the air", "the main job is temperature"],
        "negated": ["the compressor is not mainly heating the air", "I do not think its job is to heat the air"],
        "correct": ["the compressor heats the air a bit but mostly raises the pressure", "it raises the temperature and the pressure together"],
    },
    ("compressor", "speed"): {
        "positive": ["the compressor speeds up the air", "it makes the air faster"],
        "negated": ["it does not speed up the air, it squeezes it", "I do not think it accelerates the air"],
        "correct": ["the compressor squeezes the air so its pressure rises"],
    },
    ("combustion", "explode"): {
        "positive": ["the fuel explodes in the chamber", "it explodes in bursts"],
        "negated": ["it is not true that fuel explodes", "I do not think it explodes in bursts"],
        "correct": ["fuel burns steadily with a continuous flame", "there is a loud bang from the engine outside but inside it burns nonstop"],
    },
    ("turbine", "thrust"): {
        "positive": ["the turbine makes the thrust", "turbine produces thrust"],
        "negated": ["I do not think the turbine makes thrust", "it is never that the turbine creates thrust"],
        "correct": ["the turbine turns the shafts and thrust comes from the fan and nozzle"],
    },
    ("nozzle", "burns"): {
        "positive": ["the nozzle burns the gas", "the nozzle adds energy"],
        "negated": ["I do not think the nozzle adds energy", "rather than the nozzle burns fuel it only shapes the gas"],
        "correct": ["the nozzle adds no energy, it only shapes the gas so it leaves fast"],
    },
}


def test_every_misconception_has_cases():
    pack_keys = {(p["id"], m["id"]) for p in PACK["parts"] for m in p["misconceptions"]}
    assert pack_keys == set(MISCONCEPTION_CASES)


@pytest.mark.parametrize("key", sorted(MISCONCEPTION_CASES))
def test_misconception_precision(key):
    part = next(p for p in PACK["parts"] if p["id"] == key[0])
    case = MISCONCEPTION_CASES[key]
    for text in case["positive"]:
        hit = prepared.misconception(part, text)
        assert hit and hit["id"] == key[1], text
    for text in case["negated"] + case["correct"]:
        hit = prepared.misconception(part, text)
        assert not hit or hit["id"] != key[1], text


def test_fact_phrases_match_word_starts_only():
    fan = {"facts": [{"phrases": ["core"]}]}
    assert prepared.grade(fan, "the score was high")[0] == "not_yet"
    assert prepared.grade(fan, "air enters the core")[0] == "understood"
    comp = {"facts": [{"phrases": ["compress"]}]}
    for word in ("compresses", "compressed", "compression"):
        assert prepared.grade(comp, f"it {word} air")[0] == "understood"
    assert prepared.grade(comp, "uncompressed")[0] == "not_yet"


def test_thin_answer_does_not_reach_understood():
    thin = "air goes in and gas comes out"
    for part in (COMBUSTION, TURBINE):
        assert prepared.grade(part, thin)[0] != "understood"


def test_full_answers_still_reach_understood():
    assert prepared.grade(COMBUSTION, "fuel mixes with the compressed air and burns to make hot gas")[0] == "understood"
    assert prepared.grade(COMBUSTION, "kerosene is sprayed into the air and burns, producing high temperature gas")[0] == "understood"


def kinds(spans):
    return [(s["text"], s["kind"]) for s in spans]


def test_highlight_spans_expand_to_whole_words_in_transcript_casing():
    spans = prepared.highlights(TURBINE, "Hot gas Spins the turbine and a shaft drives the compressor")
    assert ("Spins", "right") in kinds(spans)
    assert all(s["text"] in "Hot gas Spins the turbine and a shaft drives the compressor" for s in spans)


def test_highlight_wrong_phrase_is_marked_and_negation_guarded():
    said = "The compressor's main job is to heat the air"
    assert ("heat", "wrong") in [(s["text"].split()[-1], s["kind"]) for s in prepared.highlights(COMPRESSOR, said)]
    spans = prepared.highlights(COMPRESSOR, "I do not think its job is to heat the air")
    assert not [s for s in spans if s["kind"] == "wrong"]


def test_highlight_spans_survive_extra_whitespace():
    text = "hot   gas\n spins it"
    spans = prepared.highlights(TURBINE, text)
    assert spans and all(s["text"] in text for s in spans)


def test_merge_spans_joins_overlaps_and_wrong_beats_right():
    merged = prepared.merge_spans([(0, 5, "right"), (3, 9, "right"), (20, 25, "right"), (22, 30, "wrong")])
    assert merged == [(0, 9, "right"), (22, 30, "wrong")]
    assert prepared.merge_spans([]) == []


def test_tutor_pack_returns_highlights():
    body = {"pieceLabel": "Compressor", "sourceSentence": COMPRESSOR["source"], "transcript": "The compressor's main job is to heat the air and it squeezes it"}
    data = client.post("/tutor", json=body).json()
    assert any(h["kind"] == "wrong" for h in data["highlights"])
    assert all(h["text"].lower() in body["transcript"].lower() for h in data["highlights"])


def test_nozzle_revise_why_text():
    nozzle = next(p for p in PACK["parts"] if p["id"] == "nozzle")
    assert nozzle["revise"]["why"] == "A smaller nozzle raises pressure behind it, so the turbine gets less pressure drop and the compressor moves toward surge."


def test_misheard_words_still_count():
    assert prepared.grade(TURBINE, "hot gas spins it and the shop drives the compressor")[0] == "understood"
    assert not prepared.phrase_matches("high", "his engine")
    assert not prepared.phrase_matches("low", "look here")


def test_two_of_three_ideas_is_enough():
    assert prepared.grade(TURBINE, "hot gas spins it and it drives the compressor")[0] == "understood"
    assert prepared.grade(TURBINE, "the gas makes it spin")[0] == "partly"


def test_goals_use_prepared_pack_offline(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    from app.routes import goals as goals_route

    async def no_ai(prompt, schema, fallback, **_):
        return fallback(), "rules"

    monkeypatch.setattr(goals_route, "complete_json", no_ai)
    data = TestClient(app).post("/goals", json={"brief": "Explain how a turbofan engine produces thrust."}).json()
    assert data["provider"] == "prepared" and len(data["goals"]) == 3
