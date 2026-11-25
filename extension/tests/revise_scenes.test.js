import { test } from "node:test";
import assert from "node:assert/strict";
import { matchScene, ballPath, revisablePiece, showRevisePiece, checkPrediction, isPushed, effectFor, failureFor, advanceFailure, startFailure, resetValueFor, failureFx, mergeEffect, FAILURE_MS } from "../lib/revise_scenes.js";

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

test("scene_per_part_label", () => {
  const ids = { Fan: "fan", Compressor: "compressor", "Combustion chamber": "combustion chamber", Turbine: "turbine", Nozzle: "nozzle" };
  for (const [label, part] of Object.entries(ids)) {
    const scene = matchScene(label, "");
    assert.equal(scene.part, part);
    assert.equal(scene.id, `engine-${part}`);
  }
});

test("match_engine_sentence", () => {
  const s = "The engine has a diffuser, fan, compressor, combustion chamber, turbine, bypass duct, and nozzle.";
  assert.equal(matchScene("Bypass ratio", s)?.part, "fan");
  assert.equal(matchScene("Nozzle", s)?.part, "nozzle");
});

test("part_scenes_have_three_options_and_valid_answer", () => {
  for (const part of ["fan", "compressor", "combustion chamber", "turbine", "nozzle"]) {
    const scene = matchScene(part, "");
    assert.equal(scene.options.length, 3);
    assert.ok(scene.answer >= 0 && scene.answer < 3);
    assert.ok(scene.why.length > 10);
    assert.ok(scene.sliderLabel);
  }
  assert.equal(matchScene("Fan", "").sliderLabel, "Spin the fan faster");
  assert.equal(matchScene("Fan", "").options[0], "Thrust goes up");
});

test("learning_rate_still_wins_and_has_no_answer", () => {
  assert.equal(matchScene("Learning rate", "the fan")?.id, "learning-rate");
  assert.equal(checkPrediction(matchScene("Learning rate", ""), 0), null);
});

test("check_prediction", () => {
  const scene = matchScene("Turbine", "");
  assert.equal(checkPrediction(scene, scene.answer), true);
  assert.equal(checkPrediction(scene, (scene.answer + 1) % 3), false);
});

test("is_pushed_threshold", () => {
  const scene = matchScene("Compressor", "");
  assert.equal(isPushed(scene, 0.2), false);
  assert.equal(isPushed(scene, scene.pushedAt), false);
  assert.equal(isPushed(scene, 0.9), true);
  assert.equal(isPushed(matchScene("Learning rate", ""), 1.7), true);
  assert.equal(isPushed(matchScene("Learning rate", ""), 1.0), false);
});

test("effects_by_part", () => {
  const at = (label, v) => effectFor(matchScene(label, ""), v);
  assert.ok(at("Fan", 1).fan > at("Fan", 0.2).fan);
  assert.equal(at("Compressor", 0.5).shake, 0);
  assert.ok(at("Compressor", 1).shake > 0);
  assert.ok(at("Combustion chamber", 1).flame > at("Combustion chamber", 0).flame);
  assert.ok(at("Turbine", 1).glow > at("Turbine", 0.1).glow);
  assert.ok(at("Nozzle", 1).squeeze > at("Nozzle", 0).squeeze);
  assert.ok(Object.values(at("Nozzle", 5)).every((x) => x <= 1));
});

import { readoutFor, reviseStep, REVISE_STEPS } from "../lib/revise_scenes.js";

const read = (label, v) => readoutFor(matchScene(label, ""), v);

test("readout_none_for_learning_rate", () => {
  assert.equal(readoutFor(matchScene("Learning rate", ""), 1), null);
});

test("fan_thrust_scales_with_speed_squared", () => {
  const slow = read("Fan", 0);
  const fast = read("Fan", 1);
  assert.equal(slow.value, 60);
  assert.equal(fast.value, 110);
  assert.match(slow.detail, /36%/);
  assert.match(fast.detail, /121%/);
  assert.equal(read("Fan", 0.6).over, false);
  assert.equal(read("Fan", 0.8).over, true);
  assert.match(read("Fan", 0.8).detail, /overstressed/);
});

test("compressor_surges_past_ratio_40", () => {
  assert.equal(read("Compressor", 0).value, 10);
  assert.equal(read("Compressor", 1).value, 50);
  assert.equal(read("Compressor", 0.7).over, false);
  assert.equal(read("Compressor", 0.8).over, true);
  assert.match(read("Compressor", 0.8).detail, /surge/i);
});

test("combustion_fuel_raises_turbine_inlet_temperature", () => {
  const lean = read("Combustion chamber", 0);
  const rich = read("Combustion chamber", 1);
  assert.ok(rich.temperature > lean.temperature);
  assert.equal(read("Combustion chamber", 0.5).over, false);
  assert.equal(read("Combustion chamber", 0.7).over, true);
  assert.ok(read("Combustion chamber", 0.7).temperature > 1700);
});

test("turbine_overheats_past_1700_k", () => {
  assert.equal(read("Turbine", 0).value, 1200);
  assert.equal(read("Turbine", 1).value, 2000);
  assert.equal(read("Turbine", 0.6).over, false);
  assert.equal(read("Turbine", 0.7).over, true);
});

test("nozzle_smaller_area_raises_back_pressure", () => {
  assert.equal(read("Nozzle", 0).value, 100);
  assert.equal(read("Nozzle", 1).value, 50);
  assert.match(read("Nozzle", 1).detail, /200%/);
  assert.equal(read("Nozzle", 0.5).over, false);
  assert.equal(read("Nozzle", 0.8).over, true);
});

test("part_scenes_have_assumption_note_and_threshold_matches_over", () => {
  for (const part of ["fan", "compressor", "combustion chamber", "turbine", "nozzle"]) {
    const scene = matchScene(part, "");
    assert.match(scene.note, /^Simple model:/);
    for (const v of [0, 0.3, 0.6, 0.9, 1]) assert.equal(readoutFor(scene, v).over, isPushed(scene, v));
  }
});

test("effect_shake_starts_at_surge_line", () => {
  assert.equal(effectFor(matchScene("Compressor", ""), 0.75).shake, 0);
  assert.ok(effectFor(matchScene("Compressor", ""), 0.8).shake > 0);
});

test("revise_step_progression", () => {
  assert.deepEqual(REVISE_STEPS, ["Predict", "Push", "Watch", "Explain"]);
  assert.equal(reviseStep({}), 0);
  assert.equal(reviseStep({ predicted: true }), 1);
  assert.equal(reviseStep({ predicted: true, moved: true }), 1);
  assert.equal(reviseStep({ predicted: true, pushed: true }), 2);
  assert.equal(reviseStep({ predicted: true, pushed: true, paused: true }), 3);
});

test("over_agrees_with_rounded_display", () => {
  for (const part of ["fan", "compressor", "combustion chamber", "turbine", "nozzle"]) {
    const scene = matchScene(part, "");
    for (let i = 0; i <= 50; i++) {
      const r = readoutFor(scene, i / 50);
      if (r.over) assert.doesNotMatch(r.detail, /by 0\b/, part);
    }
  }
  const turb = matchScene("Turbine", "");
  assert.equal(readoutFor(turb, 0.625).over, false);
  assert.equal(readoutFor(turb, 0.62).over, false);
  assert.equal(readoutFor(turb, 0.63).over, true);
});

test("wording_updates", () => {
  assert.match(matchScene("Nozzle", "").why, /compressor moves toward surge/);
  assert.match(matchScene("Turbine", "").why, /allows 1700 K/);
  assert.match(matchScene("Compressor", "").read(35, false).text, /Pressure ratio at this speed .*surge at 40 in this model/);
  assert.match(matchScene("Combustion chamber", "").note, /38 K hotter per 0\.001/);
});

const partScene = (name) => matchScene(name, "");

test("failure_kind_per_part", () => {
  assert.equal(failureFor(partScene("compressor")).kind, "surge");
  assert.equal(failureFor(partScene("turbine")).kind, "overheat");
  assert.equal(failureFor(partScene("combustion chamber")).kind, "flare");
  assert.equal(failureFor(partScene("nozzle")).kind, "choke");
  assert.equal(failureFor(partScene("fan")).kind, "overspeed");
  assert.ok(failureFor(partScene("fan")).label);
  assert.equal(failureFor(matchScene("Learning rate", "")), null);
});

test("failure_runs_then_fails_then_pauses_after_1500_ms", () => {
  let s = startFailure();
  assert.equal(s.phase, "running");
  s = advanceFailure(s, { over: false, dt: 500 });
  assert.equal(s.phase, "running");
  s = advanceFailure(s, { over: true, dt: 16 });
  assert.equal(s.phase, "failing");
  s = advanceFailure(s, { over: true, dt: FAILURE_MS - 100 });
  assert.equal(s.phase, "failing");
  s = advanceFailure(s, { over: true, dt: 200 });
  assert.equal(s.phase, "paused");
});

test("failure_slider_pulled_back_while_failing_returns_to_running", () => {
  let s = advanceFailure(startFailure(), { over: true, dt: 16 });
  s = advanceFailure(s, { over: false, dt: 16 });
  assert.equal(s.phase, "running");
  assert.equal(s.t, 0);
});

test("failure_paused_stays_paused_until_reset", () => {
  let s = advanceFailure(startFailure(), { over: true, dt: 16 });
  s = advanceFailure(s, { over: true, dt: FAILURE_MS });
  s = advanceFailure(s, { over: false, dt: 1000 });
  assert.equal(s.phase, "paused");
  assert.equal(startFailure().phase, "running");
});

test("reset_value_is_below_threshold_for_every_part", () => {
  for (const n of ["fan", "compressor", "combustion chamber", "turbine", "nozzle"]) {
    const sc = partScene(n);
    assert.ok(!isPushed(sc, resetValueFor(sc)), n);
  }
});

test("surge_stutters_rotor_and_shakes", () => {
  const run = { phase: "failing", t: 0 };
  const speeds = new Set([0, 100, 200, 300, 400, 500].map((t) => failureFx("surge", { phase: "failing", t }, false).spin));
  assert.ok(speeds.has(0) && speeds.has(1));
  assert.equal(failureFx("surge", run, false).shake, 1);
});

test("overheat_glow_ramps_in", () => {
  const g = (t) => failureFx("overheat", { phase: "failing", t }, false).glow;
  assert.ok(g(200) < g(1000));
  assert.equal(g(FAILURE_MS), 1);
});

test("flare_and_choke_and_overspeed_effects", () => {
  assert.ok(failureFx("flare", { phase: "failing", t: 300 }, false).flame >= 1);
  assert.ok(failureFx("choke", { phase: "failing", t: 300 }, false).shake > 0);
  assert.ok(failureFx("overspeed", { phase: "failing", t: 300 }, false).shake > 0);
});

test("paused_freezes_motion_but_keeps_failure_colour", () => {
  const p = { phase: "paused", t: FAILURE_MS };
  const fx = failureFx("overheat", p, false);
  assert.equal(fx.shake, 0);
  assert.equal(fx.spin, 0);
  assert.equal(fx.glow, 1);
  assert.ok(failureFx("flare", p, false).flame >= 1);
});

test("reduced_motion_has_no_shake_and_static_colour", () => {
  for (const k of ["surge", "overheat", "flare", "choke", "overspeed"]) {
    const fx = failureFx(k, { phase: "failing", t: 100 }, true);
    assert.equal(fx.shake, 0, k);
  }
  assert.equal(failureFx("overheat", { phase: "failing", t: 0 }, true).glow, 1);
  assert.ok(failureFx("flare", { phase: "failing", t: 0 }, true).flame >= 1);
});

test("running_phase_adds_nothing_and_merge_combines", () => {
  const fx = failureFx("surge", startFailure(), false);
  assert.deepEqual(fx, { spin: 1, shake: 0, glow: 0, flame: 0 });
  const base = { fan: 0.35, shake: 0.2, flame: 0, glow: 0.4, squeeze: 0.1 };
  const m = mergeEffect(base, { spin: 0, shake: 1, glow: 0.2, flame: 1 });
  assert.deepEqual(m, { fan: 0, shake: 1, flame: 1, glow: 0.4, squeeze: 0.1 });
});
