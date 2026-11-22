import os

import httpx

TIMEOUT = 20.0
GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta"


async def embed(texts: list[str]) -> list[list[float]] | None:
    key = os.getenv("GEMINI_API_KEY")
    if not key or not texts:
        return None
    model = os.getenv("EMBED_MODEL", "gemini-embedding-001")
    body = {
        "requests": [
            {"model": f"models/{model}", "content": {"parts": [{"text": t}]}} for t in texts
        ]
    }
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            resp = await client.post(
                f"{GEMINI_BASE}/models/{model}:batchEmbedContents",
                headers={"x-goog-api-key": key},
                json=body,
            )
        resp.raise_for_status()
        vectors = [e["values"] for e in resp.json()["embeddings"]]
    except Exception:
        return None
    return vectors if len(vectors) == len(texts) else None
