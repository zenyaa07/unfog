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
