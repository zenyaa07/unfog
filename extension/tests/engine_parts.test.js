import { test } from "node:test";
import assert from "node:assert/strict";
import { PARTS, partFor, explodeOffset } from "../lib/engine_parts.js";

test("part_for_matches_labels", () => {
  assert.equal(partFor("Fan"), "fan");
  assert.equal(partFor("  COMPRESSOR "), "compressor");
  assert.equal(partFor("Combustor"), "combustion chamber");
  assert.equal(partFor("combustion chamber"), "combustion chamber");
  assert.equal(partFor("Turbine blades"), "turbine");
  assert.equal(partFor("Nozzle"), "nozzle");
});

test("part_for_unknown_null", () => {
  assert.equal(partFor("landing gear"), null);
  assert.equal(partFor(""), null);
  assert.equal(partFor(undefined), null);
});

test("explode_zero_is_assembled", () => {
  PARTS.forEach((_, i) => assert.equal(explodeOffset(i, 0), 0));
});

test("explode_one_spaced_and_centred", () => {
  const offsets = PARTS.map((_, i) => explodeOffset(i, 1));
  for (let i = 1; i < offsets.length; i++) assert.ok(Math.abs(offsets[i] - offsets[i - 1] - 1.4) < 1e-9);
  assert.equal(explodeOffset(2, 1), 0);
  assert.ok(Math.abs(offsets.reduce((a, b) => a + b, 0)) < 1e-9);
});

test("parts_in_airflow_order", () => {
  assert.deepEqual(PARTS, ["fan", "compressor", "combustion chamber", "turbine", "nozzle"]);
});

test("part_for_whole_words_only", async () => {
  const { partFor } = await import("../lib/engine_parts.js");
  assert.equal(partFor("infant"), null);
  assert.equal(partFor("The Fan spins"), "fan");
  assert.equal(partFor("Turbines"), "turbine");
});

import { partStates, viewFor, branchMarks, stateLook, fitDistance } from "../lib/engine_parts.js";

const piece = (id, label, state) => ({ id, label, state, evidence: [] });
const engineSession = (states = ["red", "yellow", "green", "red", "red"]) => ({
  pieces: ["Fan", "Compressor", "Combustion chamber", "Turbine", "Nozzle"].map((l, i) => piece(`p${i}`, l, states[i])),
  branches: [],
});

test("part_states_map_piece_colours", () => {
  const s = partStates(engineSession());
  assert.deepEqual(Object.fromEntries(s), { fan: "none", compressor: "read", "combustion chamber": "ok", turbine: "none", nozzle: "none" });
});

test("part_states_take_best_piece_per_part", () => {
  const s = { pieces: [piece("a", "Fan", "red"), piece("b", "Fan blades", "green")], branches: [] };
  assert.equal(partStates(s).get("fan"), "ok");
});

test("view_for_machine_or_maths", () => {
  assert.equal(viewFor(engineSession()), "engine");
  assert.equal(viewFor({ pieces: [piece("a", "Gradient", "red"), piece("b", "Learning rate", "red"), piece("c", "Loss", "red")] }), "map");
  assert.equal(viewFor({ pieces: [piece("a", "Fan", "red"), piece("b", "Loss", "red")] }), "map");
  assert.equal(viewFor({ pieces: [] }), "map");
});

test("branch_marks_pin_or_arc", () => {
  const s = engineSession();
  s.branches = [
    { id: "b1", kind: "deeper", title: "Bypass ratio", url: "u", targetPieceId: "p0" },
    { id: "b2", kind: "connect", title: "Pressure ratio: compressor to turbine", url: "u", targetPieceId: "p1" },
    { id: "b3", kind: "deeper", title: "Lost", url: "u", targetPieceId: "missing" },
  ];
  assert.deepEqual(branchMarks(s), [
    { type: "pin", part: "fan", title: "Bypass ratio", url: "u" },
    { type: "arc", from: "compressor", to: "turbine", title: "Pressure ratio: compressor to turbine", url: "u" },
  ]);
});

test("state_look_ghost_outline_metal", () => {
  assert.deepEqual(stateLook("none"), { transparent: true, opacity: 0.14, metal: false, outline: false });
  assert.deepEqual(stateLook("read"), { transparent: false, opacity: 1, metal: false, outline: true });
  assert.deepEqual(stateLook("ok"), { transparent: false, opacity: 1, metal: true, outline: false });
});

test("fit_distance_grows_when_view_is_narrow", () => {
  const wide = fitDistance(3, 35, 16 / 9);
  const narrow = fitDistance(3, 35, 0.5);
  assert.ok(narrow > wide * 1.5);
  assert.ok(Math.abs(wide - (3 * 0.85) / Math.sin((35 * Math.PI) / 360)) < 1e-9);
});

import { layoutLabels, shaftSpan } from "../lib/engine_parts.js";

test("explode_custom_spacing_keeps_airflow_order", () => {
  const offsets = PARTS.map((_, i) => explodeOffset(i, 1, 2));
  for (let i = 1; i < offsets.length; i++) assert.ok(Math.abs(offsets[i] - offsets[i - 1] - 2) < 1e-9);
  assert.ok(offsets[0] < offsets[4]);
});

test("shaft_span_covers_all_points", () => {
  const s = shaftSpan([3, -2, 0.5], 0.25);
  assert.equal(s.centre, 0.5);
  assert.equal(s.length, 5.5);
});

const overlaps = (a, b) => a.left < b.left + b.w && b.left < a.left + a.w && a.top < b.top + b.h && b.top < a.top + a.h;

test("layout_labels_never_overlap", () => {
  const items = PARTS.map((id, i) => ({ id, x: 100 + i * 12, y: 200 + (i % 2) * 5, w: 90, h: 20 }));
  const out = layoutLabels(items);
  assert.equal(out.length, 5);
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) assert.ok(!overlaps(out[i], out[j]), `${out[i].id} vs ${out[j].id}`);
});

test("layout_labels_alternate_rows_and_clear_anchors", () => {
  const items = [0, 1, 2].map((i) => ({ id: String(i), x: i * 200, y: 100, w: 50, h: 20 }));
  const out = layoutLabels(items, { lead: 30 });
  assert.deepEqual(out.map((o) => o.above), [true, false, true]);
  for (const o of out) assert.ok(o.above ? o.top + o.h <= o.ay - 30 : o.top >= o.ay + 30);
  assert.equal(out[0].left, -25);
  assert.deepEqual(layoutLabels([]), []);
});

test("layout_labels_clamp_rows_inside_bounds_without_overlap", () => {
  const items = [0, 1, 2].map((i) => ({ id: String(i), x: 5 + i * 10, y: 100, w: 60, h: 20 }));
  const out = layoutLabels(items, { bounds: { left: 0, right: 400 } });
  for (const o of out) assert.ok(o.left >= 0 && o.left + o.w <= 400, o.id);
  const edge = layoutLabels([{ id: "a", x: 395, y: 100, w: 60, h: 20 }], { bounds: { left: 0, right: 400 } });
  assert.equal(edge[0].left + edge[0].w, 400);
  const free = layoutLabels(items);
  assert.ok(free[0].left < 0);
});
