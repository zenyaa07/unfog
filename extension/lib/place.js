import { layoutPositions } from "./layout.js";

export function layoutRequest(session) {
  const stored = session.layout ?? {};
  const ring = layoutPositions({ ...session, layout: {} });
  const placed = [];
  const fresh = [];
  for (const p of session.pieces) {
    if (stored[p.id]) placed.push({ id: p.id, text: p.label, pos: stored[p.id] });
    else fresh.push({ id: p.id, text: p.label, anchor: ring.get(p.id) });
  }
  return { placed, new: fresh };
}

export function applyLayout(session, positions) {
  session.layout ??= {};
  for (const [id, pos] of Object.entries(positions ?? {})) {
    if (!session.layout[id]) session.layout[id] = pos;
  }
}

export async function placeNewPieces(session, post) {
  const req = layoutRequest(session);
  if (!req.new.length) return;
  try {
    const data = await post("/layout", req);
    applyLayout(session, data.positions);
  } catch {}
}
