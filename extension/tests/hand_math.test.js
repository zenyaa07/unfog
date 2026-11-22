import { test } from "node:test";
import assert from "node:assert/strict";
import { smooth, nearestNode, camToOverlay, tipToNdc } from "../lib/hand_math.js";

test("smooth with no previous returns next", () => {
  assert.deepEqual(smooth(null, { x: 3, y: 7 }), { x: 3, y: 7 });
});

test("smooth uses alpha 0.4 by default", () => {
  assert.deepEqual(smooth({ x: 0, y: 0 }, { x: 10, y: 0 }), { x: 4, y: 0 });
});

test("nearestNode picks the closer of two in radius", () => {
  const nodes = [{ id: "a", x: 30, y: 0 }, { id: "b", x: 10, y: 0 }];
  assert.equal(nearestNode({ x: 0, y: 0 }, nodes), "b");
});

test("nearestNode returns null when all are beyond 48 px", () => {
  const nodes = [{ id: "a", x: 49, y: 0 }, { id: "b", x: 0, y: 60 }];
  assert.equal(nearestNode({ x: 0, y: 0 }, nodes), null);
});

test("camToOverlay aspect-fills a wider camera image and crops the sides", () => {
  // 200x100 camera on a 100x100 overlay: scale 1, 50 px cut from each side.
  assert.deepEqual(camToOverlay({ x: 0.5, y: 0.5 }, 200, 100, 100, 100), { x: 50, y: 50 });
  assert.deepEqual(camToOverlay({ x: 0.25, y: 0 }, 200, 100, 100, 100), { x: 0, y: 0 });
});

test("tipToNdc mirrors x by default", () => {
  assert.deepEqual(tipToNdc({ x: 0, y: 0 }), { x: 1, y: 1 });
  assert.deepEqual(tipToNdc({ x: 0.5, y: 0.5 }), { x: 0, y: 0 });
});

test("tipToNdc unmirrored keeps x direction", () => {
  assert.deepEqual(tipToNdc({ x: 0, y: 1 }, false), { x: -1, y: -1 });
});
