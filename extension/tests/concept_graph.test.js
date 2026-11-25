import { test } from "node:test";
import assert from "node:assert/strict";
import { NODES, EDGES, nextStep } from "../lib/concept_graph.js";

test("every node has a name, meaning and whitepaper quote", () => {
  for (const n of NODES) assert.ok(n.name && n.meaning && n.quote && n.section, n.id);
  assert.equal(new Set(NODES.map((n) => n.id)).size, NODES.length);
});

test("every edge joins two known nodes and every node is linked", () => {
  const ids = new Set(NODES.map((n) => n.id));
  for (const [a, b] of EDGES) assert.ok(ids.has(a) && ids.has(b), `${a}-${b}`);
  assert.deepEqual(new Set(EDGES.flat()), ids);
});

test("one finger goes to the first node, thumbs up steps and wraps", () => {
  assert.equal(nextStep(3, "select"), 0);
  assert.equal(nextStep(0, "next"), 1);
  assert.equal(nextStep(NODES.length - 1, "next"), 0);
  assert.equal(nextStep(2, "explode"), 2);
});
