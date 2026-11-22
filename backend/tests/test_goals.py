import json

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

BRIEF = "Explain how blockchain prevents fraud. Give one real example. Discuss limits."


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


def test_goals_from_llm(llm):
    llm["text"] = json.dumps({"goals": [{"id": "x", "text": f"Goal {i}"} for i in range(1, 4)]})
    res = client.post("/goals", json={"brief": BRIEF})
    assert res.status_code == 200
    data = res.json()
    assert data["provider"] == "gemini"
    assert [g["id"] for g in data["goals"]] == ["g1", "g2", "g3"]


def test_goals_long_text_is_clipped(llm):
    llm["text"] = json.dumps({"goals": [{"id": "g1", "text": "x" * 200}] * 3})
    data = client.post("/goals", json={"brief": BRIEF}).json()
    assert all(len(g["text"]) <= 90 for g in data["goals"])


def test_goals_llm_with_wrong_count_falls_back_to_rules(llm):
    llm["text"] = json.dumps({"goals": [{"id": "g1", "text": "Only one"}]})
    data = client.post("/goals", json={"brief": BRIEF}).json()
    assert data["provider"] == "rules"
    assert len(data["goals"]) == 3


def test_goals_rules_split_sentences(llm):
    llm["text"] = "not json"
    data = client.post("/goals", json={"brief": BRIEF}).json()
    assert data["provider"] == "rules"
    assert [g["id"] for g in data["goals"]] == ["g1", "g2", "g3"]
    starts = [g["text"].split()[0] for g in data["goals"]]
    assert starts == ["Explain", "Give", "Discuss"]


def test_goals_rules_one_sentence_pads_to_three(llm):
    llm["text"] = "not json"
    data = client.post("/goals", json={"brief": "Explain how blockchain prevents fraud"}).json()
    assert len(data["goals"]) == 3
    assert data["goals"][2]["text"].startswith("Find a source for:")
    assert all(len(g["text"]) <= 90 for g in data["goals"])


def test_goals_rules_split_on_commas_and_and(llm):
    llm["text"] = "not json"
    data = client.post("/goals", json={"brief": "Define hashing, describe mining and compare banks"}).json()
    assert [g["text"] for g in data["goals"]] == ["Define hashing", "describe mining", "compare banks"]


def test_goals_brief_too_long_is_422(llm):
    assert client.post("/goals", json={"brief": "x" * 2001}).status_code == 422


def test_goals_empty_brief_is_422(llm):
    assert client.post("/goals", json={"brief": ""}).status_code == 422
