import asyncio
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

from app.routes.resolve import ResolveRequest, resolve  # noqa: E402

PAUSE_S = 2.0


async def main() -> int:
    if not os.getenv("GEMINI_API_KEY"):
        print("GEMINI_API_KEY is not set, so the real /resolve path cannot run. Add it to .env and rerun.")
        return 0
    rows = []
    for line in (ROOT / "evals" / "resolve_pairs.jsonl").read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        if "_note" not in row:
            rows.append(row)
    correct = 0
    for row in rows:
        req = ResolveRequest(
            pieces=[row["piece"]],
            sentences=[{"id": row["id"], "text": row["sentence"]}],
            url="eval",
        )
        res = await resolve(req)
        predicted = bool(res.matches)
        ok = predicted == row["label"]
        correct += ok
        print(f"{row['id']:>4} label={row['label']!s:5} predicted={predicted!s:5} provider={res.provider:10} {'ok' if ok else 'WRONG'}")
        await asyncio.sleep(PAUSE_S)
    print(f"\nAccuracy: {correct}/{len(rows)} (labels are drafts until the user confirms them)")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
