import { test } from "node:test";
import assert from "node:assert/strict";
import { sourceFor, textFragmentUrl } from "../lib/source_link.js";

const session = {
  sources: [
    { id: "s1", text: "Each block stores the hash of the previous block.", url: "https://example.com/a" },
    { id: "s2", text: "Miners compete.", url: "https://docs.test/b" },
  ],
  pieces: [
    { id: "p1", state: "green", evidence: [{ sourceId: "s1", verdict: "understood" }] },
    { id: "p2", state: "yellow", evidence: [{ sourceId: "s1" }, { sourceId: "s2" }] },
    { id: "p3", state: "green", evidence: [{ verdict: "understood" }] },
    { id: "p4", state: "red", evidence: [] },
  ],
};

test("sourceFor returns the source of a green piece", () => {
  assert.deepEqual(sourceFor(session, "p1"), { text: session.sources[0].text, url: "https://example.com/a" });
});

test("sourceFor uses the latest evidence for a yellow piece", () => {
  assert.equal(sourceFor(session, "p2").text, "Miners compete.");
});

test("sourceFor is null without a source or an unknown piece", () => {
  assert.equal(sourceFor(session, "p3"), null);
  assert.equal(sourceFor(session, "p4"), null);
  assert.equal(sourceFor(session, "nope"), null);
});

test("textFragmentUrl highlights the first 8 words", () => {
  assert.equal(
    textFragmentUrl("https://en.wikipedia.org/wiki/Hash#x", "A hash function maps data of arbitrary size to fixed size values here"),
    "https://en.wikipedia.org/wiki/Hash#:~:text=A%20hash%20function%20maps%20data%20of%20arbitrary%20size",
  );
});

test("textFragmentUrl rejects non-http urls", () => {
  assert.equal(textFragmentUrl("javascript:x", "a"), "");
});
