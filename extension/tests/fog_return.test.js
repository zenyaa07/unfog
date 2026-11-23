import { test } from "node:test";
import assert from "node:assert/strict";
import { lastClearedAt, returnedFog, nowFor, recallSteps } from "../lib/fog_return.js";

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
