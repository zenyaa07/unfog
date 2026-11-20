const MIN_WORDS = 8;
const MAX_WORDS = 60;
const MAX_SENTENCES = 400;

export function splitSentences(text) {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter(Boolean);
}

export function sentenceId(url, text) {
  let h = 0x811c9dc5;
  for (const ch of `${url}\n${text}`) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `s-${h.toString(16)}`;
}

export function buildSentences(text, url) {
  const seen = new Set();
  const out = [];
  for (const sentence of splitSentences(text)) {
    const n = sentence.split(" ").length;
    if (n < MIN_WORDS || n > MAX_WORDS || seen.has(sentence)) continue;
    seen.add(sentence);
    out.push({ id: sentenceId(url, sentence), text: sentence });
    if (out.length === MAX_SENTENCES) break;
  }
  return out;
}

export function pageSentences(doc) {
  const root = doc.querySelector("article, main") ?? doc.body;
  return buildSentences(root.innerText ?? "", doc.location.href);
}

const HIGHLIGHT_MS = 4000;

function textNodes(root) {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement?.closest("script, style, noscript")) continue;
    nodes.push(n);
  }
  return nodes;
}

export function highlightSentence(doc, text) {
  const root = doc.querySelector("article, main") ?? doc.body;
  const spans = [];
  let flat = "";
  for (const node of textNodes(root)) {
    const raw = node.nodeValue;
    for (let i = 0; i < raw.length; i++) {
      const isSpace = /\s/.test(raw[i]);
      if (isSpace && (flat.endsWith(" ") || flat === "")) continue;
      flat += isSpace ? " " : raw[i];
      spans.push([node, i]);
    }
  }
  const at = flat.indexOf(text);
  if (at < 0) return false;
  const parts = new Map();
  for (let k = at; k < at + text.length; k++) {
    const [node, i] = spans[k];
    const range = parts.get(node);
    if (range) range[1] = i + 1;
    else parts.set(node, [i, i + 1]);
  }
  const marks = [];
  for (const [node, [start, end]] of [...parts].reverse()) {
    const r = doc.createRange();
    r.setStart(node, start);
    r.setEnd(node, end);
    const mark = doc.createElement("mark");
    mark.dataset.unfog = "1";
    mark.style.cssText =
      "background:rgba(255,255,255,0.42);backdrop-filter:blur(16px) saturate(140%);box-shadow:0 0 0 2px rgba(255,255,255,0.85);border-radius:6px;color:inherit;";
    r.surroundContents(mark);
    marks.unshift(mark);
  }
  marks[0]?.scrollIntoView({ block: "center", behavior: "smooth" });
  setTimeout(() => {
    for (const mark of marks) {
      const parent = mark.parentNode;
      if (!parent) continue;
      mark.replaceWith(...mark.childNodes);
      parent.normalize();
    }
  }, HIGHLIGHT_MS);
  return true;
}
