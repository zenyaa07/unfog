export const I_GET_IT = "I get it!";

export function markerNumbers(session) {
  const order = new Map();
  for (const e of session.events ?? []) {
    if (e.type === "state_changed" && e.payload.to === "yellow" && !order.has(e.payload.pieceId)) {
      order.set(e.payload.pieceId, order.size + 1);
    }
  }
  return order;
}

export function nextStep(session) {
  const { pieces } = session;
  if (!pieces.length) return { kind: "highlight", text: "Highlight a phrase you don't get" };
  const markers = markerNumbers(session);
  const yellow = pieces
    .filter((p) => p.state === "yellow")
    .sort((a, b) => (markers.get(a.id) ?? Infinity) - (markers.get(b.id) ?? Infinity));
  const piece = yellow[0];
  if (piece) {
    const marker = markers.get(piece.id);
    if (piece.evidence.at(-1)?.openedAt) {
      return { kind: "explain", pieceId: piece.id, marker, text: "Explain it out loud" };
    }
    return { kind: "read", pieceId: piece.id, marker, text: `Read #${marker}` };
  }
  if (pieces.every((p) => p.state === "green")) {
    return { kind: "done", text: "All clear. Press End to see your replay" };
  }
  return { kind: "highlight", text: "Scroll the page. Unfog is looking for answers" };
}
