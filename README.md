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
