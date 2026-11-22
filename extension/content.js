(() => {
if (window.__unfogLoaded) return;
window.__unfogLoaded = true;

let recording = false;
let selection = null;
let host = null;

function inEditable() {
  const el = document.activeElement;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

function loadFont() {
  if (document.getElementById("unfog-font")) return;
  const style = document.createElement("style");
  style.id = "unfog-font";
  style.textContent = `@font-face { font-family: "UnfogInter"; font-weight: 300 600; src: url("${chrome.runtime.getURL("fonts/Inter.woff2")}") format("woff2"); }`;
  document.head.appendChild(style);
}

function hideButton() {
  host?.remove();
  host = null;
}

function showButton(rect) {
  hideButton();
  loadFont();
  host = document.createElement("div");
  host.style.cssText = "all:initial;position:absolute;z-index:2147483647;";
  host.style.top = `${window.scrollY + rect.bottom + 8}px`;
  host.style.left = `${window.scrollX + rect.left}px`;
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      :host {
        --font: "UnfogInter", system-ui, sans-serif;
        --text: #F3ECE3;
        --edge: rgba(255, 255, 255, 0.85);
        --bg: rgba(27, 35, 64, 0.82);
        --bg-hover: rgba(27, 35, 64, 0.95);
        --radius: 12px;
        --pad-y: 9px;
        --pad-x: 14px;
      }
      button {
        font: 500 13px/1 var(--font); color: var(--text); cursor: pointer;
        padding: var(--pad-y) var(--pad-x); border-radius: var(--radius);
        border: 1px solid var(--edge); background: var(--bg);
        backdrop-filter: blur(16px) saturate(140%);
      }
      button:hover { background: var(--bg-hover); }
    </style>
    <button type="button">I don't get this</button>`;
  const btn = root.querySelector("button");
  btn.addEventListener("mousedown", (e) => e.preventDefault());
  btn.addEventListener("click", () => {
    const { term, contextAround, pageText, offset } = selection;
    chrome.runtime.sendMessage({
      type: "CONFUSED",
      term,
      context: contextAround(term, pageText, offset),
      url: location.href,
    });
    hideButton();
  });
  document.documentElement.appendChild(host);
}

async function onSelect() {
  if (!recording) return;
  const { cleanSelection, contextAround } = await import(chrome.runtime.getURL("lib/selection.js"));
  const sel = window.getSelection();
  const term = sel.rangeCount ? cleanSelection(sel.toString(), inEditable()) : null;
  if (!term) {
    hideButton();
    return;
  }
  const range = sel.getRangeAt(0);
  const body = document.createRange();
  body.selectNodeContents(document.body);
  const pageText = body.toString();
  body.setEnd(range.startContainer, range.startOffset);
  selection = { term, contextAround, pageText, offset: body.toString().length };
  showButton(range.getBoundingClientRect());
}

document.addEventListener("mouseup", () => setTimeout(onSelect, 0));
document.addEventListener("keyup", (e) => {
  if (e.shiftKey || e.key.startsWith("Arrow")) onSelect();
});
document.addEventListener("mousedown", (e) => {
  if (host && e.target !== host) hideButton();
});

let idleTimer = null;

async function sendSentences() {
  if (!recording) return;
  const { pageSentences } = await import(chrome.runtime.getURL("lib/sentences.js"));
  const sentences = pageSentences(document);
  if (!sentences.length) return;
  chrome.runtime.sendMessage({ type: "PAGE_SENTENCES", url: location.href, sentences });
}

window.addEventListener(
  "scroll",
  () => {
    if (!recording) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(sendSentences, 2000);
  },
  { passive: true },
);

chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
  if (msg.type === "START") {
    recording = true;
    sendSentences();
  }
  if (msg.type === "STOP") recording = false;
  if (msg.type === "RESEND_SENTENCES") sendSentences();
  if (msg.type === "SHOW_SENTENCE") {
    import(chrome.runtime.getURL("lib/sentences.js"))
      .then((m) => respond(m.highlightSentence(document, msg.text)))
      .catch(() => respond(false));
    return true;
  }
  if (msg.type === "SHOW_MARKERS") {
    import(chrome.runtime.getURL("lib/sentences.js"))
      .then((m) => respond(m.markSentences(document, msg.markers)))
      .catch(() => respond(0));
    return true;
  }
});

chrome.storage.session.get("recording").then((v) => {
  recording = Boolean(v.recording);
  sendSentences();
});
})();
