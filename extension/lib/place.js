import { layoutPositions } from "./layout.js";

export const LAYOUT_TIMEOUT_MS = 4000;

export function layoutRequest(session) {
  const stored = session.layout ?? {};
  const current = layoutPositions(session);
  const ring = layoutPositions({ ...session, layout: {} });
  const placed = [];
  const fresh = [];
  for (const p of session.pieces) {
    if (stored[p.id]) placed.push({ id: p.id, text: p.label, pos: current.get(p.id) });
    else fresh.push({ id: p.id, text: p.label, anchor: ring.get(p.id) });
  }
  return { placed, new: fresh };
}

export function applyLayout(session, positions) {
  session.layout ??= {};
  const terms = layoutPositions(session);
  for (const [id, pos] of Object.entries(positions ?? {})) {
    if (session.layout[id]) continue;
    const piece = session.pieces.find((p) => p.id === id);
    const anchor = piece && terms.get(piece.termId);
    if (anchor) session.layout[id] = pos.map((v, i) => v - anchor[i]);
  }
}

export async function placeNewPieces(session, post, timeoutMs = LAYOUT_TIMEOUT_MS) {
  const req = layoutRequest(session);
  if (!req.new.length) return;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("layout timeout")), timeoutMs);
  });
  try {
    const data = await Promise.race([post("/layout", req), timeout]);
    applyLayout(session, data.positions);
  } catch {
  } finally {
    clearTimeout(timer);
  }
}
