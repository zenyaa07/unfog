import json

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def green(i: int, **over) -> dict:
    return {
        "label": f"Idea {i}",
        "sourceId": f"s{i}",
        "sourceText": f"Source sentence number {i} explains the idea.",
        "url": f"https://example.com/{i}",
        "transcript": f"I said idea {i} works like this.",
        **over,
    }


def body(n_green: int = 3, red: list[str] | None = None) -> dict:
    return {"question": "How does a blockchain work?", "greenPieces": [green(i) for i in range(1, n_green + 1)], "redPieces": red or []}


@pytest.fixture
def llm(monkeypatch):
    from app import llm as llm_module

    monkeypatch.setenv("GEMINI_API_KEY", "g")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    holder = {"text": ""}

    async def fake_gemini(prompt, audio_b64, audio_mime):
        holder["prompt"] = prompt
        return holder["text"]

    monkeypatch.setattr(llm_module, "_gemini", fake_gemini)
    return holder


def post(llm, request: dict, raw) -> dict:
    llm["text"] = json.dumps(raw)
    res = client.post("/til", json=request)
    assert res.status_code == 200
    return res.json()


def test_til_passes_traced_lines(llm):
    data = post(llm, body(3, ["Mining"]), {"lines": [{"text": f"I learnt {i}", "sourceId": f"s{i}"} for i in (1, 2, 3)]})
    assert data["provider"] == "gemini"
    assert [l["sourceId"] for l in data["lines"]] == ["s1", "s2", "s3"]
    assert data["stillRed"] == ["Mining"]


def test_til_drops_untraced_lines(llm):
    data = post(
        llm,
        body(3),
        {"lines": [{"text": "a", "sourceId": "s1"}, {"text": "made up", "sourceId": "nope"}, {"text": "b", "sourceId": "s2"}]},
    )
    assert [l["sourceId"] for l in data["lines"]] == ["s1", "s2"]


def test_til_max_five(llm):
    data = post(llm, body(7), {"lines": [{"text": f"line {i}", "sourceId": f"s{i}"} for i in range(1, 8)]})
    assert len(data["lines"]) == 5


def test_til_long_text_is_clipped(llm):
    data = post(llm, body(3), {"lines": [{"text": "x" * 300, "sourceId": "s1"}]})
    assert len(data["lines"][0]["text"]) <= 120


def test_til_all_untraced_falls_back_to_rules(llm):
    data = post(llm, body(3), {"lines": [{"text": "made up", "sourceId": "nope"}]})
    assert data["provider"] == "rules"
    assert [l["sourceId"] for l in data["lines"]] == ["s1", "s2", "s3"]


def test_til_rules_fallback_on_bad_json(llm):
    llm["text"] = "not json"
    res = client.post("/til", json=body(7, ["Mining"]))
    data = res.json()
    assert data["provider"] == "rules"
    assert len(data["lines"]) == 5
    assert data["lines"][0]["text"].startswith("Idea 1: Source sentence number 1")
    assert all(len(l["text"]) <= 120 for l in data["lines"])
    assert data["stillRed"] == ["Mining"]


def test_til_no_green_pieces_gives_no_lines(llm):
    data = post(llm, body(0, ["Mining"]), {"lines": []})
    assert data["lines"] == []
    assert data["stillRed"] == ["Mining"]


def test_til_prompt_has_student_words_and_source(llm):
    post(llm, body(1), {"lines": [{"text": "a", "sourceId": "s1"}]})
    assert "I said idea 1 works like this." in llm["prompt"]
    assert "Source sentence number 1 explains the idea." in llm["prompt"]


@pytest.mark.parametrize(
    "bad",
    [
        {**body(1), "question": "q" * 301},
        {**body(1), "greenPieces": [green(i) for i in range(21)]},
        {**body(1), "redPieces": ["r"] * 21},
        {**body(1), "greenPieces": [green(1, sourceText="s" * 601)]},
        {**body(1), "greenPieces": [green(1, transcript="t" * 2001)]},
        {**body(1), "greenPieces": [green(1, label="l" * 61)]},
        {**body(1), "greenPieces": [green(1, url="javascript:alert(1)")]},
        {**body(1), "redPieces": ["r" * 61]},
    ],
)
def test_til_request_limits(bad):
    assert client.post("/til", json=bad).status_code == 422


def test_til_empty_url_allowed(llm):
    request = {**body(1), "greenPieces": [green(1, url="")]}
    data = post(llm, request, {"lines": [{"text": "a", "sourceId": "s1"}]})
    assert len(data["lines"]) == 1


GOALS = [{"id": "g1", "text": "Explain hash links"}, {"id": "g2", "text": "Describe mining"}]


def test_til_goal_id_kept_when_in_request(llm):
    request = {**body(2), "goals": GOALS}
    data = post(llm, request, {"lines": [{"text": "a", "sourceId": "s1", "goalId": "g2"}, {"text": "b", "sourceId": "s2"}]})
    assert [l["goalId"] for l in data["lines"]] == ["g2", ""]


def test_til_unknown_goal_id_becomes_empty(llm):
    request = {**body(1), "goals": GOALS}
    data = post(llm, request, {"lines": [{"text": "a", "sourceId": "s1", "goalId": "g9"}]})
    assert data["lines"][0]["goalId"] == ""


def test_til_rules_fallback_lines_have_empty_goal_id(llm):
    llm["text"] = "not json"
    data = client.post("/til", json={**body(2), "goals": GOALS}).json()
    assert data["provider"] == "rules"
    assert [l["goalId"] for l in data["lines"]] == ["", ""]


def test_til_prompt_lists_goals(llm):
    post(llm, {**body(1), "goals": GOALS}, {"lines": [{"text": "a", "sourceId": "s1"}]})
    assert 'goalId "g1"' in llm["prompt"] and "Describe mining" in llm["prompt"]


def test_til_goals_limit():
    many = [{"id": f"g{i}", "text": "t"} for i in range(4)]
    assert client.post("/til", json={**body(1), "goals": many}).status_code == 422
