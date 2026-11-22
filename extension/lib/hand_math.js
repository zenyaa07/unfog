export function smooth(prev, next, alpha = 0.4) {
  if (!prev) return next;
  return { x: prev.x + (next.x - prev.x) * alpha, y: prev.y + (next.y - prev.y) * alpha };
}

export function nearestNode(tip, nodes, radiusPx = 48) {
  let best = null;
  let bestD = radiusPx;
  for (const n of nodes) {
    const d = Math.hypot(n.x - tip.x, n.y - tip.y);
    if (d <= bestD) {
      best = n.id;
      bestD = d;
    }
  }
  return best;
}
