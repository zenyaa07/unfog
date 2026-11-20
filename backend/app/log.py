import json
import sys

AUDIO_KEYS = {"audio_b64", "audio"}


def log_ai(event: str, provider: str, prompt_chars: int, output: dict) -> None:
    safe = {k: v for k, v in output.items() if k not in AUDIO_KEYS}
    line = {"event": event, "provider": provider, "prompt_chars": prompt_chars, "output": safe}
    sys.stdout.write(json.dumps(line, default=str) + "\n")
    sys.stdout.flush()
