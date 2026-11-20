# Unfog

A Chrome extension and FastAPI backend that turns a study session into a map of what you understand.

## Setup

```powershell
cd backend
py -3.13 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item ..\.env.example ..\.env
pytest -q
uvicorn app.main:app --reload
```

## Resolve eval

`evals/resolve_pairs.jsonl` holds 30 labelled (piece, sentence) pairs. The labels are drafts and need to be confirmed by a person before any result is quoted. Run `backend/.venv/Scripts/python evals/run_resolve.py` with `GEMINI_API_KEY` set in `.env`; it exits with a message if the key is missing.
