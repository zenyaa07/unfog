import math

from fastapi.testclient import TestClient

from app.main import app
from app.routes import layout as layout_route

client = TestClient(app)


def dist(a, b):
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))


def fake_embed(vectors_by_prefix):
    async def fake(texts):
        return [next(v for k, v in vectors_by_prefix.items() if t.startswith(k)) for t in texts]

    return fake


def new_item(i, text="new", anchor=(0, 0, 0)):
    return {"id": f"n{i}", "text": text, "anchor": list(anchor)}


def test_no_placed_uses_anchor_offset(monkeypatch):
    monkeypatch.setattr(layout_route, "embed", fake_embed({"new": [1.0, 0.0]}))
    data = client.post("/layout", json={"placed": [], "new": [new_item(1, anchor=(2, 1, 0))]}).json()
    d = dist(data["positions"]["n1"], [2, 1, 0])
    assert data["provider"] == "embeddings"
    assert 1.6 <= d <= 2.5


def test_similar_pulls_toward_neighbour(monkeypatch):
    monkeypatch.setattr(
        layout_route, "embed", fake_embed({"A": [1.0, 0.0], "B": [-1.0, 0.0], "new": [1.0, 0.0]})
    )
    body = {
        "placed": [
            {"id": "a", "text": "A", "pos": [8, 0, 0]},
            {"id": "b", "text": "B", "pos": [-8, 0, 0]},
        ],
        "new": [new_item(1)],
    }
    data = client.post("/layout", json=body).json()
    assert data["positions"]["n1"][0] > 0


def test_new_items_spread(monkeypatch):
    monkeypatch.setattr(layout_route, "embed", fake_embed({"new": [1.0, 0.0]}))
    body = {"placed": [], "new": [new_item(i) for i in range(3)]}
    pos = list(client.post("/layout", json=body).json()["positions"].values())
    assert len(pos) == 3
    for i in range(3):
        for j in range(i + 1, 3):
            assert dist(pos[i], pos[j]) >= 0.9 - 1e-3


def test_embed_failure_returns_empty(monkeypatch):
    async def none(texts):
        return None

    monkeypatch.setattr(layout_route, "embed", none)
    r = client.post("/layout", json={"placed": [], "new": [new_item(1)]})
    assert r.status_code == 200
    assert r.json() == {"positions": {}, "provider": "none"}


def test_rejects_too_many_new():
    body = {"placed": [], "new": [new_item(i) for i in range(13)]}
    assert client.post("/layout", json=body).status_code == 422


def test_output_only_new_ids(monkeypatch):
    monkeypatch.setattr(layout_route, "embed", fake_embed({"A": [1.0, 0.0], "new": [0.0, 1.0]}))
    body = {"placed": [{"id": "a", "text": "A", "pos": [3, 0, 0]}], "new": [new_item(1)]}
    assert list(client.post("/layout", json=body).json()["positions"]) == ["n1"]
