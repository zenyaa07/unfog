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

export function camToOverlay(p, camW, camH, viewW, viewH) {
  const s = Math.max(viewW / camW, viewH / camH);
  return { x: p.x * camW * s + (viewW - camW * s) / 2, y: p.y * camH * s + (viewH - camH * s) / 2 };
}

export function tipToNdc(tip, mirrored = true) {
  return { x: mirrored ? 1 - 2 * tip.x : 2 * tip.x - 1, y: 1 - 2 * tip.y };
}
