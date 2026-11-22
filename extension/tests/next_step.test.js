import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession, addPieces, setState } from "../lib/session.js";
import { nextStep, markerNumbers, I_GET_IT } from "../lib/next_step.js";

function make(ids) {
  let t = 0;
  const s = createSession("q", () => (t += 10));
  addPieces(s, "t1", ids.map((id) => ({ id, label: id, question: `${id}?` })));
  return s;
}

const understood = { verdict: "understood" };

test("no pieces asks for a highlight", () => {
  assert.deepEqual(nextStep(make([])), { kind: "highlight", text: "Highlight a phrase you don't get" });
});

test("only red pieces asks to scroll", () => {
  assert.deepEqual(nextStep(make(["a", "b"])), {
    kind: "highlight",
    text: "Scroll the page. Unfog is looking for answers",
  });
});

test("first yellow piece says read #1 until opened, then explain", () => {
  const s = make(["a", "b"]);
  setState(s, "a", "yellow", { sourceId: "s1" });
  assert.deepEqual(nextStep(s), { kind: "read", pieceId: "a", marker: 1, text: "Read #1" });
  s.pieces[0].evidence.at(-1).openedAt = 123;
  assert.deepEqual(nextStep(s), { kind: "explain", pieceId: "a", marker: 1, text: "Explain it out loud" });
});

test("after piece 1 turns green the next yellow piece is read #2", () => {
  const s = make(["a", "b"]);
  setState(s, "a", "yellow", { sourceId: "s1" });
  setState(s, "b", "yellow", { sourceId: "s2" });
  setState(s, "a", "green", understood);
  assert.deepEqual(nextStep(s), { kind: "read", pieceId: "b", marker: 2, text: "Read #2" });
});

test("all green is done", () => {
  const s = make(["a"]);
  setState(s, "a", "yellow", { sourceId: "s1" });
  setState(s, "a", "green", understood);
  assert.deepEqual(nextStep(s), { kind: "done", text: "All clear. Press End to see your replay" });
});

test("markerNumbers follows yellow order and never renumbers", () => {
  const s = make(["a", "b", "c"]);
  setState(s, "c", "yellow", { sourceId: "s3" });
  setState(s, "a", "yellow", { sourceId: "s1" });
  setState(s, "b", "yellow", { sourceId: "s2" });
  assert.deepEqual([...markerNumbers(s)], [["c", 1], ["a", 2], ["b", 3]]);
  setState(s, "c", "green", understood);
  assert.deepEqual([...markerNumbers(s)], [["c", 1], ["a", 2], ["b", 3]]);
});

test("red pieces have no marker", () => {
  const s = make(["a", "b"]);
  setState(s, "b", "yellow", { sourceId: "s2" });
  assert.equal(markerNumbers(s).has("a"), false);
  assert.equal(markerNumbers(s).get("b"), 1);
});

test("opened yellow piece asks to explain, button label is I get it!", () => {
  const s = make(["a"]);
  setState(s, "a", "yellow", { sourceId: "s1" });
  s.pieces[0].evidence.at(-1).openedAt = 99;
  assert.equal(nextStep(s).kind, "explain");
  assert.equal(I_GET_IT, "I get it!");
});

test("markerNumbers tolerates a session without events", () => {
  assert.equal(markerNumbers({}).size, 0);
});
