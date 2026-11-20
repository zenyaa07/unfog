const MIN_WORDS = 8;
const MAX_WORDS = 60;
const MAX_SENTENCES = 400;
const MAX_CHARS = 600;
const HIGHLIGHT_MS = 4000;
const BLOCKS = "p,div,li,h1,h2,h3,h4,h5,h6,td,th,tr,br,section,article,blockquote,pre,ul,ol,header,footer,aside,figcaption,dd,dt";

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
    if (n < MIN_WORDS || n > MAX_WORDS || sentence.length > MAX_CHARS || seen.has(sentence)) continue;
    seen.add(sentence);
    out.push({ id: sentenceId(url, sentence), text: sentence });
    if (out.length === MAX_SENTENCES) break;
  }
  return out;
}

// Single source of truth for page text: sentence ids and highlighting both read this flat string.
export function flatten(pieces) {
  let flat = "";
  const map = [];
  let prevBlock;
  for (const { text, block, ref } of pieces) {
    if (flat !== "" && block !== prevBlock && !flat.endsWith(" ")) {
      flat += " ";
      map.push(null);
    }
    prevBlock = block;
    for (let i = 0; i < text.length; i++) {
      if (/\s/.test(text[i])) {
        if (flat === "" || flat.endsWith(" ")) continue;
        flat += " ";
      } else {
        flat += text[i];
      }
      map.push([ref, i]);
    }
  }
  return { flat, map };
}

function root(doc) {
  return doc.querySelector("article, main") ?? doc.body;
}

function domPieces(doc) {
  const walker = doc.createTreeWalker(root(doc), NodeFilter.SHOW_TEXT);
  const pieces = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest("script, style, noscript")) continue;
    if (el.checkVisibility && !el.checkVisibility()) continue;
    pieces.push({ text: n.nodeValue, block: el.closest(BLOCKS), ref: n });
  }
  return pieces;
}

export function pageSentences(doc) {
  return buildSentences(flatten(domPieces(doc)).flat, doc.location.href);
}

function clearHighlights(doc) {
  for (const mark of doc.querySelectorAll("mark[data-unfog]")) {
    const parent = mark.parentNode;
    mark.replaceWith(...mark.childNodes);
    parent.normalize();
  }
}

function injectStyle(doc) {
  if (doc.getElementById("unfog-highlight")) return;
  const style = doc.createElement("style");
  style.id = "unfog-highlight";
  style.textContent = `mark[data-unfog] {
    --unfog-mark-bg: rgba(255, 181, 71, 0.45);
    --unfog-mark-ring: #3B2A00;
    --unfog-mark-radius: 4px;
    background: var(--unfog-mark-bg); color: inherit;
    outline: 2px solid var(--unfog-mark-ring); outline-offset: 1px; border-radius: var(--unfog-mark-radius);
  }`;
  doc.head.appendChild(style);
}

export function highlightSentence(doc, text) {
  clearHighlights(doc);
  const { flat, map } = flatten(domPieces(doc));
  const at = flat.indexOf(text);
  if (at < 0) return false;
  injectStyle(doc);
  const parts = new Map();
  for (let k = at; k < at + text.length; k++) {
    if (!map[k]) continue;
    const [node, i] = map[k];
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
