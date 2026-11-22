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

import { markSentences, clearMarkers } from "../lib/sentences.js";

globalThis.NodeFilter = { SHOW_TEXT: 4 };

const BLOCK_TAGS = new Set("p,div,li,body,h1,h2".split(","));
function matches(node, sel) {
  return sel.split(",").some((part) => {
    const m = part.trim().match(/^([a-z0-9]*)(?:\[([a-z-]+)\])?$/);
    if (!m || node.nodeType !== 1) return false;
    return (!m[1] || node.tagName === m[1]) && (!m[2] || m[2] in node.attrs);
  });
}
function fakeEl(tagName, children = []) {
  const el = {
    nodeType: 1, tagName, attrs: {}, children: [], parentNode: null,
    get parentElement() { return this.parentNode; },
    get childNodes() { return this.children; },
    get firstChild() { return this.children[0] ?? null; },
    dataset: new Proxy({}, { set: (_, k, v) => { el.attrs[`data-${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}`] = v; return true; } }),
    setAttribute(k, v) { this.attrs[k] = v; },
    appendChild(c) { return this.insertBefore(c, null); },
    insertBefore(c, ref) {
      c.parentNode?.children.splice(c.parentNode.children.indexOf(c), 1);
      c.parentNode = this;
      const i = ref ? this.children.indexOf(ref) : this.children.length;
      this.children.splice(i, 0, c);
      return c;
    },
    closest(sel) {
      for (let n = this; n; n = n.parentNode) if (matches(n, sel) || (sel.includes("p,div") && BLOCK_TAGS.has(n.tagName))) return n;
      return null;
    },
    checkVisibility: () => true,
    replaceWith(...nodes) {
      const p = this.parentNode;
      const i = p.children.indexOf(this);
      p.children.splice(i, 1, ...nodes);
      nodes.forEach((n) => (n.parentNode = p));
    },
    remove() { this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1); },
    normalize() {
      const out = [];
      for (const c of this.children) {
        const last = out.at(-1);
        if (c.nodeType === 3 && last?.nodeType === 3) last.nodeValue += c.nodeValue;
        else out.push(c);
      }
      this.children = out;
    },
    get textContent() { return this.children.map((c) => c.nodeValue ?? c.textContent).join(""); },
    set textContent(v) { this.children = [fakeText(v, this)]; },
  };
  children.forEach((c) => el.appendChild(typeof c === "string" ? fakeText(c) : c));
  return el;
}
function fakeText(value, parent = null) {
  return { nodeType: 3, nodeValue: value, parentNode: parent, get parentElement() { return this.parentNode; } };
}
function walk(node, fn) {
  fn(node);
  [...(node.children ?? [])].forEach((c) => walk(c, fn));
}
function fakeDoc(paragraphs) {
  const body = fakeEl("body", paragraphs.map((t) => fakeEl("p", [t])));
  const head = fakeEl("head");
  const doc = {
    body, head, location: { href: "https://x.test/a" },
    querySelector: () => null,
    querySelectorAll(sel) { const out = []; walk(body, (n) => matches(n, sel) && out.push(n)); return out; },
    getElementById(id) { let f = null; walk(head, (n) => n.attrs?.id === id && (f = n)); return f; },
    createElement: (t) => fakeEl(t),
    createTreeWalker(rootNode) {
      const texts = [];
      walk(rootNode, (n) => n.nodeType === 3 && texts.push(n));
      let i = 0;
      return { nextNode: () => texts[i++] ?? null };
    },
    createRange() {
      const r = {
        setStart(n, o) { r.node = n; r.start = o; },
        setEnd(n, o) { r.end = o; },
        surroundContents(el) {
          const n = r.node, p = n.parentNode, v = n.nodeValue;
          el.appendChild(fakeText(v.slice(r.start, r.end)));
          const parts = [fakeText(v.slice(0, r.start)), el, fakeText(v.slice(r.end))].filter((x) => x.nodeType === 1 || x.nodeValue);
          p.children.splice(p.children.indexOf(n), 1, ...parts);
          parts.forEach((x) => (x.parentNode = p));
        },
      };
      return r;
    },
  };
  return doc;
}

const S1 = "The cache stores the last result so later calls skip the work.";
const S2 = "A queue lets producers and consumers run at different speeds safely.";

test("markSentences wraps each match in a marker with a numbered badge", () => {
  const doc = fakeDoc([`Intro text. ${S1}`, S2]);
  const placed = markSentences(doc, [{ n: 1, text: S1 }, { n: 2, text: S2 }]);
  assert.equal(placed, 2);
  const marks = doc.querySelectorAll("mark[data-unfog-marker]");
  assert.equal(marks.length, 2);
  const badges = doc.querySelectorAll("span[data-unfog-badge]");
  assert.deepEqual(badges.map((b) => b.textContent), ["1", "2"]);
  assert.ok(marks[0].textContent.includes(S1));
});

test("markSentences skips text it cannot find", () => {
  const doc = fakeDoc([S1]);
  assert.equal(markSentences(doc, [{ n: 1, text: S1 }, { n: 2, text: S2 }]), 1);
});

test("markSentences replaces old markers instead of duplicating", () => {
  const doc = fakeDoc([S1, S2]);
  markSentences(doc, [{ n: 1, text: S1 }, { n: 2, text: S2 }]);
  markSentences(doc, [{ n: 1, text: S1 }, { n: 2, text: S2 }]);
  assert.equal(doc.querySelectorAll("mark[data-unfog-marker]").length, 2);
  assert.equal(doc.querySelectorAll("span[data-unfog-badge]").length, 2);
  clearMarkers(doc);
  assert.equal(doc.querySelectorAll("mark[data-unfog-marker]").length, 0);
  assert.equal(doc.body.children[0].textContent, S1);
});
