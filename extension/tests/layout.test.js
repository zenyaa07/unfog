import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutPositions } from "../lib/layout.js";

function sample(terms = 5, perTerm = 5) {
  const s = { terms: [], pieces: [], branches: [] };
  for (let t = 1; t <= terms; t++) {
    s.terms.push({ id: `t-${t}`, term: `term ${t}` });
    for (let p = 1; p <= perTerm; p++) {
      s.pieces.push({ id: `p-${t}-${p}`, termId: `t-${t}`, label: "x", state: "red" });
    }
  }
  return s;
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test("layout_deterministic", () => {
  const a = layoutPositions(sample());
  const b = layoutPositions(sample());
  assert.deepEqual([...a.entries()], [...b.entries()]);
});

test("pieces_near_parent", () => {
  const s = sample();
  const pos = layoutPositions(s);
  for (const p of s.pieces) {
    assert.ok(Math.abs(dist(pos.get(p.id), pos.get(p.termId)) - 2.2) <= 0.01, p.id);
  }
});

test("no_overlapping_nodes", () => {
  const pts = [...layoutPositions(sample()).values()];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) assert.ok(dist(pts[i], pts[j]) > 0.8, `${i},${j}`);
  }
});

test("terms_on_ring_radius_6", () => {
  const pos = layoutPositions(sample(3, 0));
  for (const id of ["t-1", "t-2", "t-3"]) {
    const [x, , z] = pos.get(id);
    assert.ok(Math.abs(Math.hypot(x, z) - 6) < 1e-9);
  }
});

test("piece_without_term_record_still_placed", () => {
  const s = { terms: [], pieces: [{ id: "p1", termId: "t-9" }], branches: [] };
  const pos = layoutPositions(s);
  assert.ok(pos.has("t-9") && pos.has("p1"));
});

test("branches_extend_from_target_piece", () => {
  const s = sample(2, 2);
  s.branches = [
    { id: "b1", targetPieceId: "p-1-1" },
    { id: "b2", targetPieceId: "p-1-1" },
  ];
  const pos = layoutPositions(s);
  const piece = pos.get("p-1-1");
  assert.ok(Math.abs(dist(pos.get("b1"), piece) - 1.6) < 1e-9);
  assert.ok(Math.abs(dist(pos.get("b2"), piece) - 3.2) < 1e-9);
});

test("layout_uses_stored_position", () => {
  const s = sample(1, 2);
  s.layout = { "p-1-1": [1, 2, 3] };
  const pos = layoutPositions(s);
  assert.deepEqual(pos.get("p-1-1"), pos.get("t-1").map((v, i) => v + [1, 2, 3][i]));
});

test("layout_falls_back_without_layout", () => {
  const withEmpty = { ...sample(), layout: {} };
  assert.deepEqual([...layoutPositions(sample()).entries()], [...layoutPositions(withEmpty).entries()]);
});
