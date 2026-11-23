import math

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.embed import embed
from app.routes.resolve import cosine

router = APIRouter()

TEMPERATURE = 0.1
MIN_FROM_ANCHOR = 1.6
MIN_BETWEEN = 0.9
GOLDEN_ANGLE = 2.399963229728653
MAX_PASSES = 30

Vec3 = list[float]


class PlacedIn(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    text: str = Field(min_length=1, max_length=200)
    pos: Vec3 = Field(min_length=3, max_length=3)


class NewIn(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    text: str = Field(min_length=1, max_length=200)
    anchor: Vec3 = Field(min_length=3, max_length=3)


class LayoutRequest(BaseModel):
    placed: list[PlacedIn] = Field(max_length=60)
    new: list[NewIn] = Field(max_length=12)


class LayoutResponse(BaseModel):
    positions: dict[str, Vec3]
    provider: str


def direction(index: int) -> Vec3:
    theta = index * GOLDEN_ANGLE
    y = 0.6 * math.sin(index * 1.7 + 0.5)
    r = math.sqrt(1 - y * y)
    return [r * math.cos(theta), y, r * math.sin(theta)]


def push_from(point: Vec3, origin: Vec3, minimum: float, index: int) -> bool:
    diff = [p - o for p, o in zip(point, origin)]
    dist = math.sqrt(sum(d * d for d in diff))
    if dist >= minimum:
        return False
    unit = [d / dist for d in diff] if dist > 1e-9 else direction(index)
    for k in range(3):
        point[k] = origin[k] + unit[k] * (minimum + 1e-3)
    return True


def place(
    new_vecs: list[list[float]],
    anchors: list[Vec3],
    placed_vecs: list[list[float]],
    placed_pos: list[Vec3],
) -> list[Vec3]:
    results: list[Vec3] = []
    for vec, anchor in zip(new_vecs, anchors):
        if placed_vecs:
            sims = [cosine(vec, pv) / TEMPERATURE for pv in placed_vecs]
            top = max(sims)
            exps = [math.exp(s - top) for s in sims]
            total = sum(exps)
            pull = [sum(w * pos[k] for w, pos in zip(exps, placed_pos)) / total for k in range(3)]
            results.append([anchor[k] * 0.5 + pull[k] * 0.5 for k in range(3)])
        else:
            results.append(list(anchor))

    for _ in range(MAX_PASSES):
        moved = False
        for i, point in enumerate(results):
            moved |= push_from(point, anchors[i], MIN_FROM_ANCHOR, i)
            for j in range(i):
                moved |= push_from(point, results[j], MIN_BETWEEN, i)
        if not moved:
            break
    return results


@router.post("/layout", response_model=LayoutResponse)
async def layout(req: LayoutRequest) -> LayoutResponse:
    if not req.new:
        return LayoutResponse(positions={}, provider="embeddings")
    vectors = await embed([p.text for p in req.placed] + [n.text for n in req.new])
    if vectors is None:
        return LayoutResponse(positions={}, provider="none")
    count = len(req.placed)
    spots = place(
        vectors[count:],
        [n.anchor for n in req.new],
        vectors[:count],
        [p.pos for p in req.placed],
    )
    return LayoutResponse(
        positions={n.id: [round(c, 4) for c in s] for n, s in zip(req.new, spots)},
        provider="embeddings",
    )
