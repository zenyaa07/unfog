import { test } from "node:test";
import assert from "node:assert/strict";
import { lastClearedAt, returnedFog, nowFor, recallSteps, weekFog, weekDayAt } from "../lib/fog_return.js";
import { PARTS } from "../lib/engine_parts.js";

const DAY = 24 * 60 * 60 * 1000;

function session() {
  const green = (pieceId, t, audioKey) => ({ t, type: "state_changed", payload: { pieceId, from: "yellow", to: "green", evidence: { verdict: "understood", audioKey } } });
  return {
    startedAt: 1000,
    pieces: [
      { id: "p1", label: "Fan", state: "green", evidence: [{ sourceId: "s1" }, { verdict: "understood", audioKey: "a-old" }, { verdict: "understood", audioKey: "a-new" }] },
      { id: "p2", label: "Nozzle", state: "red", evidence: [] },
    ],
    sources: [{ id: "s1", text: "The fan pulls air in.", url: "https://example.org" }],
    events: [green("p1", 500, "a-old"), green("p1", 900, "a-new")],
  };
}

test("fresh_clear_has_no_fog", () => {
  assert.equal(lastClearedAt(session(), "p1"), 1900);
  assert.equal(returnedFog(1900, 1900), 0);
  assert.equal(returnedFog(0, DAY - 1), 0);
  assert.ok(Math.abs(returnedFog(0, 2.5 * DAY) - 0.5) < 1e-9);
});

test("fog_full_at_four_days", () => {
  assert.equal(returnedFog(0, 4 * DAY), 1);
  assert.equal(returnedFog(0, 9 * DAY), 1);
});

test("never_cleared_is_foggy", () => {
  assert.equal(lastClearedAt(session(), "p2"), null);
  assert.equal(lastClearedAt(session(), "missing"), null);
  assert.equal(returnedFog(null, 5), 1);
});

test("days_param_offsets_now", () => {
  assert.equal(nowFor("?days=3", 10), 10 + 3 * DAY);
  assert.equal(nowFor("", 10), 10);
  assert.equal(nowFor("?days=abc", 10), 10);
  assert.equal(nowFor("?x=1&days=0.5", 0), DAY / 2);
});

test("recall_steps_uses_latest_audio", () => {
  const s = session();
  assert.deepEqual(recallSteps(s.pieces[0], s), { audioKey: "a-new", sentence: "The fan pulls air in." });
  assert.deepEqual(recallSteps(s.pieces[1], s), { audioKey: null, sentence: null });
  assert.deepEqual(recallSteps(null, s), { audioKey: null, sentence: null });
});

function weekSession() {
  const green = (pieceId, t) => ({ t, type: "state_changed", payload: { pieceId, from: "yellow", to: "green" } });
  return {
    startedAt: 0,
    pieces: [
      { id: "a", label: "Fan", state: "green", evidence: [] },
      { id: "b", label: "Turbine", state: "green", evidence: [] },
      { id: "c", label: "Compressor", state: "yellow", evidence: [] },
      { id: "d", label: "Nozzle", state: "red", evidence: [] },
    ],
    events: [green("a", 0), green("b", 2 * DAY)],
  };
}

test("week_fog_covers_every_part_and_starts_from_today", () => {
  const fog = weekFog(weekSession(), 0, 2 * DAY);
  assert.deepEqual([...fog.keys()], PARTS);
  assert.equal(fog.get("turbine"), 0);
  assert.equal(fog.get("fan"), returnedFog(0, 2 * DAY));
});

test("week_fog_never_decreases_and_reaches_ghost_by_day_7", () => {
  const s = weekSession();
  let prev = weekFog(s, 0, 2 * DAY);
  for (let d = 0.25; d <= 7; d += 0.25) {
    const next = weekFog(s, d, 2 * DAY);
    for (const p of PARTS) assert.ok(next.get(p) >= prev.get(p), `${p} at day ${d}`);
    prev = next;
  }
  assert.equal(prev.get("fan"), 1);
  assert.equal(prev.get("turbine"), 1);
});

test("week_fog_follows_each_parts_own_clear_time", () => {
  const fog = weekFog(weekSession(), 1.5, 2 * DAY);
  assert.ok(Math.abs(fog.get("fan") - returnedFog(0, 3.5 * DAY)) < 1e-9);
  assert.ok(fog.get("fan") > fog.get("turbine"));
});

test("week_fog_keeps_unfinished_parts_ghost", () => {
  for (const d of [0, 3, 7]) {
    const fog = weekFog(weekSession(), d, 2 * DAY);
    assert.equal(fog.get("compressor"), 1);
    assert.equal(fog.get("nozzle"), 1);
    assert.equal(fog.get("combustion chamber"), 1);
  }
});

test("week_day_at_is_linear_and_clamped", () => {
  assert.equal(weekDayAt(0, 4000, 7), 0);
  assert.equal(weekDayAt(2000, 4000, 7), 3.5);
  assert.equal(weekDayAt(9000, 4000, 7), 7);
  assert.equal(weekDayAt(-5, 4000, 7), 0);
});
