import { test } from "node:test";
import assert from "node:assert/strict";
import { matchScene, ballPath, revisablePiece, showRevisePiece } from "../lib/revise_scenes.js";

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

const P = (id, state, evidence = []) => ({ id, termId: "t1", label: id, state, evidence });
const SRC = [{ id: "s1", text: "Step size matters." }, { id: "s2", text: "Other." }];

test("revisable_prefers_sourced_red_foggiest", () => {
  const r = revisablePiece({ pieces: [P("r", "red", [{ sourceId: "s1" }]), P("y", "yellow", [{ sourceId: "s2" }])], sources: SRC });
  assert.equal(r.piece.id, "r");
  assert.equal(r.source.text, "Step size matters.");
});

test("revisable_falls_back_to_sourced_yellow", () => {
  const r = revisablePiece({ pieces: [P("r", "red"), P("y0", "yellow"), P("y", "yellow", [{ sourceId: "s2" }])], sources: SRC });
  assert.equal(r.piece.id, "y");
  assert.equal(r.source.id, "s2");
});

test("red_foggiest_turns_yellow_when_shown", async () => {
  const { createSession, addPieces } = await import("../lib/session.js");
  const s = createSession("q");
  addPieces(s, "t1", [{ id: "r", label: "Learning rate" }]);
  s.pieces[0].evidence.push({ sourceId: "s1" });
  s.sources.push(SRC[0]);
  const target = revisablePiece(s);
  showRevisePiece(s, target);
  assert.equal(s.pieces[0].state, "yellow");
  assert.equal(s.pieces[0].evidence.at(-1).sourceId, "s1");
});

test("match_engine_part_label", () => {
  assert.equal(matchScene("Combustion chamber", "")?.id, "engine");
  assert.equal(matchScene("Fan", "")?.id, "engine");
});

test("match_engine_sentence", () => {
  const s = "The engine has a diffuser, fan, compressor, combustion chamber, turbine, bypass duct, and nozzle.";
  assert.equal(matchScene("Bypass ratio", s)?.id, "engine");
});

test("engine_scene_has_three_options", () => {
  const scene = matchScene("Nozzle", "");
  assert.equal(scene.options.length, 3);
  assert.equal(scene.sliderLabel, "Push the fan speed");
  assert.equal(scene.options[0], "Air leaves the nozzle faster and thrust goes up");
});
