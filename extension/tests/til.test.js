import { test } from "node:test";
import assert from "node:assert/strict";
import { isHttpUrl, tilRequest, rulesCard, tracedLines, stillBuilding, toMarkdown, hostname } from "../lib/til.js";

const session = {
  question: "How does a blockchain work?",
  sources: [
    { id: "s1", text: "Each block stores the hash of the previous block.", url: "https://example.com/a" },
    { id: "s2", text: "Miners compete to add the next block.", url: "https://docs.test/b" },
  ],
  pieces: [
    { id: "p1", label: "Hash chaining", state: "green", evidence: [{ sourceId: "s1", verdict: "partly" }, { sourceId: "s1", verdict: "understood", transcript: "each block holds the last hash" }] },
    { id: "p2", label: "Mining", state: "green", evidence: [{ sourceId: "s2", verdict: "understood", transcript: "miners race" }] },
    { id: "p3", label: "Ghost", state: "green", evidence: [{ sourceId: "gone", verdict: "understood" }] },
    { id: "p4", label: "Consensus", state: "yellow", evidence: [{ sourceId: "s2" }] },
    { id: "p5", label: "Forks", state: "red", evidence: [] },
  ],
};

test("tilRequest keeps green pieces with a real source only", () => {
  assert.deepEqual(tilRequest(session), {
    question: "How does a blockchain work?",
    greenPieces: [
      { label: "Hash chaining", sourceId: "s1", sourceText: session.sources[0].text, url: "https://example.com/a", transcript: "each block holds the last hash" },
      { label: "Mining", sourceId: "s2", sourceText: session.sources[1].text, url: "https://docs.test/b", transcript: "miners race" },
    ],
    redPieces: ["Forks"],
  });
});

test("yellow pieces are not red and show as still building", () => {
  assert.equal(tilRequest(session).redPieces.includes("Consensus"), false);
  assert.deepEqual(stillBuilding(session), ["Consensus"]);
});

test("rulesCard is one traced line per green piece, labelled rules", () => {
  const card = rulesCard(session);
  assert.equal(card.provider, "rules");
  assert.deepEqual(card.lines.map((l) => l.sourceId), ["s1", "s2"]);
  assert.match(card.lines[0].text, /^Hash chaining: Each block stores/);
  assert.deepEqual(card.stillRed, ["Forks"]);
});

test("rulesCard keeps at most five lines and trims to 120", () => {
  const many = {
    ...session,
    sources: [{ id: "s1", text: "x".repeat(400), url: "https://u.test" }],
    pieces: Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, label: `L${i}`, state: "green", evidence: [{ sourceId: "s1" }] })),
  };
  const card = rulesCard(many);
  assert.equal(card.lines.length, 5);
  assert.ok(card.lines.every((l) => l.text.length <= 120));
});

test("tracedLines drops lines whose source is not in the session", () => {
  const card = { lines: [{ text: "a", sourceId: "s1" }, { text: "b", sourceId: "zzz" }], stillRed: [] };
  assert.deepEqual(tracedLines(card, session).map((l) => l.sourceId), ["s1"]);
});

test("hostname strips www and survives bad urls", () => {
  assert.equal(hostname("https://www.example.com/x"), "example.com");
  assert.equal(hostname("not a url"), "not a url");
});

test("markdown_has_every_source", () => {
  const card = {
    lines: [
      { text: "I learnt blocks store the previous hash", sourceId: "s1" },
      { text: "I learnt miners compete", sourceId: "s2" },
    ],
    stillRed: ["Forks"],
  };
  const md = toMarkdown(card, session);
  assert.ok(md.startsWith("# Today I Learnt: How does a blockchain work?"));
  assert.match(md, /1\. I learnt blocks store the previous hash \[\^1\]/);
  assert.match(md, /2\. I learnt miners compete \[\^2\]/);
  for (const s of session.sources) {
    assert.ok(md.includes(s.text));
    assert.ok(md.includes(s.url));
  }
  assert.match(md, /\[\^1\]: "Each block stores the hash of the previous block\." https:\/\/example\.com\/a/);
  assert.match(md, /Still unclear\n- Forks/);
  assert.match(md, /Still building\n- Consensus/);
});

test("markdown omits empty still sections and untraced lines", () => {
  const md = toMarkdown({ lines: [{ text: "x", sourceId: "nope" }, { text: "y", sourceId: "s1" }], stillRed: [] }, { ...session, pieces: session.pieces.slice(0, 2) });
  assert.ok(!md.includes("Still unclear"));
  assert.ok(!md.includes("Still building"));
  assert.ok(!md.includes("x [^"));
  assert.match(md, /1\. y \[\^1\]/);
});

test("tilRequest skips pieces whose source url is not http(s)", () => {
  const bad = { ...session, sources: [{ id: "s1", text: "t", url: "javascript:alert(1)" }, session.sources[1]] };
  assert.deepEqual(tilRequest(bad).greenPieces.map((p) => p.sourceId), ["s2"]);
  assert.equal(isHttpUrl("https://a.com"), true);
  assert.equal(isHttpUrl("javascript:alert(1)"), false);
  assert.equal(isHttpUrl("nope"), false);
});

test("an over-long session still builds a request within server limits", () => {
  const big = {
    question: "q".repeat(500),
    sources: [{ id: "s", text: "t".repeat(900), url: "https://a.com" }],
    pieces: [
      ...Array.from({ length: 30 }, (_, i) => ({ id: `g${i}`, label: "l".repeat(100), state: "green", evidence: [{ sourceId: "s", transcript: "x".repeat(3000) }] })),
      ...Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, label: "r".repeat(100), state: "red", evidence: [] })),
    ],
  };
  const r = tilRequest(big);
  assert.equal(r.question.length, 300);
  assert.equal(r.greenPieces.length, 20);
  assert.equal(r.redPieces.length, 20);
  assert.ok(r.redPieces.every((l) => l.length <= 60));
  assert.ok(r.greenPieces.every((p) => p.label.length <= 60 && p.sourceText.length <= 600 && p.transcript.length <= 2000));
});

test("tracedLines accepts only sources of green pieces", () => {
  const card = { lines: [{ text: "a", sourceId: "s1" }, { text: "b", sourceId: "s3" }], stillRed: [] };
  const s = { ...session, sources: [...session.sources, { id: "s3", text: "yellow only", url: "https://c.test" }], pieces: [...session.pieces, { id: "p9", label: "Y", state: "yellow", evidence: [{ sourceId: "s3" }] }] };
  assert.deepEqual(tracedLines(card, s).map((l) => l.sourceId), ["s1"]);
});

test("markdown collapses whitespace and neutralises quotes in footnotes", () => {
  const s = { ...session, sources: [{ id: "s1", text: 'He said "hi"\n  there', url: "https://example.com/a" }, session.sources[1]] };
  const md = toMarkdown({ lines: [{ text: "x", sourceId: "s1" }], stillRed: [] }, s);
  assert.match(md, /\[\^1\]: "He said 'hi' there" https:\/\/example\.com\/a/);
});
