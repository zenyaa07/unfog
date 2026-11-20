import { test } from "node:test";
import assert from "node:assert/strict";
import { splitSentences, sentenceId, buildSentences, flatten } from "../lib/sentences.js";

const long = (n, w = "word") => Array.from({ length: n }, (_, i) => `${w}${i}`).join(" ");

test("splitSentences splits on terminal punctuation", () => {
  const out = splitSentences("First one here. Second one here! Third one here? Last");
  assert.deepEqual(out, ["First one here.", "Second one here!", "Third one here?", "Last"]);
});

test("splitSentences collapses whitespace", () => {
  assert.deepEqual(splitSentences("a   b\n\nc.  d e."), ["a b c.", "d e."]);
});

test("buildSentences keeps 8..60 words only", () => {
  const text = `Too short. ${long(8)}. ${long(61)}. ${long(60)}.`;
  const out = buildSentences(text, "https://x.test");
  assert.equal(out.length, 2);
  assert.equal(out[0].text, `${long(8)}.`);
});

test("buildSentences caps at 400 and dedupes", () => {
  const text = Array.from({ length: 450 }, (_, i) => `${long(9, "w" + i + "x")}.`).join(" ");
  assert.equal(buildSentences(text, "u").length, 400);
  const dup = `${long(9)}. ${long(9)}.`;
  assert.equal(buildSentences(dup, "u").length, 1);
});

test("sentenceId is stable and depends on url and text", () => {
  assert.equal(sentenceId("u", "t"), sentenceId("u", "t"));
  assert.notEqual(sentenceId("u", "t"), sentenceId("u2", "t"));
  assert.match(sentenceId("u", "t"), /^s-[0-9a-f]+$/);
});

test("flatten inserts a space between blocks but not inside one", () => {
  const { flat, map } = flatten([
    { text: "Hello ", block: "a", ref: 1 },
    { text: "world.", block: "a", ref: 2 },
    { text: "Next", block: "b", ref: 3 },
  ]);
  assert.equal(flat, "Hello world. Next");
  assert.equal(map.length, flat.length);
  assert.equal(map[flat.indexOf("N")][0], 3);
  assert.equal(map[flat.indexOf("w")][0], 2);
});

test("flatten collapses whitespace like splitSentences", () => {
  const { flat } = flatten([{ text: "a \n  b", block: "a", ref: 1 }, { text: "  c", block: "a", ref: 2 }]);
  assert.equal(flat, "a b c");
});

test("buildSentences skips sentences over 600 characters", () => {
  const wordy = `${Array.from({ length: 50 }, () => "extraordinarily").join(" ")}.`;
  assert.ok(wordy.length > 600);
  assert.equal(buildSentences(`${wordy} ${long(8)}.`, "u").length, 1);
});
