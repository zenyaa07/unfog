import os

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routes.directions import router as directions_router
from app.routes.explainer import router as explainer_router
from app.routes.goals import router as goals_router
from app.routes.layout import router as layout_router
from app.routes.resolve import router as resolve_router
from app.routes.sense import router as sense_router
from app.routes.split import router as split_router
from app.routes.til import router as til_router
from app.routes.tutor import router as tutor_router

load_dotenv()


def parse_origins(raw: str) -> list[str]:
    return [o.strip() for o in raw.split(",") if o.strip()]


app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=parse_origins(os.getenv("ALLOWED_ORIGINS", "")),
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(split_router)
app.include_router(sense_router)
app.include_router(resolve_router)
app.include_router(directions_router)
app.include_router(tutor_router)
app.include_router(explainer_router)
app.include_router(til_router)
app.include_router(goals_router)
app.include_router(layout_router)


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}
