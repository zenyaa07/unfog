import { test } from "node:test";
import assert from "node:assert/strict";
import { matchScene, ballPath, revisablePiece } from "../lib/revise_scenes.js";

test("match_learning_rate", () => {
  assert.equal(matchScene("Learning rate", "")?.id, "learning-rate");
  assert.equal(matchScene("Update", "Each move uses a Step Size.")?.id, "learning-rate");
});

test("no_match_returns_null", () => {
  assert.equal(matchScene("Tokenizer", "Text is split into tokens."), null);
});

test("ball_path_converges_small_lr", () => {
  assert.ok(Math.abs(ballPath(0.4).at(-1)) < 0.1);
});

test("ball_path_overshoots_large_lr", () => {
  const p = ballPath(2.2);
  assert.ok(Math.sign(p[0]) !== Math.sign(p[1]));
});

test("ball_path_clamped", () => {
  assert.ok(ballPath(2.8).every((x) => Math.abs(x) <= 4.6));
});

test("no_source_disables_revise", () => {
  const pieces = [{ id: "p1", termId: "t1", label: "x", state: "red", evidence: [] }];
  assert.equal(revisablePiece({ pieces, sources: [] }), null);
  assert.equal(revisablePiece({ pieces: [], sources: [] }), null);
});

test("revisable_piece_with_source", () => {
  const pieces = [{ id: "p1", termId: "t1", label: "x", state: "red", evidence: [{ sourceId: "s1" }] }];
  const r = revisablePiece({ pieces, sources: [{ id: "s1", text: "Step size matters." }] });
  assert.equal(r.piece.id, "p1");
  assert.equal(r.source.text, "Step size matters.");
});
