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


def fake_grader(verdict: str, provider: str, seen: list, misconception: str = ""):
    async def fake(prompt, schema, rules_fallback, audio_b64=None, audio_mime="audio/webm"):
        seen.append({"prompt": prompt, "audio_b64": audio_b64, "audio_mime": audio_mime})
        return (
            schema(
                transcript="a hash is a fingerprint",
                verdict=verdict,
                missing_piece="Why later blocks break",
                hesitation_noticed="",
                follow_up_question="What happens to the next block?",
                misconception=misconception,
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
        "misconception": "",
        "highlights": [],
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


def test_tutor_rules_never_green_without_prepared_pack(monkeypatch):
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


RELATED = [
    {"label": "Combustion chamber", "sourceSentence": "Fuel is burned with the compressed air in the combustion chamber."},
    {"label": "Turbine", "sourceSentence": "The turbine extracts energy from the hot gas to drive the compressor."},
]
ENGINE = {"pieceLabel": "Compressor", "sourceSentence": "The compressor raises the pressure of the air."}
# Not in any prepared pack, so the offline path uses the generic connect fallback.
PUMP = {"pieceLabel": "Pump", "sourceSentence": "The pump raises the pressure of the fuel."}


def test_tutor_related_sentences_and_question_reach_prompt(monkeypatch):
    seen: list = []
    monkeypatch.setattr(tutor_route, "complete_json", fake_grader("partly", "gemini", seen))
    q = "Why must the air be compressed before the combustion chamber?"
    client.post("/tutor", json={**ENGINE, "transcript": "it squeezes air", "related": RELATED, "question": q})
    prompt = seen[0]["prompt"]
    assert all(r["sourceSentence"] in prompt and r["label"] in prompt for r in RELATED)
    assert q in prompt
    assert "at least two" in prompt


def test_tutor_without_related_keeps_single_sentence_prompt(monkeypatch):
    seen: list = []
    monkeypatch.setattr(tutor_route, "complete_json", fake_grader("partly", "gemini", seen))
    client.post("/tutor", json={**BASE, "transcript": "x"})
    assert "at least two" not in seen[0]["prompt"]


def test_tutor_rules_follow_up_names_a_related_piece(monkeypatch):
    no_keys(monkeypatch)
    data = client.post("/tutor", json={**PUMP, "transcript": "it squeezes fuel", "related": RELATED}).json()
    assert data["verdict"] == "partly"
    assert data["followUp"] == "How does the pump connect to the combustion chamber?"


def test_tutor_limits_related():
    body = {**ENGINE, "transcript": "x", "related": RELATED * 3}
    assert client.post("/tutor", json=body).status_code == 422


def fake_question(provider: str, seen: list):
    async def fake(prompt, schema, rules_fallback, audio_b64=None, audio_mime="audio/webm"):
        seen.append(prompt)
        return schema(question="Why does the turbine need the compressed air?"), provider

    return fake


def test_question_endpoint_uses_all_sentences(monkeypatch):
    seen: list = []
    monkeypatch.setattr(tutor_route, "complete_json", fake_question("gemini", seen))
    data = client.post("/tutor/question", json={**ENGINE, "related": RELATED}).json()
    assert data == {"question": "Why does the turbine need the compressed air?", "provider": "gemini"}
    assert ENGINE["sourceSentence"] in seen[0] and all(r["sourceSentence"] in seen[0] for r in RELATED)


def test_question_endpoint_rules_fallback(monkeypatch):
    no_keys(monkeypatch)
    data = client.post("/tutor/question", json={**PUMP, "related": RELATED}).json()
    assert data == {"question": "How does the pump connect to the combustion chamber?", "provider": "rules"}


def test_question_endpoint_needs_related():
    assert client.post("/tutor/question", json={**ENGINE, "related": []}).status_code == 422


def test_tutor_prompt_asks_for_misconception(monkeypatch):
    seen: list = []
    monkeypatch.setattr(tutor_route, "complete_json", fake_grader("partly", "groq", seen))
    client.post("/tutor", json={**BASE, "transcript": "x"})
    assert '"misconception"' in seen[0]["prompt"] and "different question" in seen[0]["prompt"]


def test_tutor_ai_misconception_is_returned_and_blocks_green(monkeypatch):
    wrong = "You said encryption, but the hash only fingerprints the block."
    monkeypatch.setattr(tutor_route, "complete_json", fake_grader("understood", "groq", [], wrong))
    data = client.post("/tutor", json={**BASE, "transcript": "x"}).json()
    assert data["misconception"] == wrong and data["verdict"] == "partly"


def test_tutor_rules_has_no_misconception(monkeypatch):
    no_keys(monkeypatch)
    data = client.post("/tutor", json={**BASE, "transcript": "it encrypts the block"}).json()
    assert data["provider"] == "rules" and data["misconception"] == ""


def fake_highlighter(items: list, transcript: str = "a hash is a fingerprint of the block"):
    async def fake(prompt, schema, rules_fallback, audio_b64=None, audio_mime="audio/webm"):
        return schema(transcript=transcript, verdict="partly", highlights=items), "groq"

    return fake


def test_tutor_ai_highlights_keep_only_real_substrings(monkeypatch):
    items = [
        {"text": "A Hash Is A Fingerprint", "kind": "right"},
        {"text": "it is encrypted", "kind": "wrong"},
        {"text": "of the block", "kind": "maybe"},
        {"text": "", "kind": "right"},
    ]
    monkeypatch.setattr(tutor_route, "complete_json", fake_highlighter(items))
    data = client.post("/tutor", json={**BASE, "transcript": "x"}).json()
    assert data["highlights"] == [{"text": "a hash is a fingerprint", "kind": "right"}]


def test_tutor_ai_highlights_return_transcript_casing(monkeypatch):
    monkeypatch.setattr(tutor_route, "complete_json", fake_highlighter([{"text": "a hash", "kind": "right"}], "A Hash is a fingerprint"))
    data = client.post("/tutor", json={**BASE, "transcript": "x"}).json()
    assert data["highlights"] == [{"text": "A Hash", "kind": "right"}]


def test_filter_highlights_dedupes_and_ignores_whitespace_drift():
    got = tutor_route.filter_highlights("one two  three", [{"text": "one two", "kind": "right"}, {"text": "ONE TWO", "kind": "right"}, {"text": "two three", "kind": "wrong"}])
    assert got == [{"text": "one two", "kind": "right"}]


def test_tutor_prompt_asks_for_highlights(monkeypatch):
    seen: list = []
    monkeypatch.setattr(tutor_route, "complete_json", fake_grader("partly", "groq", seen))
    client.post("/tutor", json={**BASE, "transcript": "x"})
    assert '"highlights"' in seen[0]["prompt"] and "exactly" in seen[0]["prompt"]


def test_tutor_rules_has_no_highlights(monkeypatch):
    no_keys(monkeypatch)
    data = client.post("/tutor", json={**BASE, "transcript": "it encrypts the block"}).json()
    assert data["provider"] == "rules" and data["highlights"] == []


def test_paraphrased_pack_sentence_still_gets_prepared_grading(monkeypatch):
    no_keys(monkeypatch)
    data = client.post("/tutor", json={**ENGINE, "transcript": "It spins."}).json()
    assert data["provider"] == "prepared"
    assert data["verdict"] == "not_yet" and data["followUp"]
