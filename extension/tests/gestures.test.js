import { test } from "node:test";
import assert from "node:assert/strict";
import { isThumbsUp, isPointing, createMissTolerance } from "../lib/gestures.js";
import { createDwell } from "../lib/dwell.js";

const p = (x, y) => ({ x, y, z: 0 });

// Image coords: y grows downward. Right hand, palm facing camera.
const THUMBS_UP = [
  p(0.5, 0.7),
  p(0.42, 0.62), p(0.4, 0.52), p(0.4, 0.42), p(0.4, 0.32),
  p(0.48, 0.5), p(0.56, 0.5), p(0.54, 0.56), p(0.5, 0.56),
  p(0.48, 0.56), p(0.56, 0.56), p(0.54, 0.62), p(0.5, 0.62),
  p(0.48, 0.62), p(0.56, 0.62), p(0.54, 0.67), p(0.5, 0.67),
  p(0.48, 0.67), p(0.55, 0.67), p(0.53, 0.71), p(0.5, 0.71),
];

const OPEN_HAND = [
  p(0.5, 0.8),
  p(0.42, 0.75), p(0.36, 0.7), p(0.32, 0.65), p(0.28, 0.6),
  p(0.44, 0.55), p(0.43, 0.45), p(0.42, 0.38), p(0.41, 0.32),
  p(0.5, 0.54), p(0.5, 0.43), p(0.5, 0.35), p(0.5, 0.28),
  p(0.56, 0.55), p(0.57, 0.45), p(0.58, 0.38), p(0.58, 0.32),
  p(0.62, 0.58), p(0.64, 0.5), p(0.65, 0.45), p(0.66, 0.4),
];

const POINT = [
  p(0.5, 0.8),
  p(0.43, 0.75), p(0.4, 0.7), p(0.43, 0.65), p(0.47, 0.64),
  p(0.45, 0.56), p(0.44, 0.46), p(0.43, 0.39), p(0.42, 0.33),
  p(0.5, 0.56), p(0.51, 0.5), p(0.5, 0.58), p(0.49, 0.62),
  p(0.55, 0.57), p(0.56, 0.52), p(0.55, 0.6), p(0.54, 0.63),
  p(0.6, 0.6), p(0.61, 0.56), p(0.6, 0.62), p(0.59, 0.65),
];

test("isThumbsUp is true only for the thumbs up fixture", () => {
  assert.equal(isThumbsUp(THUMBS_UP), true);
  assert.equal(isThumbsUp(OPEN_HAND), false);
  assert.equal(isThumbsUp(POINT), false);
});

test("isPointing is true only for the point fixture", () => {
  assert.equal(isPointing(POINT), true);
  assert.equal(isPointing(OPEN_HAND), false);
  assert.equal(isPointing(THUMBS_UP), false);
});

test("a single thumbs up frame never fires the 600 ms dwell", () => {
  const d = createDwell({ holdMs: 600 });
  assert.equal(d.update(isThumbsUp(THUMBS_UP) ? "up" : null, 0), null);
  assert.equal(d.update(isThumbsUp(OPEN_HAND) ? "up" : null, 700), null);
});

test("a held thumbs up fires once at 600 ms", () => {
  const d = createDwell({ holdMs: 600 });
  d.update("up", 0);
  assert.equal(d.update("up", 599), null);
  assert.equal(d.update("up", 600), "up");
});

test("up to 2 missed frames keep the hold, 3 reset it, one frame never fires", () => {
  const d = createDwell({ holdMs: 600 });
  const tol = createMissTolerance(2);
  const step = (up, t) => d.update(tol(up) ? "up" : null, t);
  assert.equal(step(true, 0), null);
  assert.equal(step(false, 70), null);
  assert.equal(step(false, 140), null);
  assert.equal(step(true, 600), "up");

  const d2 = createDwell({ holdMs: 600 });
  const tol2 = createMissTolerance(2);
  const step2 = (up, t) => d2.update(tol2(up) ? "up" : null, t);
  step2(true, 0);
  step2(false, 70); step2(false, 140); step2(false, 210);
  assert.equal(step2(true, 600), null);

  const d3 = createDwell({ holdMs: 600 });
  const tol3 = createMissTolerance(2);
  assert.equal(d3.update(tol3(true) ? "up" : null, 0), null);
  for (const t of [70, 140, 700]) assert.equal(d3.update(tol3(false) ? "up" : null, t), null);
});
