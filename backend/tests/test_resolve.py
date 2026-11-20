import math

from fastapi.testclient import TestClient

from app.main import app
from app.routes import resolve as resolve_route

client = TestClient(app)
PIECES = [
    {"id": "p1", "label": "Hash chaining", "question": "How do blocks link?"},
    {"id": "p2", "label": "Consensus", "question": "How do nodes agree?"},
]
SENTENCES = [
    {"id": "s1", "text": "Each block stores the hash of the previous block, so changing one breaks the chain."},
    {"id": "s2", "text": "The weather in Kuala Lumpur is hot and humid throughout most of the year."},
]
BODY = {"pieces": PIECES, "sentences": SENTENCES, "url": "https://example.com/a"}


def unit(cos: float) -> list[float]:
    return [cos, math.sqrt(1 - cos * cos)]


def fake_embed(cos_s1: float):
    async def fake(texts):
        out = []
        for t in texts:
            if t.startswith("Hash chaining"):
                out.append([1.0, 0.0])
            elif t.startswith("Consensus"):
                out.append([0.0, -1.0])
            elif t.startswith("Each block"):
                out.append(unit(cos_s1))
            else:
                out.append([-1.0, 0.0])
        return out

    return fake


def fake_judge(yes: bool):
    async def fake(prompt, schema, rules_fallback, **kwargs):
        out = schema(
            judgments=[
                {"pieceId": "p1", "sentenceId": "s1", "yes": yes, "why": "It explains linking."},
                {"pieceId": "p2", "sentenceId": "s1", "yes": yes, "why": "x"},
            ]
        )
        return out, "gemini"

    return fake


def test_resolve_match(monkeypatch):
    monkeypatch.setattr(resolve_route, "embed", fake_embed(0.9))
    monkeypatch.setattr(resolve_route, "complete_json", fake_judge(True))
    data = client.post("/resolve", json=BODY).json()
    assert data["provider"] == "gemini"
    assert len(data["matches"]) == 1
    m = data["matches"][0]
    assert (m["pieceId"], m["sentenceId"]) == ("p1", "s1")
    assert m["score"] >= 0.55
    assert m["why"] == "It explains linking."


def test_resolve_no_match_returns_none(monkeypatch):
    monkeypatch.setattr(resolve_route, "embed", fake_embed(0.9))
    monkeypatch.setattr(resolve_route, "complete_json", fake_judge(False))
    assert client.post("/resolve", json=BODY).json()["matches"] == []


def test_resolve_threshold_rule(monkeypatch):
    monkeypatch.setattr(resolve_route, "embed", fake_embed(0.4))
    monkeypatch.setattr(resolve_route, "complete_json", fake_judge(True))
    assert client.post("/resolve", json=BODY).json()["matches"] == []


def test_resolve_embeddings_down_uses_rules(monkeypatch):
    async def none(texts):
        return None

    async def boom(*a, **k):
        raise AssertionError("judge must not run without the cosine gate")

    monkeypatch.setattr(resolve_route, "embed", none)
    monkeypatch.setattr(resolve_route, "complete_json", boom)
    body = {
        **BODY,
        "sentences": [
            {"id": "s1", "text": "Hash chaining links each block to the previous block."},
            SENTENCES[1],
        ],
    }
    data = client.post("/resolve", json=body).json()
    assert data["provider"] == "rules"
    assert [(m["pieceId"], m["sentenceId"]) for m in data["matches"]] == [("p1", "s1")]
    assert data["trace"] == ["AI unavailable, matched by shared keywords"]


def test_resolve_rules_overlap_is_share_of_piece_words(monkeypatch):
    async def none(texts):
        return None

    monkeypatch.setattr(resolve_route, "embed", none)
    long_sentence = "Hash tables are only one of many topics covered by this long and rambling tutorial on computing."
    one_of_five_words = {**BODY, "sentences": [{"id": "s1", "text": long_sentence}]}
    assert client.post("/resolve", json=one_of_five_words).json()["matches"] == []
    two_of_five_words = {**BODY, "sentences": [{"id": "s1", "text": long_sentence + " Chaining helps."}]}
    assert len(client.post("/resolve", json=two_of_five_words).json()["matches"]) == 1


def test_resolve_rules_no_overlap(monkeypatch):
    async def none(texts):
        return None

    monkeypatch.setattr(resolve_route, "embed", none)
    data = client.post("/resolve", json=BODY).json()
    assert data["matches"] == [] and data["provider"] == "rules"
    assert data["trace"] == ["AI unavailable, matched by shared keywords"]


def test_resolve_one_match_per_piece(monkeypatch):
    async def emb(texts):
        out = []
        for t in texts:
            if t.startswith("Hash chaining"):
                out.append([1.0, 0.0])
            elif t.startswith("Consensus"):
                out.append([0.0, -1.0])
            elif t.startswith("Each block"):
                out.append(unit(0.7))
            else:
                out.append(unit(0.9))
        return out

    async def judge(prompt, schema, rules_fallback, **kwargs):
        j = [{"pieceId": "p1", "sentenceId": s, "yes": True, "why": "w"} for s in ("s1", "s2")]
        return schema(judgments=j), "groq"

    monkeypatch.setattr(resolve_route, "embed", emb)
    monkeypatch.setattr(resolve_route, "complete_json", judge)
    data = client.post("/resolve", json=BODY).json()
    assert [(m["pieceId"], m["sentenceId"]) for m in data["matches"]] == [("p1", "s2")]


def test_resolve_validates_input():
    assert client.post("/resolve", json={**BODY, "pieces": []}).status_code == 422
    big = [{"id": f"s{i}", "text": "word " * 10} for i in range(401)]
    assert client.post("/resolve", json={**BODY, "sentences": big}).status_code == 422
