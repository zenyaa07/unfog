import { test } from "node:test";
import assert from "node:assert/strict";
import { NODES, EDGES, PAPER, nextStep } from "../lib/concept_graph.js";

test("every idea has a name, meaning and at least one cited quote", () => {
  for (const n of NODES) {
    assert.ok(n.name && n.meaning && n.quotes.length, n.id);
    for (const q of n.quotes) assert.ok(q.text && q.section, n.id);
  }
  assert.equal(new Set(NODES.map((n) => n.id)).size, NODES.length);
  assert.equal(PAPER.license, "CC BY 4.0");
});

test("every edge joins two known ideas and every idea is linked", () => {
  const ids = new Set(NODES.map((n) => n.id));
  for (const [a, b] of EDGES) assert.ok(ids.has(a) && ids.has(b), `${a}-${b}`);
  assert.deepEqual(new Set(EDGES.flat()), ids);
});

test("one finger goes to the first idea, thumbs up steps and wraps", () => {
  assert.equal(nextStep(3, "select"), 0);
  assert.equal(nextStep(0, "next"), 1);
  assert.equal(nextStep(NODES.length - 1, "next"), 0);
  assert.equal(nextStep(2, "explode"), 2);
});
