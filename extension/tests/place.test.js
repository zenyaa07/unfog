import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutRequest, applyLayout, placeNewPieces } from "../lib/place.js";
import { layoutPositions } from "../lib/layout.js";

function make() {
  return {
    terms: [{ id: "t-1", term: "t" }],
    pieces: [
      { id: "p1", termId: "t-1", label: "one", state: "red" },
      { id: "p2", termId: "t-1", label: "two", state: "red" },
    ],
    branches: [],
    layout: { p1: [1, 2, 3] },
  };
}

test("apply_layout_never_moves_placed", () => {
  const s = make();
  applyLayout(s, { p1: [9, 9, 9], p2: [4, 5, 6] });
  assert.deepEqual(s.layout.p1, [1, 2, 3]);
  assert.deepEqual(s.layout.p2, [-2, 5, 6]);
});

test("layout_request_splits_placed_and_new", () => {
  const s = make();
  const req = layoutRequest(s);
  assert.deepEqual(req.placed, [{ id: "p1", text: "one", pos: [7, 2, 3] }]);
  assert.equal(req.new.length, 1);
  assert.equal(req.new[0].id, "p2");
  assert.equal(req.new[0].text, "two");
  assert.deepEqual(req.new[0].anchor, layoutPositions({ ...s, layout: {} }).get("p2"));
});

test("place_new_pieces_applies_response", async () => {
  const s = make();
  await placeNewPieces(s, async () => ({ positions: { p2: [7, 8, 9] }, provider: "embeddings" }));
  assert.deepEqual(s.layout.p2, [1, 8, 9]);
});

test("place_new_pieces_skips_post_when_nothing_new", async () => {
  const s = make();
  s.layout.p2 = [0, 0, 0];
  await placeNewPieces(s, async () => assert.fail("should not post"));
});

test("place_new_pieces_swallows_errors", async () => {
  const s = make();
  await placeNewPieces(s, async () => {
    throw new Error("down");
  });
  assert.deepEqual(s.layout, { p1: [1, 2, 3] });
});

test("place_new_pieces_resolves_when_post_never_does", async () => {
  const s = make();
  await placeNewPieces(s, () => new Promise(() => {}), 20);
  assert.deepEqual(s.layout, { p1: [1, 2, 3] });
});

test("piece_keeps_offset_from_term_when_terms_respaced", () => {
  const s = make();
  const off = (sess) => {
    const pos = layoutPositions(sess);
    return pos.get("p1").map((v, i) => v - pos.get("t-1")[i]);
  };
  const before = off(s);
  s.terms.push({ id: "t-2", term: "t2" });
  s.pieces.push({ id: "p3", termId: "t-2", label: "three", state: "red" });
  assert.deepEqual(off(s), before);
});
