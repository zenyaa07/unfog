// Image y grows downward, so "above" means a smaller y.
const folded = (lm, tip, pip) => lm[tip].y > lm[pip].y;

export function isThumbsUp(lm) {
  if (lm?.length !== 21) return false;
  const thumbUp = lm[4].y < lm[3].y && lm[4].y < lm[2].y;
  return thumbUp && folded(lm, 8, 6) && folded(lm, 12, 10) && folded(lm, 16, 14) && folded(lm, 20, 18);
}

export function isPointing(lm) {
  if (lm?.length !== 21) return false;
  return !folded(lm, 8, 6) && folded(lm, 12, 10) && folded(lm, 16, 14) && folded(lm, 20, 18);
}

// Tracking drops a frame now and then; a short gap should not restart the hold.
export function createMissTolerance(maxMisses) {
  let misses = Infinity;
  return (hit) => {
    misses = hit ? 0 : misses + 1;
    return misses <= maxMisses;
  };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const handSize = (lm) => dist(lm[0], lm[9]);

// A sideways fist points the folded fingers at the camera, so "tip below joint" fails;
// a curled finger's tip is simply nearer the wrist than its knuckle.
function thumbOut(lm) {
  const curled = (tip, mcp) => dist(lm[tip], lm[0]) < dist(lm[mcp], lm[0]) * 1.25;
  const thumbUp = lm[4].y < lm[3].y && lm[3].y < lm[2].y && lm[4].y < lm[5].y;
  return thumbUp && curled(8, 5) && curled(12, 9) && curled(16, 13) && curled(20, 17);
}

export function classifyHand(lm) {
  if (lm?.length !== 21) return null;
  const fingers = [folded(lm, 8, 6), folded(lm, 12, 10), folded(lm, 16, 14), folded(lm, 20, 18)];
  // Checked before pinch: a tucked thumb in a peace sign sits close to the index tip.
  // Distance from the wrist works at any hand tilt, and a half-curled ring finger still counts as down.
  // Compared with the knuckle, not the middle joint: a half-curled ring finger still sits past its middle joint. The thumb is ignored.
  const out = (tip, mcp) => dist(lm[tip], lm[0]) > dist(lm[mcp], lm[0]) * 1.25;
  if (out(8, 5) && out(12, 9) && !out(16, 13) && !out(20, 17)) return "two";
  if (!fingers[0] && dist(lm[4], lm[8]) < 0.35 * handSize(lm)) return "pinch";
  if (fingers.every((f) => !f)) return "palm";
  if (isPointing(lm)) return "point";
  if (isThumbsUp(lm) || thumbOut(lm)) return "thumb";
  if (fingers.every(Boolean)) return "fist";
  return null;
}

const ACTIONS = { point: "select", two: "next", thumb: "next", pinch: "zoom", palm: "explode", fist: "combine" };
export const actionFor = (gesture) => ACTIONS[gesture] ?? null;

// Hysteresis: a pose must repeat to take over, and brief dropouts keep the old one, so explode and combine cannot flicker.
export function createGestureFilter({ enterFrames = 3, missFrames = 2 } = {}) {
  let stable = null;
  let candidate = null;
  let count = 0;
  let misses = 0;
  return (gesture) => {
    if (gesture === null) {
      if (++misses > missFrames) stable = candidate = null;
      count = 0;
      return stable;
    }
    misses = 0;
    if (gesture === stable) {
      candidate = null;
      count = 0;
      return stable;
    }
    count = gesture === candidate ? count + 1 : 1;
    candidate = gesture;
    if (count >= enterFrames) {
      stable = gesture;
      candidate = null;
      count = 0;
    }
    return stable;
  };
}

// The hand looks bigger as it is pulled toward the camera, so the size ratio drives zoom.
export function pinchZoom(startSize, size, baseZoom, { min = 1, max = 3, gain = 2, deadZone = 0.05 } = {}) {
  if (!(startSize > 0)) return baseZoom;
  const change = size / startSize - 1;
  if (Math.abs(change) < deadZone) return baseZoom;
  return Math.min(max, Math.max(min, Math.round((baseZoom + change * gain) * 100) / 100));
}

export function approach(value, target, step) {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}
