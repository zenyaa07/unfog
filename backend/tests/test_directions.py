import httpx
import respx
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
TAVILY = "https://api.tavily.com/search"
PIECES = [
    {"id": "p1", "label": "Hash chaining", "question": "How do blocks link?"},
    {"id": "p2", "label": "Consensus", "question": "How do nodes agree?"},
    {"id": "p3", "label": "Fraud proofs", "question": "How is fraud caught?"},
]
BODY = {"question": "How does blockchain stop fraud?", "pieces": PIECES, "reddestPieceId": "p2"}


def ok(n):
    return httpx.Response(
        200,
        json={"results": [{"title": f"Result {n}", "url": f"https://ex.com/{n}", "content": f"Snippet {n}"}]},
    )


@respx.mock
def test_directions_three_kinds(monkeypatch):
    monkeypatch.setenv("TAVILY_API_KEY", "t")
    route = respx.post(TAVILY).mock(side_effect=[ok(1), ok(2), ok(3)])
    data = client.post("/directions", json=BODY).json()
    assert [d["kind"] for d in data["directions"]] == ["deeper", "connect", "real_world"]
    assert all(d["url"].startswith("https://ex.com/") for d in data["directions"])
    assert route.call_count == 3
    req = route.calls[0].request
    assert req.headers["authorization"] == "Bearer t"
    assert '"max_results":3' in req.content.decode().replace(" ", "")


@respx.mock
def test_directions_targets_reddest(monkeypatch):
    monkeypatch.setenv("TAVILY_API_KEY", "t")
    respx.post(TAVILY).mock(side_effect=[ok(1), ok(2), ok(3)])
    data = client.post("/directions", json=BODY).json()
    assert any(d["targetPieceId"] == "p2" for d in data["directions"])
    assert all(d["targetPieceId"] in {"p1", "p2", "p3"} for d in data["directions"])


def test_directions_wikipedia_fallback_without_key(monkeypatch):
    monkeypatch.delenv("TAVILY_API_KEY", raising=False)
    res = client.post("/directions", json=BODY)
    assert res.status_code == 200
    ds = res.json()["directions"]
    assert len(ds) == 3
    assert all(d["url"].startswith("https://en.wikipedia.org/w/index.php?search=") for d in ds)
    assert all(d["title"].startswith("Wikipedia: ") for d in ds)
    assert any(d["targetPieceId"] == "p2" for d in ds)


@respx.mock
def test_directions_per_kind_fallback_on_error(monkeypatch):
    monkeypatch.setenv("TAVILY_API_KEY", "t")
    respx.post(TAVILY).mock(side_effect=[ok(1), httpx.Response(500), ok(3)])
    ds = client.post("/directions", json=BODY).json()["directions"]
    assert ds[0]["url"] == "https://ex.com/1"
    assert ds[1]["title"].startswith("Wikipedia: ")
    assert ds[2]["url"] == "https://ex.com/3"


def test_fallback_opens_wikipedia_article_for_clean_term(monkeypatch):
    monkeypatch.delenv("TAVILY_API_KEY", raising=False)
    pieces = [{"id": "p1", "label": "What is diffuser?", "question": "What is diffuser, in your own words?"}]
    ds = client.post("/directions", json={"question": "Explain a turbofan", "pieces": pieces}).json()["directions"]
    assert all(d["url"] == "https://en.wikipedia.org/w/index.php?search=diffuser&go=Go" for d in ds)
    assert all(d["title"] == "Wikipedia: diffuser" for d in ds)


def test_directions_unknown_reddest_falls_back_to_first_piece(monkeypatch):
    monkeypatch.delenv("TAVILY_API_KEY", raising=False)
    ds = client.post("/directions", json={**BODY, "reddestPieceId": "nope"}).json()["directions"]
    assert any(d["targetPieceId"] == "p1" for d in ds)


def test_directions_validates_input():
    assert client.post("/directions", json={**BODY, "pieces": []}).status_code == 422
