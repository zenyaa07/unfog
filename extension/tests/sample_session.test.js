import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSampleBundle, loadSampleBundle } from "../../web/sample_session.js";
import { greenAudioKeys, buildSampleBundle } from "../lib/sample_export.js";

const base = {
  question: "How does a blockchain work?",
  pieces: [{ id: "p1" }],
  sources: [],
  events: [
    { t: 0, type: "state_changed", payload: { pieceId: "p1", to: "yellow", evidence: {} } },
    { t: 5, type: "state_changed", payload: { pieceId: "p1", to: "green", evidence: { audioKey: "a1" } } },
    { t: 9, type: "state_changed", payload: { pieceId: "p2", to: "green", evidence: { audioKey: "a1" } } },
  ],
};

test("parseSampleBundle splits audio from the session and keeps data urls only", () => {
  const out = parseSampleBundle({ ...base, audio: { a1: "data:audio/webm;codecs=opus;base64,AAAA", bad: "https://evil.test/x.mp3", worse: 5 } });
  assert.deepEqual(Object.keys(out.audio), ["a1"]);
  assert.equal(out.session.audio, undefined);
  assert.equal(out.session.question, base.question);
});

test("parseSampleBundle works without audio", () => {
  assert.deepEqual(parseSampleBundle(base).audio, {});
});

test("parseSampleBundle rejects malformed input with a readable error", () => {
  for (const raw of [null, [], "x", { ...base, question: " " }, { ...base, pieces: undefined }, { ...base, events: [] }]) {
    assert.equal(typeof parseSampleBundle(raw).error, "string");
  }
});

test("loadSampleBundle reports a missing file calmly", async () => {
  assert.deepEqual(await loadSampleBundle(async () => ({ ok: false }), "x"), { missing: true });
  assert.deepEqual(await loadSampleBundle(async () => { throw new Error("offline"); }, "x"), { missing: true });
  const bad = await loadSampleBundle(async () => ({ ok: true, json: async () => { throw new Error("bad json"); } }), "x");
  assert.equal(typeof bad.error, "string");
});

test("greenAudioKeys lists each green audio key once", () => {
  assert.deepEqual(greenAudioKeys(base), ["a1"]);
});

test("buildSampleBundle embeds stored audio as data urls and skips missing clips", async () => {
  const session = { ...base, events: [...base.events, { t: 12, type: "state_changed", payload: { pieceId: "p3", to: "green", evidence: { audioKey: "gone" } } }] };
  const store = { a1: new Blob(["xyz"], { type: "audio/webm" }) };
  const out = await buildSampleBundle(session, async (k) => store[k], async () => "QUJD");
  assert.deepEqual(out.audio, { a1: "data:audio/webm;base64,QUJD" });
  assert.equal(out.question, base.question);
});

const card = { lines: [{ text: "A line", sourceId: "s1" }], stillRed: ["Forks"], provider: "gemini" };

test("buildSampleBundle includes the saved card only for the same session", async () => {
  const s = { ...base, id: "x1" };
  const get = async () => null;
  const b64 = async () => "";
  assert.deepEqual((await buildSampleBundle(s, get, b64, { sessionId: "x1", card })).til, card);
  assert.equal((await buildSampleBundle(s, get, b64, { sessionId: "other", card })).til, undefined);
  assert.equal((await buildSampleBundle(s, get, b64)).til, undefined);
});

test("parseSampleBundle keeps a valid til and returns null otherwise", () => {
  assert.deepEqual(parseSampleBundle({ ...base, til: card }).til, card);
  assert.equal(parseSampleBundle(base).til, null);
  assert.equal(parseSampleBundle({ ...base, til: { lines: [{ text: 1 }], stillRed: [] } }).til, null);
  assert.equal(parseSampleBundle({ ...base, til: "x" }).til, null);
});

test("buildSampleBundle embeds yellow screenshots as data urls", async () => {
  const s = { ...base, events: [{ t: 1, type: "state_changed", payload: { pieceId: "p1", to: "yellow", evidence: { sourceId: "s1", shotKey: "shot-s1" } } }] };
  const store = { "shot-s1": new Blob(["img"], { type: "image/jpeg" }) };
  const out = await buildSampleBundle(s, async (k) => store[k], async () => "QUJD");
  assert.ok(out.shots["shot-s1"].startsWith("data:image/jpeg;base64,"));
});

test("parseSampleBundle keeps image shots only and defaults to none", () => {
  const out = parseSampleBundle({ ...base, shots: { a: "data:text/html;base64,x", b: "data:image/png;base64,x", c: 5 } });
  assert.deepEqual(out.shots, { b: "data:image/png;base64,x" });
  assert.equal(out.session.shots, undefined);
  assert.deepEqual(parseSampleBundle(base).shots, {});
});
