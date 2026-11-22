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

function wrapText(doc, text, makeEl) {
  const { flat, map } = flatten(domPieces(doc));
  const at = flat.indexOf(text);
  if (at < 0) return null;
  const parts = new Map();
  for (let k = at; k < at + text.length; k++) {
    if (!map[k]) continue;
    const [node, i] = map[k];
    const range = parts.get(node);
    if (range) range[1] = i + 1;
    else parts.set(node, [i, i + 1]);
  }
  const els = [];
  for (const [node, [start, end]] of [...parts].reverse()) {
    const r = doc.createRange();
    r.setStart(node, start);
    r.setEnd(node, end);
    const el = makeEl();
    r.surroundContents(el);
    els.unshift(el);
  }
  return els;
}

export function highlightSentence(doc, text) {
  clearHighlights(doc);
  injectStyle(doc);
  const marks = wrapText(doc, text, () => {
    const mark = doc.createElement("mark");
    mark.dataset.unfog = "1";
    return mark;
  });
  if (!marks) return false;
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

export function clearMarkers(doc) {
  for (const badge of doc.querySelectorAll("span[data-unfog-badge]")) badge.remove();
  for (const mark of doc.querySelectorAll("mark[data-unfog-marker]")) {
    const parent = mark.parentNode;
    mark.replaceWith(...mark.childNodes);
    parent.normalize();
  }
}

function injectMarkerStyle(doc) {
  if (doc.getElementById("unfog-markers")) return;
  const style = doc.createElement("style");
  style.id = "unfog-markers";
  style.textContent = `mark[data-unfog-marker] {
    --unfog-marker-bg: rgba(255, 181, 71, 0.3);
    --unfog-badge-bg: #3B2A00;
    --unfog-badge-fg: #FFFFFF;
    --unfog-badge-size: 20px;
    --unfog-badge-gap: 6px;
    --unfog-mark-radius: 4px;
    background: var(--unfog-marker-bg); color: inherit; border-radius: var(--unfog-mark-radius);
  }
  mark[data-unfog-marker] span[data-unfog-badge] {
    display: inline-flex; align-items: center; justify-content: center; vertical-align: middle;
    width: var(--unfog-badge-size); height: var(--unfog-badge-size); margin-right: var(--unfog-badge-gap);
    border-radius: 50%; background: var(--unfog-badge-bg); color: var(--unfog-badge-fg);
    font: 600 12px/1 system-ui, sans-serif; animation: unfog-pulse 1.6s ease-in-out infinite;
  }
  @keyframes unfog-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.15); } }
  @media (prefers-reduced-motion: reduce) {
    mark[data-unfog-marker] span[data-unfog-badge] { animation: none; }
  }`;
  doc.head.appendChild(style);
}

export function markSentences(doc, markers) {
  clearMarkers(doc);
  injectMarkerStyle(doc);
  let placed = 0;
  for (const { n, text } of markers) {
    const marks = wrapText(doc, text, () => {
      const mark = doc.createElement("mark");
      mark.dataset.unfogMarker = "1";
      return mark;
    });
    if (!marks) continue;
    const badge = doc.createElement("span");
    badge.dataset.unfogBadge = "1";
    badge.textContent = String(n);
    marks[0].insertBefore(badge, marks[0].firstChild);
    placed += 1;
  }
  return placed;
}
