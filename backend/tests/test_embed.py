import asyncio

import httpx
import respx

from app import embed as embed_mod

URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents"


def run(texts):
    return asyncio.run(embed_mod.embed(texts))


@respx.mock
def test_embed_returns_vectors(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.delenv("EMBED_MODEL", raising=False)
    route = respx.post(URL).mock(
        return_value=httpx.Response(200, json={"embeddings": [{"values": [1, 0]}, {"values": [0, 1]}]})
    )
    assert run(["a", "b"]) == [[1, 0], [0, 1]]
    assert "models/gemini-embedding-001" in route.calls[0].request.content.decode()


def test_embed_none_without_key(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    assert run(["a"]) is None


@respx.mock
def test_embed_none_on_http_error(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    respx.post(URL).mock(return_value=httpx.Response(429))
    assert run(["a"]) is None


@respx.mock
def test_embed_none_on_count_mismatch(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    respx.post(URL).mock(return_value=httpx.Response(200, json={"embeddings": [{"values": [1]}]}))
    assert run(["a", "b"]) is None
