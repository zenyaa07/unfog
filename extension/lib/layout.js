export const TERM_RING = 6;
export const PIECE_ORBIT = 2.2;
export const BRANCH_STEP = 1.6;

function termIds(session) {
  const ids = (session.terms ?? []).map((t) => t.id);
  for (const p of session.pieces ?? []) if (!ids.includes(p.termId)) ids.push(p.termId);
  return ids;
}

export function layoutPositions(session) {
  const pos = new Map();
  const terms = termIds(session);
  terms.forEach((id, i) => {
    const a = (i / Math.max(terms.length, 1)) * Math.PI * 2;
    pos.set(id, [Math.cos(a) * TERM_RING, 0, Math.sin(a) * TERM_RING]);
  });

  for (const termId of terms) {
    const [cx, cy, cz] = pos.get(termId);
    const pieces = (session.pieces ?? []).filter((p) => p.termId === termId);
    // Start each orbit facing away from the ring centre so pieces fan outward, not into neighbours.
    const base = Math.atan2(cz, cx);
    pieces.forEach((p, k) => {
      const a = base + (k / pieces.length) * Math.PI * 2;
      const e = 0.45 * Math.sin(2 * a + k);
      pos.set(p.id, [
        cx + Math.cos(a) * Math.cos(e) * PIECE_ORBIT,
        cy + Math.sin(e) * PIECE_ORBIT,
        cz + Math.sin(a) * Math.cos(e) * PIECE_ORBIT,
      ]);
    });
  }

  for (const p of session.pieces ?? []) {
    const offset = session.layout?.[p.id];
    const anchor = pos.get(p.termId);
    if (offset && anchor) pos.set(p.id, anchor.map((v, i) => v + offset[i]));
  }

  const steps = new Map();
  for (const b of session.branches ?? []) {
    const piece = pos.get(b.targetPieceId);
    if (!piece) continue;
    const parentId = (session.pieces ?? []).find((p) => p.id === b.targetPieceId)?.termId;
    const parent = pos.get(parentId) ?? [0, 0, 0];
    const d = piece.map((v, i) => v - parent[i]);
    const len = Math.hypot(...d) || 1;
    const n = (steps.get(b.targetPieceId) ?? 0) + 1;
    steps.set(b.targetPieceId, n);
    pos.set(b.id, piece.map((v, i) => v + (d[i] / len) * BRANCH_STEP * n));
  }
  return pos;
}
