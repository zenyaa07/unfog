import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession, addPieces, addBranch, addSource, setState, toJSON } from "../lib/session.js";
import { layoutPositions } from "../lib/layout.js";
import { buildPath, replaySteps, replaySnapshots, TOTAL_MS, MIN_STATE_MS, AUDIO_CAP_MS } from "../lib/camera_path.js";

function recorded() {
  let t = 0;
  const now = () => t;
  const s = createSession("What is entropy?", now);
  s.terms = [
    { id: "t-1", term: "entropy", url: "u", context: "" },
    { id: "t-2", term: "microstate", url: "u", context: "" },
  ];
  t = 1000;
  addPieces(s, "t-1", [
    { id: "p1", label: "Disorder", question: "q" },
    { id: "p2", label: "Heat", question: "q" },
  ]);
  t = 5000;
  addSource(s, { id: "s1", text: "Entropy measures disorder.", url: "u" });
  setState(s, "p1", "yellow", { sourceId: "s1" });
  t = 9000;
  addBranch(s, { id: "b1", kind: "deeper", title: "More", url: "u", targetPieceId: "p2" });
  t = 60000;
  setState(s, "p1", "green", { verdict: "understood", audioKey: "a1", transcript: "x", followUpsUsed: 0 });
  t = 61000;
  addPieces(s, "t-2", [{ id: "p3", label: "Count", question: "q" }]);
  t = 300000;
  setState(s, "p2", "yellow", { sourceId: "s1" });
  setState(s, "p2", "green", { verdict: "understood", audioKey: "a2", transcript: "y", followUpsUsed: 1 });
  return toJSON(s);
}

const isAudio = (e) => e.type === "state_changed" && e.payload.to === "green" && e.payload.evidence?.audioKey;

test("path_total_45s", () => {
  const s = recorded();
  const path = buildPath(s, layoutPositions(s), { audioMs: { a1: 3000, a2: 20000 } });
  const last = path.at(-1);
  assert.equal(TOTAL_MS, 45000);
  assert.equal(path[0].t, 0);
  assert.equal(last.t + last.dur, 45000);
  for (const [i, k] of path.entries()) {
    if (k.event.type === "state_changed") assert.ok(k.dur >= MIN_STATE_MS, `state step ${i} too short`);
    if (i) assert.equal(k.t, path[i - 1].t + path[i - 1].dur);
  }
});

test("path_follows_event_order", () => {
  const s = recorded();
  const positions = layoutPositions(s);
  const path = buildPath(s, positions);
  assert.equal(path.length, s.events.length);
  assert.deepEqual(path.map((k) => k.event), s.events);
  assert.deepEqual(path[0].target, positions.get("t-1"));
  assert.deepEqual(path[2].target, positions.get("p1"));
  assert.deepEqual(path[3].target, positions.get("b1"));
  for (const k of path) {
    assert.equal(k.from.length, 3);
    assert.ok(Math.hypot(...k.from.map((v, i) => v - k.target[i])) > 2, "camera sits away from its target");
  }
  const steps = replaySteps(s);
  assert.deepEqual(steps.map((x) => x.apply), s.events);
  assert.deepEqual(steps.map((x) => x.atMs), path.map((k) => k.t));
});

test("audio_events_capped", () => {
  const s = recorded();
  const path = buildPath(s, layoutPositions(s), { audioMs: { a1: 3000, a2: 20000 } });
  const audio = path.filter((k) => isAudio(k.event));
  assert.equal(audio.length, 2);
  assert.equal(audio[0].dur, 3000);
  assert.equal(audio[1].dur, AUDIO_CAP_MS);
  assert.equal(AUDIO_CAP_MS, 8000);
  const unknown = buildPath(s, layoutPositions(s)).filter((k) => isAudio(k.event));
  for (const k of unknown) assert.ok(k.dur <= AUDIO_CAP_MS && k.dur >= MIN_STATE_MS);
});

test("path_accepts_positions_per_step_and_handles_empty", () => {
  const s = recorded();
  const snaps = replaySnapshots(s);
  const path = buildPath(s, (i) => layoutPositions(snaps[i]));
  assert.deepEqual(path[0].target, layoutPositions(snaps[0]).get("t-1"));
  assert.deepEqual(buildPath({ ...s, events: [] }, new Map()), []);
  assert.deepEqual(replaySteps({ ...s, events: [] }), []);
});

test("replay_snapshots_rebuild_session_from_empty", () => {
  const s = recorded();
  const snaps = replaySnapshots(s);
  assert.equal(snaps.length, s.events.length);
  assert.deepEqual(snaps[0].terms.map((t) => t.id), ["t-1"]);
  assert.deepEqual(snaps[0].pieces.map((p) => [p.id, p.state, p.label]), [["p1", "red", "Disorder"], ["p2", "red", "Heat"]]);
  assert.equal(snaps[2].pieces[0].state, "yellow");
  assert.equal(snaps[4].pieces[0].state, "green");
  const end = snaps.at(-1);
  assert.deepEqual(end.terms.map((t) => t.id), ["t-1", "t-2"]);
  assert.deepEqual(end.pieces, s.pieces);
  assert.deepEqual(end.branches, s.branches);
  assert.deepEqual(end.sources, s.sources);
  assert.deepEqual(end.events, s.events);
});

test("path_audio_step_without_loaded_clip_uses_short_duration", () => {
  const s = recorded();
  const withClips = buildPath(s, layoutPositions(s), { audioMs: { a1: 3000, a2: 3000 } });
  const noClip = buildPath(s, layoutPositions(s), { audioMs: { a1: 3000 } });
  const i = noClip.findIndex((k) => k.event.payload?.evidence?.audioKey === "a2");
  assert.equal(withClips[i].dur, 3000);
  assert.notEqual(noClip[i].dur, 3000);
  assert.equal(noClip.at(-1).t + noClip.at(-1).dur, TOTAL_MS);
});

test("replay_snapshots_carry_layout", () => {
  const s = { ...recorded(), layout: { p1: [1, 2, 3] } };
  assert.ok(replaySnapshots(s).every((snap) => snap.layout.p1.join() === "1,2,3"));
});

test("green_closer_than_piece", () => {
  const s = recorded();
  const positions = layoutPositions(s);
  const path = buildPath(s, positions);
  const dist = (k, id) => Math.hypot(...k.from.map((v, i) => v - positions.get(id)[i]));
  const greenStep = path.find((k) => k.event.payload?.to === "green");
  const pieceStep = path.find((k) => k.event.payload?.to === "yellow");
  const flat = (k, id) => Math.hypot(k.from[0] - positions.get(id)[0], k.from[2] - positions.get(id)[2]);
  assert.ok(flat(greenStep, greenStep.event.payload.pieceId) < flat(pieceStep, pieceStep.event.payload.pieceId));
  assert.ok(dist(greenStep, greenStep.event.payload.pieceId) < 3);
});

test("view_distances_match_constraints", () => {
  const s = recorded();
  const positions = layoutPositions(s);
  const path = buildPath(s, positions);
  const flatDist = (k, id) => Math.hypot(k.from[0] - positions.get(id)[0], k.from[2] - positions.get(id)[2]);
  assert.ok(Math.abs(flatDist(path[0], "t-1") - 5) < 1e-9);
  assert.ok(Math.abs(flatDist(path[2], "p1") - 2.8) < 1e-9);
  assert.ok(Math.abs(flatDist(path[3], "b1") - 4) < 1e-9);
  const g = path.find((k) => k.event.payload?.to === "green");
  assert.ok(Math.abs(flatDist(g, "p1") - 1.8) < 1e-9);
});
