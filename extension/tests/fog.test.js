import { test } from "node:test";
import assert from "node:assert/strict";
import { FOG, fogTarget, stepFog, foggiestId, clearedPercent, sourceLinks } from "../lib/fog.js";

const piece = (id, state, evidence = []) => ({ id, termId: "t1", label: id, state, evidence });
const session = (pieces, sources = []) => ({ terms: [{ id: "t1", term: "t" }], pieces, sources });

test("FOG values per state", () => {
  assert.deepEqual(FOG, { red: 1, yellow: 0.55, green: 0 });
});

test("fogTarget maps states and gives 0 for terms or unknown", () => {
  assert.equal(fogTarget("red"), 1);
  assert.equal(fogTarget("yellow"), 0.55);
  assert.equal(fogTarget("green"), 0);
  assert.equal(fogTarget("term"), 0);
  assert.equal(fogTarget(undefined), 0);
});

test("stepFog jumps to target under reduced motion", () => {
  assert.equal(stepFog(1, 0, 16, true), 0);
});

test("stepFog eases with a 300 ms time constant", () => {
  assert.ok(Math.abs(stepFog(1, 0, 300, false) - Math.exp(-1)) < 1e-9);
  const small = stepFog(1, 0, 16, false);
  assert.ok(small < 1 && small > 0.9);
  assert.ok(stepFog(1, 0, 1000, false) < 0.05);
  assert.equal(stepFog(0.5, 0.5, 16, false), 0.5);
});

test("foggiestId prefers a red piece that has a source", () => {
  const s = session(
    [piece("a", "red"), piece("b", "red", [{ sourceId: "s1" }])],
    [{ id: "s1", text: "x" }],
  );
  assert.equal(foggiestId(s), "b");
});

test("foggiestId falls back to first red, then first yellow, then null", () => {
  assert.equal(foggiestId(session([piece("g", "green"), piece("a", "red"), piece("c", "red")])), "a");
  assert.equal(foggiestId(session([piece("g", "green"), piece("y", "yellow")])), "y");
  assert.equal(foggiestId(session([piece("g", "green")])), null);
  assert.equal(foggiestId({}), null);
});

test("foggiestId ignores evidence pointing at a missing source", () => {
  const s = session([piece("a", "red"), piece("b", "red", [{ sourceId: "gone" }])], []);
  assert.equal(foggiestId(s), "a");
});

test("clearedPercent is the rounded mean of 1 - fog", () => {
  assert.equal(clearedPercent(session([piece("g", "green"), piece("r", "red")])), 50);
  assert.equal(clearedPercent(session([piece("y", "yellow")])), 45);
  assert.equal(clearedPercent(session([])), 0);
});

test("sourceLinks gives one link per evidence entry with a known source", () => {
  const s = session(
    [piece("a", "yellow", [{ sourceId: "s1" }, { verdict: "x" }, { sourceId: "nope" }]), piece("b", "red", [{ sourceId: "s2" }])],
    [{ id: "s1" }, { id: "s2" }],
  );
  assert.deepEqual(sourceLinks(s), [
    { sourceId: "s1", pieceId: "a" },
    { sourceId: "s2", pieceId: "b" },
  ]);
  assert.deepEqual(sourceLinks({}), []);
});
