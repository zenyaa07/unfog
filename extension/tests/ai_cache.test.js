import { test } from "node:test";
import assert from "node:assert/strict";
import { cacheKey, createCache } from "../lib/ai_cache.js";

function memStore(initial = {}) {
  const data = { ...initial };
  return { get: async (k) => data[k], set: async (k, v) => { data[k] = v; } };
}

test("cacheKey ignores audio and transcript fields", () => {
  assert.equal(
    cacheKey("/tutor", { pieceLabel: "hash", audioB64: "AAA", audioMime: "audio/webm", transcript: "x" }),
    cacheKey("/tutor", { pieceLabel: "hash", audioB64: "BBB" }),
  );
});

test("cacheKey is key order independent", () => {
  assert.equal(cacheKey("/split", { a: 1, b: 2 }), cacheKey("/split", { b: 2, a: 1 }));
});

test("cacheKey differs by path", () => {
  assert.notEqual(cacheKey("/split", { term: "a" }), cacheKey("/resolve", { term: "a" }));
});

test("record mode saves and looks up a response", async () => {
  const cache = createCache(memStore({ sampleMode: "record" }));
  assert.equal(await cache.mode(), "record");
  const k = cacheKey("/split", { term: "a" });
  await cache.save(k, { v: 1 });
  assert.deepEqual(await cache.lookup(k), { v: 1 });
});

test("replay mode with no entry resolves undefined", async () => {
  const cache = createCache(memStore({ sampleMode: "replay" }));
  assert.equal(await cache.mode(), "replay");
  assert.equal(await cache.lookup("missing"), undefined);
});

test("mode defaults to off", async () => {
  assert.equal(await createCache(memStore()).mode(), "off");
});
