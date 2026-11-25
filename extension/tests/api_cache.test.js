import { test } from "node:test";
import assert from "node:assert/strict";

function setup(mode, cache = {}) {
  const data = { sampleMode: mode, aiCache: cache };
  globalThis.chrome = { storage: { local: {
    get: async (k) => ({ [k]: data[k] }),
    set: async (o) => Object.assign(data, o),
  } } };
  const calls = [];
  let reply = { provider: "llm", v: 1 };
  globalThis.fetch = async (url) => { calls.push(url); return { ok: true, json: async () => reply }; };
  return { data, calls, setReply: (r) => { reply = r; } };
}

test("replay miss calls live, record saves, record skips rules", async () => {
  const { post } = await import("../lib/api.js");
  const { cacheKey } = await import("../lib/ai_cache.js");
  const key = cacheKey("/split", { term: "a" });

  let s = setup("replay");
  assert.deepEqual(await post("/split", { term: "a" }), { provider: "llm", v: 1 });
  assert.equal(s.calls.length, 1);

  s = setup("replay", { [key]: { cached: true } });
  assert.deepEqual(await post("/split", { term: "a" }), { cached: true });
  assert.equal(s.calls.length, 0);

  s = setup("record");
  await post("/split", { term: "a" });
  assert.deepEqual(s.data.aiCache[key], { provider: "llm", v: 1 });

  s = setup("record");
  s.setReply({ provider: "rules" });
  await post("/split", { term: "a" });
  assert.equal(s.data.aiCache[key], undefined);

  delete globalThis.chrome;
});
