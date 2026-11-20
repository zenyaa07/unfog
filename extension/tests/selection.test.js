import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanSelection, contextAround } from "../lib/selection.js";

test("selection_rules: empty and whitespace give null", () => {
  assert.equal(cleanSelection("", false), null);
  assert.equal(cleanSelection("   \n ", false), null);
});

test("selection_rules: editable fields give null", () => {
  assert.equal(cleanSelection("eigenvalue", true), null);
});

test("selection_rules: 500 chars trims to 300 or fewer on a whole word", () => {
  const long = Array.from({ length: 100 }, (_, i) => `word${i}`).join(" ");
  const out = cleanSelection(long, false);
  assert.ok(out.length <= 300);
  assert.ok(long.startsWith(out));
  assert.ok(long[out.length] === " ");
});

test("selection_rules: short text is trimmed of outer whitespace only", () => {
  assert.equal(cleanSelection("  gradient descent \n", false), "gradient descent");
});

test("contextAround returns up to 2 sentences each side", () => {
  const page = "One is first. Two is next. Three has the term here. Four follows. Five ends. Six is far.";
  const out = contextAround("the term", page);
  assert.equal(out, "One is first. Two is next. Three has the term here. Four follows. Five ends.");
});

test("contextAround returns empty string when the term is absent", () => {
  assert.equal(contextAround("missing", "Some page text."), "");
});

test("contextAround uses the offset to pick the right repeated occurrence", () => {
  const page = "Alpha has foo. Beta is next. Gamma is between. Delta is here. Epsilon has foo. Zeta ends.";
  const second = page.lastIndexOf("foo");
  const out = contextAround("foo", page, second);
  assert.ok(out.startsWith("Gamma"));
  assert.ok(!out.includes("Alpha"));
});
