# Unfog

![Unfog: Don't just read it. Prove it.](assets/unfog_cover.png)

## What it is

Unfog is a Chrome extension and FastAPI backend for a first-year student researching a topic they don't know yet. You type your question, read normal web pages, and select the words that confuse you. Unfog splits each term into small pieces on a fog map: the pieces you have not explained yet stay foggy. It finds the sentence on the page that covers each piece. Press "I get it!" to open the voice check and explain the piece out loud. A piece clears and turns green only when the tutor judges your explanation as understood. At the end you get a 3D replay of the session and a Today I Learnt card where every line links to a sentence you actually read.

The revise step lets you play with the idea before you explain it. For a jet engine, you get a 3D engine (fan, compressor, combustion chamber, turbine, nozzle). Every blade is generated in code, so there is no downloaded model and no live AI generation. You explode the engine, predict what happens, push the fan speed, then explain out loud to the voice check. For machine learning papers there is a learning-rate scene.

The AR recap, "Fog returns", puts the engine on your desk. Parts you have not revisited fog up again over the following days: they stay clear for 24 hours and are fully fogged at 4 days. Tap a fogged part and it slides out, pauses so you can recall it, plays your own earlier explanation, then clears. Tap a clear part to see the paper sentence it came from.

The sample paper is Almutairi et al., "Energetic and Exergetic Analysis of High-Bypass Turbofan Engines for Commercial Aircraft: Part I", Aerospace (MDPI) 13(1):27, 2026, CC BY.

## Setup

Backend:

```powershell
cd backend; py -3.13 -m venv .venv; .venv\Scripts\Activate.ps1; pip install -r requirements-dev.txt; Copy-Item ..\.env.example ..\.env; pytest -q; uvicorn app.main:app --reload
```

Environment variables (names only, set them in `.env`): `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `FALLBACK_LLM_MODEL`, `TAVILY_API_KEY`, `EMBED_MODEL`, `ALLOWED_ORIGINS`.

Extension:

```text
Open chrome://extensions, turn on Developer mode, press Load unpacked, and choose the extension/ folder.
```

Tests:

```powershell
backend\.venv\Scripts\python -m pytest backend -q
node --test "extension/tests/*.test.js"
```

## Web sample

Judges may not install the extension, so `web/` is a read-only page that replays one real recorded session with the same 3D map, replay and Today I Learnt card. It makes no AI calls and does not touch `chrome.*` APIs. The banner reads "Recorded session, real outputs".

The page loads `web/sample_session.json`. Nothing is made up for it: it must be exported from a real run.

1. Run a session with the extension and press End.
2. On the "Session ended" screen press "Download sample session for web". The file includes your recorded audio for green pieces.
3. Save the file as `web/sample_session.json` and commit it, so Render builds it into the site.
4. Build and open locally: `python scripts/build_web.py`, then serve `web/dist` with any static server (for example `python -m http.server -d web/dist`).

The file also carries the exact Today I Learnt card you saw in the replay, so the sample shows the same card. If the card is missing, the sample falls back to the source-sentence card and says so ("Offline mode"). Recorded audio is webm, which iOS Safari may not play; the sample still works without sound there.

Without that file the page shows "No recorded session yet". `scripts/build_web.py` copies `extension/lib`, `extension/vendor` and `extension/fonts` into `web/dist` so the sample reuses the extension code without duplicating it in git.

Deploy on Render (free tier) with `render.yaml`: create a Blueprint from this repo, then fill in the environment variables it lists for `unfog-api`. Set `ALLOWED_ORIGINS` to the static site's origin and the extension origin, comma separated (for example `https://unfog-web.onrender.com,chrome-extension://<your extension id>`). Point `extension/lib/config.js` at the deployed API URL. After deploy, check `/health` and open the sample on a phone. The deploy and the phone check are still pending.

Success measure: run the full sample session 3 times in a row with zero errors. Pending, not yet done.

## Evals

No accuracy numbers are recorded yet. The targets are goals, not results: the tutor should agree with a person's verdict on at least 16 of 20 spoken answers, and the resolve step on at least 24 of 30 labelled pairs. See [evals/README.md](evals/README.md).

### Resolve eval

`evals/resolve_pairs.jsonl` holds 30 labelled (piece, sentence) pairs. The labels are drafts and need to be confirmed by a person before any result is quoted. Run `backend/.venv/Scripts/python evals/run_resolve.py` with `GEMINI_API_KEY` set in `.env`; it exits with a message if the key is missing.

## Limitations

- Web pages only. PDFs are not read.
- The AI can be wrong. The tutor's accuracy has not been measured yet.
- When all AI providers fail, the turbofan paper uses a prepared pack (`backend/app/packs/turbofan.json`): exact source sentences, key-fact grading that can turn a part green, checked links and explainer steps. Other topics use keyword matching and never award green.
- Chrome only.
- Interactive revise scenes cover jet engine parts and learning rate. Other topics use the AI watch-only explainer.
- To test the AR recap without waiting, add `?days=N` to its URL. It simulates N days passing, so `?days=3` shows parts that have partly fogged.
- The free backend sleeps when idle, so the first request can take up to about a minute.
- The side panel cannot ask for the microphone itself, so Unfog opens a one-time page to grant it. Without the microphone you can type your explanation instead.

## Privacy

- Nothing is recorded until you press Start.
- Your session and your audio are stored only in your browser.
- Page sentences and your recording are sent once to the backend for grading. The backend does not store them.
- The backend logs the size of each AI input and the AI outputs, never audio.
- The AR sample uses a recorded session.
