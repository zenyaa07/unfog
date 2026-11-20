import { test } from "node:test";
import assert from "node:assert/strict";
import { stepTimeline, explainerCandidates, latestMissingPiece, HOLD_MS, REDUCED_HOLD_MS } from "../lib/explainer_timeline.js";

const script = {
  steps: [
    { moves: [] },
    { moves: [{ ms: 400 }, { ms: 1200 }] },
    { moves: [{ ms: 1500 }] },
  ],
};

test("steps are back to back and end after the longest move plus the caption hold", () => {
  const t = stepTimeline(script);
  assert.deepEqual(t, [
    { stepIndex: 0, startMs: 0, endMs: HOLD_MS },
    { stepIndex: 1, startMs: HOLD_MS, endMs: HOLD_MS + 1200 + HOLD_MS },
    { stepIndex: 2, startMs: 2 * HOLD_MS + 1200, endMs: 3 * HOLD_MS + 2700 },
  ]);
});

test("reduced motion gives every step a 600 ms hold", () => {
  assert.equal(REDUCED_HOLD_MS, 600);
  assert.deepEqual(stepTimeline(script, { reduced: true }), [
    { stepIndex: 0, startMs: 0, endMs: 600 },
    { stepIndex: 1, startMs: 600, endMs: 1200 },
    { stepIndex: 2, startMs: 1200, endMs: 1800 },
  ]);
});

test("empty script has an empty timeline", () => {
  assert.deepEqual(stepTimeline({ steps: [] }), []);
});

const piece = (id, state, evidence) => ({ id, label: id, state, evidence });

test("yellow pieces and green pieces that needed 2 follow-ups are offered", () => {
  const pieces = [
    piece("r", "red", []),
    piece("y", "yellow", [{ sourceId: "s1" }]),
    piece("g0", "green", [{ sourceId: "s1" }, { verdict: "understood", followUpsUsed: 0 }]),
    piece("g1", "green", [{ sourceId: "s1" }, { verdict: "understood", followUpsUsed: 1 }]),
    piece("g2", "green", [{ sourceId: "s2" }, { verdict: "understood", followUpsUsed: 2 }]),
  ];
  assert.deepEqual(
    explainerCandidates(pieces).map((p) => p.id),
    ["y", "g2"],
  );
});

test("a piece with no source sentence cannot be offered", () => {
  assert.deepEqual(explainerCandidates([piece("y", "yellow", [{}])]), []);
});

test("latest missing piece is read from evidence, even after the piece turned green", () => {
  const p = piece("g", "green", [{ sourceId: "s1", missingPiece: "old" }, { sourceId: "s1", missingPiece: "why it breaks" }, { verdict: "understood" }]);
  assert.equal(latestMissingPiece(p), "why it breaks");
  assert.equal(latestMissingPiece(piece("y", "yellow", [{ sourceId: "s1" }])), "");
});
