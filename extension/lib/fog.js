export const FOG = { red: 1, yellow: 0.55, green: 0 };
const TAU_MS = 300;

export function fogTarget(state) {
  return FOG[state] ?? 0;
}

export function stepFog(current, target, dtMs, reduced) {
  if (reduced) return target;
  return target + (current - target) * Math.exp(-dtMs / TAU_MS);
}

export function sourceLinks(session) {
  const known = new Set((session.sources ?? []).map((s) => s.id));
  const links = [];
  for (const p of session.pieces ?? []) {
    for (const e of p.evidence ?? []) {
      if (e?.sourceId && known.has(e.sourceId)) links.push({ sourceId: e.sourceId, pieceId: p.id });
    }
  }
  return links;
}

export function foggiestId(session) {
  const pieces = session.pieces ?? [];
  const sourced = new Set(sourceLinks(session).map((l) => l.pieceId));
  const pick =
    pieces.find((p) => p.state === "red" && sourced.has(p.id)) ??
    pieces.find((p) => p.state === "red") ??
    pieces.find((p) => p.state === "yellow");
  return pick ? pick.id : null;
}

export function clearedPercent(session) {
  const pieces = session.pieces ?? [];
  if (!pieces.length) return 0;
  const sum = pieces.reduce((a, p) => a + 1 - fogTarget(p.state), 0);
  return Math.round((sum / pieces.length) * 100);
}
