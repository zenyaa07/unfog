let recording = false;
let selection = null;
let host = null;

function inEditable() {
  const el = document.activeElement;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

function hideButton() {
  host?.remove();
  host = null;
}

function showButton(rect) {
  hideButton();
  host = document.createElement("div");
  host.style.cssText = "all:initial;position:absolute;z-index:2147483647;";
  host.style.top = `${window.scrollY + rect.bottom + 8}px`;
  host.style.left = `${window.scrollX + rect.left}px`;
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      button {
        font: 500 13px/1 system-ui, sans-serif; color: #F3ECE3; cursor: pointer;
        padding: 9px 14px; border-radius: 12px;
        border: 1px solid rgba(255,255,255,0.85); background: rgba(27,35,64,0.82);
        backdrop-filter: blur(16px) saturate(140%);
      }
      button:hover { background: rgba(27,35,64,0.95); }
    </style>
    <button type="button">I don't get this</button>`;
  const btn = root.querySelector("button");
  btn.addEventListener("mousedown", (e) => e.preventDefault());
  btn.addEventListener("click", () => {
    const { term, contextAround } = selection;
    chrome.runtime.sendMessage({
      type: "CONFUSED",
      term,
      context: contextAround(term, document.body.innerText),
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
  selection = { term, contextAround };
  showButton(sel.getRangeAt(0).getBoundingClientRect());
}

document.addEventListener("mouseup", () => setTimeout(onSelect, 0));
document.addEventListener("keyup", (e) => {
  if (e.shiftKey || e.key.startsWith("Arrow")) onSelect();
});
document.addEventListener("mousedown", (e) => {
  if (host && e.target !== host) hideButton();
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "START") recording = true;
});

chrome.storage.session.get("recording").then((v) => {
  recording = Boolean(v.recording);
});
