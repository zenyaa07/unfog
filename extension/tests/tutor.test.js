import { test } from "node:test";
import assert from "node:assert/strict";
import { startTutor, nextTutorStep, shouldResendWithTranscript, feedbackTags, MAX_FOLLOW_UPS } from "../lib/tutor.js";

test("understood turns green", () => {
  assert.deepEqual(nextTutorStep(startTutor(), "understood"), { action: "green", followUpsLeft: 2 });
});

test("two follow-ups then come back later", () => {
  assert.equal(MAX_FOLLOW_UPS, 2);
  let s = startTutor();
  s = nextTutorStep(s, "partly");
  assert.deepEqual(s, { action: "follow_up", followUpsLeft: 1 });
  s = nextTutorStep(s, "not_yet");
  assert.deepEqual(s, { action: "follow_up", followUpsLeft: 0 });
  assert.deepEqual(nextTutorStep(s, "partly"), { action: "come_back", followUpsLeft: 0 });
});

test("understood after a follow-up still turns green", () => {
  const s = nextTutorStep(startTutor(), "partly");
  assert.equal(nextTutorStep(s, "understood").action, "green");
});

test("unknown verdict never turns green", () => {
  assert.equal(nextTutorStep(startTutor(), "UNDERSTOOD").action, "follow_up");
});

test("resend with transcript only once, only after rules", () => {
  assert.equal(shouldResendWithTranscript({ provider: "rules" }, "hi", false), true);
  assert.equal(shouldResendWithTranscript({ provider: "rules" }, "hi", true), false);
  assert.equal(shouldResendWithTranscript({ provider: "rules" }, "  ", false), false);
  assert.equal(shouldResendWithTranscript({ provider: "gemini" }, "hi", false), false);
});

test("resend browser transcript when the prepared pack got audio it cannot hear", () => {
  assert.equal(shouldResendWithTranscript({ provider: "prepared", transcript: "" }, "hot gas spins it", false), true);
  assert.equal(shouldResendWithTranscript({ provider: "prepared", transcript: "said it" }, "said it", false), false);
});

test("relatedSources gives sourced siblings from the same highlight, max 4", async () => {
  const { relatedSources } = await import("../lib/tutor.js");
  const src = (id, text) => ({ id, text });
  const piece = (id, termId, sourceId) => ({ id, termId, label: id.toUpperCase(), evidence: sourceId ? [{ sourceId }] : [] });
  const session = {
    sources: [src("s1", "one"), src("s2", "two"), src("s3", "three")],
    pieces: [piece("a", "t1", "s1"), piece("b", "t1", "s2"), piece("c", "t1"), piece("d", "t2", "s3")],
  };
  assert.deepEqual(relatedSources(session, session.pieces[0]), [{ label: "B", sourceSentence: "two" }]);
  assert.deepEqual(relatedSources(session, session.pieces[3]), []);
});

test("feedbackTags shows misconception then missing link, never for rules", () => {
  const data = { provider: "prepared", misconception: "You said heat.", missingPiece: "that pressure rises" };
  assert.deepEqual(feedbackTags(data), [
    { tag: "Misconception", text: "You said heat." },
    { tag: "Missing link", text: "that pressure rises" },
  ]);
  assert.deepEqual(feedbackTags({ provider: "groq", misconception: "", missingPiece: "x" }), [{ tag: "Missing link", text: "x" }]);
  assert.deepEqual(feedbackTags({ ...data, provider: "rules" }), []);
  assert.deepEqual(feedbackTags({ provider: "groq" }), []);
});

test("related_sources_reads_source_from_green_piece", async () => {
  const { relatedSources } = await import("../lib/tutor.js");
  const session = {
    sources: [{ id: "s1", text: "The turbine drives the compressor." }],
    pieces: [
      { id: "a", termId: "t", label: "Compressor", evidence: [] },
      { id: "b", termId: "t", label: "Turbine", evidence: [{ sourceId: "s1" }, { verdict: "understood" }] },
    ],
  };
  assert.deepEqual(relatedSources(session, session.pieces[0]), [{ label: "Turbine", sourceSentence: "The turbine drives the compressor." }]);
});

import { segmentTranscript, linksToCredit } from "../lib/tutor.js";
import { joinResults } from "../lib/recorder.js";

const flat = (segs) => segs.map((s) => s.text).join("");

test("segmentTranscript marks highlights and keeps every character", () => {
  const text = "Hot gas spins the turbine, so it makes the thrust";
  const segs = segmentTranscript(text, [
    { text: "spins the turbine", kind: "right" },
    { text: "makes the thrust", kind: "wrong" },
  ]);
  assert.equal(flat(segs), text);
  assert.deepEqual(
    segs.filter((s) => s.kind),
    [
      { text: "spins the turbine", kind: "right" },
      { text: "makes the thrust", kind: "wrong" },
    ],
  );
});

test("segmentTranscript matches case-insensitively and keeps the transcript casing", () => {
  const segs = segmentTranscript("The Compressor squeezes air", [{ text: "the compressor", kind: "right" }]);
  assert.deepEqual(segs[0], { text: "The Compressor", kind: "right" });
});

test("segmentTranscript uses repeated text in order and never overlaps", () => {
  const segs = segmentTranscript("spin and spin", [
    { text: "spin", kind: "right" },
    { text: "spin", kind: "wrong" },
    { text: "spin and", kind: "right" },
  ]);
  assert.equal(flat(segs), "spin and spin");
  assert.deepEqual(segs.filter((s) => s.kind).map((s) => s.kind), ["right", "wrong"]);
});

test("segmentTranscript ignores missing text, bad kinds and special characters", () => {
  const text = "a (b) c";
  assert.deepEqual(segmentTranscript(text, [{ text: "zzz", kind: "right" }, { text: "a", kind: "maybe" }]), [{ text, kind: null }]);
  assert.equal(segmentTranscript(text, [{ text: "(b)", kind: "right" }])[1].text, "(b)");
  assert.deepEqual(segmentTranscript("", [{ text: "x", kind: "right" }]), []);
  assert.deepEqual(segmentTranscript("plain", undefined), [{ text: "plain", kind: null }]);
});

test("joinResults combines final and interim speech results", () => {
  const results = [[{ transcript: "hot gas" }], [{ transcript: " spins it" }]];
  assert.equal(joinResults(results), "hot gas spins it");
  assert.equal(joinResults([]), "");
});

test("linksToCredit keeps links from the question only when the follow-up names them too", () => {
  const question = "How does the fan connect to the compressor?";
  const args = { verdict: "understood", question };
  assert.deepEqual(linksToCredit({ ...args, followUp: "" }), linksToCredit({ ...args }));
  assert.equal(linksToCredit({ ...args, followUp: "" }).length, 1);
  assert.equal(linksToCredit({ ...args, followUp: "Why does the fan push air into the compressor?" }).length, 1);
  assert.deepEqual(linksToCredit({ ...args, followUp: "What happens to the pressure?" }), []);
  assert.deepEqual(linksToCredit({ verdict: "partly", question, followUp: "" }), []);
});

test("linksToCredit leaves the clicked-link case alone", () => {
  const link = linksToCredit({ verdict: "understood", question: "x", followUp: "unrelated", link: "fan|compressor" });
  assert.deepEqual(link, ["fan|compressor"]);
});
