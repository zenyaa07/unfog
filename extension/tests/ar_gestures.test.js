import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyHand, actionFor, createGestureFilter, handSize, pinchZoom, approach } from "../lib/gestures.js";

const p = (x, y) => ({ x, y, z: 0 });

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

// Thumb tucked across the folded fingers.
const FIST = [
  p(0.5, 0.8),
  p(0.43, 0.75), p(0.42, 0.68), p(0.46, 0.65), p(0.5, 0.66),
  p(0.45, 0.56), p(0.45, 0.5), p(0.46, 0.58), p(0.46, 0.62),
  p(0.5, 0.56), p(0.51, 0.5), p(0.5, 0.58), p(0.49, 0.62),
  p(0.55, 0.57), p(0.56, 0.52), p(0.55, 0.6), p(0.54, 0.63),
  p(0.6, 0.6), p(0.61, 0.56), p(0.6, 0.62), p(0.59, 0.65),
];

// Open hand with thumb tip touching index tip.
const PINCH = OPEN_HAND.map((q, i) => (i === 4 ? p(0.42, 0.34) : i === 3 ? p(0.38, 0.45) : q));

test("classifyHand names each pose", () => {
  assert.equal(classifyHand(OPEN_HAND), "palm");
  assert.equal(classifyHand(POINT), "point");
  assert.equal(classifyHand(FIST), "fist");
  assert.equal(classifyHand(PINCH), "pinch");
  assert.equal(classifyHand(null), null);
  assert.equal(classifyHand([]), null);
});

test("each gesture maps to its action", () => {
  assert.equal(actionFor("point"), "select");
  assert.equal(actionFor("pinch"), "zoom");
  assert.equal(actionFor("palm"), "explode");
  assert.equal(actionFor("fist"), "combine");
  assert.equal(actionFor(null), null);
  assert.equal(actionFor("wave"), null);
});

test("filter only switches after the new gesture holds for enough frames", () => {
  const f = createGestureFilter({ enterFrames: 3, missFrames: 2 });
  assert.equal(f("palm"), null);
  assert.equal(f("palm"), null);
  assert.equal(f("palm"), "palm");
  assert.equal(f("fist"), "palm");
  assert.equal(f("palm"), "palm");
  assert.equal(f("fist"), "palm");
  assert.equal(f("fist"), "palm");
  assert.equal(f("fist"), "fist");
});

test("filter keeps the gesture through short dropouts, then clears", () => {
  const f = createGestureFilter({ enterFrames: 2, missFrames: 2 });
  f("palm");
  assert.equal(f("palm"), "palm");
  assert.equal(f(null), "palm");
  assert.equal(f(null), "palm");
  assert.equal(f(null), null);
});

test("pulling the pinched hand closer zooms in, clamped", () => {
  assert.equal(pinchZoom(0.2, 0.2, 1), 1);
  assert.equal(pinchZoom(0.2, 0.3, 1), 2);
  assert.equal(pinchZoom(0.2, 0.1, 2), 1);
  assert.equal(pinchZoom(0.2, 1, 1), 3);
  assert.equal(pinchZoom(0.2, 0.01, 1), 1);
  assert.equal(pinchZoom(0, 0.3, 1.5), 1.5);
});

test("pinchZoom ignores tiny jitter around the start size", () => {
  assert.equal(pinchZoom(0.2, 0.205, 1.4), 1.4);
});

test("handSize is wrist to middle knuckle", () => {
  assert.ok(Math.abs(handSize(OPEN_HAND) - Math.hypot(0, 0.26)) < 1e-9);
});

test("approach moves toward the target without overshoot", () => {
  assert.equal(approach(0, 1, 0.5), 0.5);
  assert.equal(approach(0.9, 1, 0.5), 1);
  assert.equal(approach(1, 0, 0.25), 0.75);
  assert.equal(approach(0.1, 0, 0.5), 0);
});
