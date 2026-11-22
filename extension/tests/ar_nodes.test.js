import { test } from "node:test";
import assert from "node:assert/strict";
import { arNodes } from "../lib/ar_nodes.js";
import { layoutPositions } from "../lib/layout.js";

const snap = {
  terms: [{ id: "t-1", term: "entropy" }],
  pieces: [
    { id: "p-1", termId: "t-1", label: "a", state: "red" },
    { id: "p-2", termId: "t-1", label: "b", state: "yellow" },
    { id: "p-3", termId: "t-1", label: "c", state: "green" },
  ],
  branches: [],
};

test("arNodes scales layout and copies piece states", () => {
  const nodes = arNodes(snap);
  const pos = layoutPositions(snap);
  assert.equal(nodes.length, 4);
  for (const n of nodes) {
    pos.get(n.id).forEach((v, i) => assert.ok(Math.abs(n.position[i] - v * 0.04) < 1e-9, n.id));
  }
  assert.equal(nodes.find((n) => n.id === "t-1").kind, "term");
  for (const p of snap.pieces) {
    const n = nodes.find((x) => x.id === p.id);
    assert.equal(n.kind, "piece");
    assert.equal(n.state, p.state);
  }
});
