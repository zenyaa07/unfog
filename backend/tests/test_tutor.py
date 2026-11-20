import base64

from fastapi.testclient import TestClient

from app.main import app
from app.routes import tutor as tutor_route

client = TestClient(app)
SOURCE = (
    "Each block stores the hash of the previous block. If someone edits an old block, "
    "its hash changes, so the next block no longer matches, and every block after it breaks."
)
BASE = {"pieceLabel": "Hash chaining", "sourceSentence": SOURCE}
AUDIO = base64.b64encode(b"fake-webm-bytes").decode()
RULES_FOLLOW_UP = "Can you say it in your own words, using one example?"


def fake_grader(verdict: str, provider: str, seen: list):
    async def fake(prompt, schema, rules_fallback, audio_b64=None, audio_mime="audio/webm"):
        seen.append({"prompt": prompt, "audio_b64": audio_b64, "audio_mime": audio_mime})
        return (
            schema(
                transcript="a hash is a fingerprint",
                verdict=verdict,
                missing_piece="Why later blocks break",
                hesitation_noticed="",
                follow_up_question="What happens to the next block?",
            ),
            provider,
        )

    return fake


def no_keys(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)


def test_tutor_requires_input():
    assert client.post("/tutor", json=BASE).status_code == 422
    assert client.post("/tutor", json={**BASE, "transcript": "   "}).status_code == 422
    assert client.post("/tutor", json={**BASE, "audioB64": ""}).status_code == 422
    assert client.post("/tutor", json={"transcript": "x", "sourceSentence": SOURCE}).status_code == 422


def test_tutor_rejects_audio_over_2mb():
    big = "A" * (2 * 1024 * 1024 + 4)
    assert client.post("/tutor", json={**BASE, "audioB64": big}).status_code == 422


def test_tutor_audio_verdict(monkeypatch):
    seen: list = []
    monkeypatch.setattr(tutor_route, "complete_json", fake_grader("understood", "gemini", seen))
    data = client.post("/tutor", json={**BASE, "audioB64": AUDIO, "audioMime": "audio/webm;codecs=opus"}).json()
    assert data == {
        "transcript": "a hash is a fingerprint",
        "verdict": "understood",
        "missingPiece": "Why later blocks break",
        "followUp": "What happens to the next block?",
        "provider": "gemini",
        "trace": [],
    }
    assert seen[0]["audio_b64"] == AUDIO
    assert seen[0]["audio_mime"] == "audio/webm;codecs=opus"
    assert SOURCE in seen[0]["prompt"] and "Hash chaining" in seen[0]["prompt"]


def test_tutor_text_fallback(monkeypatch):
    seen: list = []
    monkeypatch.setattr(tutor_route, "complete_json", fake_grader("partly", "groq", seen))
    data = client.post("/tutor", json={**BASE, "transcript": "a hash is like a fingerprint"}).json()
    assert data["verdict"] == "partly" and data["provider"] == "groq"
    assert seen[0]["audio_b64"] is None
    assert "a hash is like a fingerprint" in seen[0]["prompt"]


def test_tutor_rules_never_green(monkeypatch):
    no_keys(monkeypatch)
    perfect = "If an old block is edited its hash changes, so the next block's stored hash no longer matches and every later block breaks."
    for body in ({**BASE, "transcript": perfect}, {**BASE, "audioB64": AUDIO}):
        data = client.post("/tutor", json=body).json()
        assert data["provider"] == "rules"
        assert data["verdict"] == "partly"
        assert data["followUp"] == RULES_FOLLOW_UP
        assert data["trace"] == ["AI unavailable, can't grade this yet"]


def test_tutor_rules_label_cannot_return_understood(monkeypatch):
    monkeypatch.setattr(tutor_route, "complete_json", fake_grader("understood", "rules", []))
    assert client.post("/tutor", json={**BASE, "transcript": "x"}).json()["verdict"] == "partly"


def test_tutor_follow_up_context_reaches_prompt(monkeypatch):
    seen: list = []
    monkeypatch.setattr(tutor_route, "complete_json", fake_grader("understood", "gemini", seen))
    body = {
        **BASE,
        "transcript": "the next block breaks",
        "previousAnswers": ["a hash is a fingerprint"],
        "followUpQuestion": "What happens to the next block?",
    }
    client.post("/tutor", json=body)
    prompt = seen[0]["prompt"]
    assert "a hash is a fingerprint" in prompt and "What happens to the next block?" in prompt
    assert "combined understanding across all answers" in prompt
    assert client.post("/tutor", json={**body, "previousAnswers": ["a", "b", "c"]}).status_code == 422
