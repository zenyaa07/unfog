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
