import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createSession,
  addPieces,
  addBranch,
  setState,
  reddest,
  toJSON,
  fromJSON,
} from "../lib/session.js";

function clock(start = 1000) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => {
    t += ms;
  };
  return now;
}

function seeded(now = clock()) {
  const s = createSession("What is entropy?", now);
  addPieces(s, "t1", [
    { id: "p1", label: "Disorder", question: "What is disorder?" },
    { id: "p2", label: "Heat", question: "How does heat flow?" },
  ]);
  return s;
}

test("red_to_yellow_to_green", () => {
  const s = seeded();
  assert.equal(s.pieces[0].state, "red");
  setState(s, "p1", "yellow", { sourceId: "src1" });
  assert.equal(s.pieces[0].state, "yellow");
  setState(s, "p1", "green", { verdict: "understood", audioKey: "a1" });
  assert.equal(s.pieces[0].state, "green");
  assert.equal(s.pieces[0].evidence.length, 2);
  assert.equal(s.pieces[0].evidence[0].sourceId, "src1");
});

test("red_to_green_throws", () => {
  const s = seeded();
  assert.throws(() => setState(s, "p1", "green", { verdict: "understood" }), /red/);
  assert.equal(s.pieces[0].state, "red");
});

test("green_requires_understood", () => {
  const s = seeded();
  setState(s, "p1", "yellow", {});
  assert.throws(() => setState(s, "p1", "green", { verdict: "partial" }), /understood/);
  assert.throws(() => setState(s, "p1", "green", {}), /understood/);
  assert.equal(s.pieces[0].state, "yellow");
  setState(s, "p1", "green", { verdict: "understood" });
  assert.throws(() => setState(s, "p1", "yellow", {}), /green/);
  assert.throws(() => setState(s, "p1", "green", { verdict: "understood" }), /green/);
});

test("repeat_yellow_is_noop", () => {
  const s = seeded();
  setState(s, "p1", "yellow", { sourceId: "a" });
  const before = s.events.length;
  setState(s, "p1", "yellow", { sourceId: "b" });
  assert.equal(s.events.length, before);
  assert.equal(s.pieces[0].evidence.length, 1);
});

test("unknown_piece_throws", () => {
  const s = seeded();
  assert.throws(() => setState(s, "nope", "yellow", {}), /nope/);
});

test("events_logged_in_order", () => {
  const now = clock(5000);
  const s = seeded(now);
  now.advance(100);
  addBranch(s, { id: "b1", kind: "deeper", title: "T", url: "https://x.test", targetPieceId: "p1" });
  now.advance(200);
  setState(s, "p1", "yellow", { sourceId: "s1" });
  now.advance(300);
  setState(s, "p1", "green", { verdict: "understood" });
  const types = s.events.map((e) => e.type);
  assert.deepEqual(types, ["pieces_added", "branch_added", "state_changed", "state_changed"]);
  assert.deepEqual(
    s.events.map((e) => e.t),
    [0, 100, 300, 600]
  );
  assert.deepEqual(s.events[2].payload, {
    pieceId: "p1",
    from: "red",
    to: "yellow",
    evidence: { sourceId: "s1" },
  });
});

test("reddest_skips_yellow", () => {
  const s = seeded();
  assert.equal(reddest(s), "p1");
  setState(s, "p1", "yellow", {});
  assert.equal(reddest(s), "p2");
  setState(s, "p2", "yellow", {});
  assert.equal(reddest(s), null);
});

test("restore_from_json", () => {
  const now = clock();
  const s = seeded(now);
  addBranch(s, { id: "b1", kind: "connect", title: "T", url: "u", targetPieceId: "p2" });
  setState(s, "p1", "yellow", { sourceId: "s1" });
  const wire = JSON.parse(JSON.stringify(toJSON(s)));
  assert.deepEqual(Object.keys(wire).sort(), [
    "branches", "events", "goals", "id", "layout", "links", "pieces", "question", "sources", "startedAt",
  ]);
  const r = fromJSON(wire);
  assert.deepEqual(toJSON(r), wire);
  setState(r, "p1", "green", { verdict: "understood" });
  assert.equal(r.pieces[0].state, "green");
  assert.equal(s.pieces[0].state, "yellow");
});

test("addSource stores a source once and logs it", async () => {
  const { addSource } = await import("../lib/session.js");
  const s = seeded();
  addSource(s, { id: "s-1", text: "A sentence.", url: "https://x.test" });
  addSource(s, { id: "s-1", text: "A sentence.", url: "https://x.test" });
  assert.equal(s.sources.length, 1);
  assert.deepEqual(s.sources[0], { id: "s-1", text: "A sentence.", url: "https://x.test" });
  assert.equal(s.events.filter((e) => e.type === "source_added").length, 1);
});

test("createSession stores goals and defaults to empty", () => {
  assert.equal(createSession("q", clock(), [{ id: "g1", text: "t" }]).goals.length, 1);
  assert.deepEqual(createSession("q", clock()).goals, []);
});

test("fromJSON keeps goals and defaults old sessions to empty", () => {
  const s = createSession("q", clock(), [{ id: "g1", text: "t" }]);
  assert.deepEqual(fromJSON(toJSON(s)).goals, [{ id: "g1", text: "t" }]);
  const { goals, ...old } = toJSON(s);
  assert.deepEqual(fromJSON(old).goals, []);
});

test("from_json_defaults_layout", () => {
  assert.deepEqual(fromJSON({ question: "q", pieces: [], branches: [], sources: [], events: [], startedAt: 0 }).layout, {});
  assert.deepEqual(createSession("q").layout, {});
});
