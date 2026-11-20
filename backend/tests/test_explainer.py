import json

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
SOURCE = (
    "Each block stores the hash of the previous block. If someone edits an old block, "
    "its hash changes, so the next block no longer matches, and every block after it breaks."
)
BODY = {"pieceLabel": "Hash chaining", "sourceSentence": SOURCE, "missingPiece": "Why later blocks break"}


def actor(i: int, **over) -> dict:
    return {"id": f"a{i}", "shape": "chain_link", "color": "blue", "position": [i % 5, 0, 0], **over}


def step(actors: list[dict], moves: list[dict] | None = None, caption: str = "A link holds the next one") -> dict:
    return {"caption": caption, "actors": actors, "moves": moves or []}


def script(steps: list[dict]) -> dict:
    return {"title": "Hash chain", "steps": steps}


def valid_script() -> dict:
    return script(
        [
            step([actor(1), actor(2)]),
            step([actor(3)], [{"actorId": "a1", "to": [1, 2, 0], "ms": 800}]),
            step([], [{"actorId": "a3", "to": [-2, 0, 1], "ms": 1500}]),
        ]
    )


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


def post(llm, raw) -> dict:
    llm["text"] = json.dumps(raw)
    res = client.post("/explainer", json=BODY)
    assert res.status_code == 200
    return res.json()


def assert_fallback(data: dict) -> None:
    assert data["provider"] == "rules"
    assert len(data["steps"]) == 1
    step0 = data["steps"][0]
    assert [a["shape"] for a in step0["actors"]] == ["box"]
    assert step0["caption"] == SOURCE[:90].rstrip()
    assert len(step0["caption"]) <= 90
    assert step0["moves"] == []


def test_explainer_valid_script_passes_through(llm):
    data = post(llm, valid_script())
    assert data["provider"] == "gemini"
    assert len(data["steps"]) == 3
    assert data["title"] == "Hash chain"


def test_explainer_schema_limits(llm):
    nine = script([step([actor(i) for i in range(1, 4)]), step([actor(i) for i in range(4, 7)]), step([actor(i) for i in range(7, 10)])])
    assert_fallback(post(llm, nine))


@pytest.mark.parametrize(
    "bad",
    [
        script([step([actor(1)]), step([actor(2)])]),
        script([step([]), step([actor(1)]), step([actor(2)])]),
        script([step([actor(1)], [{"actorId": "a" * 33, "to": [0, 0, 0], "ms": 500}]), step([]), step([])]),
        script([step([actor(i)]) for i in range(1, 7)]),
        script([step([actor(1)]), step([actor(1)]), step([actor(2)])]),
        script([step([actor(1, position=[6, 0, 0])]), step([]), step([])]),
        script([step([actor(1)], caption="x" * 91), step([]), step([])]),
        script([step([actor(1)], [{"actorId": "a1", "to": [0, 0, 0], "ms": 1501}]), step([]), step([])]),
        script([step([actor(1)], [{"actorId": "ghost", "to": [0, 0, 0], "ms": 500}]), step([]), step([])]),
        script([step([actor(1, shape="cube")]), step([]), step([])]),
        script([step([actor(1, color="pink")]), step([]), step([])]),
    ],
)
def test_explainer_invalid_scripts_fall_back(llm, bad):
    assert_fallback(post(llm, bad))


def test_explainer_fallback_shape(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    res = client.post("/explainer", json={"pieceLabel": "Hash chaining", "sourceSentence": SOURCE})
    assert res.status_code == 200
    data = res.json()
    assert_fallback(data)
    assert data["title"] == "Hash chaining"
    assert data["steps"][0]["actors"][0]["position"] == [0, 0, 0]


def test_explainer_prompt_uses_source_and_missing_piece(llm):
    post(llm, valid_script())
    assert SOURCE in llm["prompt"]
    assert "Why later blocks break" in llm["prompt"]
    assert "chain_link" in llm["prompt"]


def test_explainer_request_limits():
    assert client.post("/explainer", json={"pieceLabel": "", "sourceSentence": SOURCE}).status_code == 422
    assert client.post("/explainer", json={"pieceLabel": "x", "sourceSentence": "y" * 601}).status_code == 422
