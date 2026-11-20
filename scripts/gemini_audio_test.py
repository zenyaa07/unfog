"""Checks whether Gemini Flash models accept a spoken explanation as audio and can grade it on the free tier.

Run with GEMINI_API_KEY set in the environment. Nothing is saved except a sample WAV next to this script.
"""
import base64
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

MODELS = ["gemini-3.8-flash", "gemini-3.6-flash"]
HERE = Path(__file__).resolve().parent
WAV = HERE / "sample_explanation.wav"

SOURCE = (
    "Each block stores the hash of the previous block. If someone edits an old block, "
    "its hash changes, so the next block no longer matches, and every block after it breaks."
)
# Deliberately incomplete: misses why later blocks break.
SPOKEN = "Um, so, a hash is like a fingerprint of the data. If you change the data, the fingerprint changes. So, yeah, that stops cheating I think."

PROMPT = f"""You are a tutor checking a student's spoken explanation.
Source sentence the student read: "{SOURCE}"
Listen to the student's audio. Return JSON only:
{{"transcript": str, "verdict": "understood" | "partly" | "not_yet",
  "missing_piece": str, "hesitation_noticed": str, "follow_up_question": str}}"""


def make_wav() -> None:
    ps = (
        "Add-Type -AssemblyName System.Speech; "
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
        f"$s.SetOutputToWaveFile('{WAV}'); "
        f"$s.Speak(\"{SPOKEN}\"); $s.Dispose()"
    )
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True)


def ask(model: str, key: str, audio_b64: str) -> None:
    body = {
        "contents": [{"parts": [
            {"text": PROMPT},
            {"inline_data": {"mime_type": "audio/wav", "data": audio_b64}},
        ]}],
        "generationConfig": {"responseMimeType": "application/json"},
    }
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
    )
    start = time.time()
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.load(resp)
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        print(f"\n=== {model}: OK in {time.time() - start:.1f}s ===\n{text}")
    except urllib.error.HTTPError as e:
        print(f"\n=== {model}: HTTP {e.code} ===\n{e.read().decode()[:600]}")


def main() -> None:
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        sys.exit("Set GEMINI_API_KEY first.")
    make_wav()
    audio_b64 = base64.b64encode(WAV.read_bytes()).decode()
    print(f"Sample audio: {WAV} ({WAV.stat().st_size // 1024} KB)")
    for model in MODELS:
        ask(model, key, audio_b64)


if __name__ == "__main__":
    main()
