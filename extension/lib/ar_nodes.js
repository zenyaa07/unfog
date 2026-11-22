import { layoutPositions } from "./layout.js";

export function arNodes(snapshot, scale = 0.04) {
  const pieces = new Map((snapshot.pieces ?? []).map((p) => [p.id, p]));
  const branches = new Set((snapshot.branches ?? []).map((b) => b.id));
  return [...layoutPositions(snapshot)].map(([id, pos]) => {
    const piece = pieces.get(id);
    const kind = piece ? "piece" : branches.has(id) ? "branch" : "term";
    return { id, kind, state: piece?.state ?? null, position: pos.map((v) => v * scale) };
  });
}
