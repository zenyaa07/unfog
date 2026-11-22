import { test } from "node:test";
import assert from "node:assert/strict";
import { createDwell } from "../lib/dwell.js";

test("fires once after holdMs on the same id", () => {
  const d = createDwell({ holdMs: 1000 });
  assert.equal(d.update("a", 0), null);
  assert.equal(d.update("a", 500), null);
  assert.equal(d.update("a", 999), null);
  assert.equal(d.update("a", 1000), "a");
  assert.equal(d.update("a", 1500), null);
});

test("id switch restarts the clock", () => {
  const d = createDwell({ holdMs: 1000 });
  d.update("a", 0);
  assert.equal(d.update("b", 600), null);
  assert.equal(d.update("b", 1500), null);
  assert.equal(d.update("b", 1600), "b");
});

test("null resets", () => {
  const d = createDwell({ holdMs: 1000 });
  d.update("a", 0);
  assert.equal(d.update(null, 500), null);
  assert.equal(d.update("a", 600), null);
  assert.equal(d.update("a", 1000), null);
  assert.equal(d.update("a", 1600), "a");
});
