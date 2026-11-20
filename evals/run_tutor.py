import asyncio
import base64
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

from app.routes.tutor import TutorRequest, grade  # noqa: E402

ANSWERS = ROOT / "evals" / "tutor_answers"
MIME = {".webm": "audio/webm", ".wav": "audio/wav"}
PAUSE_S = 2.0


async def main() -> int:
    if not os.getenv("GEMINI_API_KEY"):
        print("GEMINI_API_KEY is not set, so the real audio grader cannot run. Add it to .env and rerun.")
        return 0
    labels_path = ANSWERS / "labels.json"
    if not labels_path.exists():
        print(f"No labels found at {labels_path}. See evals/README.md for the format.")
        return 0
    labels = json.loads(labels_path.read_text(encoding="utf-8"))
    files = sorted(p for p in ANSWERS.iterdir() if p.suffix in MIME and p.name in labels)
    if not files:
        print(f"No labelled .webm or .wav files in {ANSWERS}.")
        return 0
    agree = 0
    for path in files:
        label = labels[path.name]
        req = TutorRequest(
            pieceLabel=label["pieceLabel"],
            sourceSentence=label["sourceSentence"],
            audioB64=base64.b64encode(path.read_bytes()).decode(),
            audioMime=MIME[path.suffix],
        )
        result, provider = await grade(req)
        ok = result.verdict == label["myVerdict"]
        agree += ok
        print(f"{'OK  ' if ok else 'MISS'} {path.name}: model={result.verdict} mine={label['myVerdict']} ({provider})")
        await asyncio.sleep(PAUSE_S)
    print(f"\nAgreement: {agree}/{len(files)}")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
