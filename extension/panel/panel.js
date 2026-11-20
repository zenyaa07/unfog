import { createSession, toJSON, fromJSON } from "../lib/session.js";

const screens = {
  start: document.getElementById("screen-start"),
  map: document.getElementById("screen-map"),
};
const questionInput = document.getElementById("question");
const startBtn = document.getElementById("start");
const titleEl = document.getElementById("question-title");
const termsEl = document.getElementById("terms");
const traceEl = document.getElementById("trace");

let session = null;

function show(name) {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
}

function save() {
  return chrome.storage.local.set({ session: toJSON(session) });
}

function renderTerms() {
  termsEl.replaceChildren(
    ...session.terms.map((term) => {
      const li = document.createElement("li");
      li.textContent = term;
      return li;
    }),
  );
}

function openMap() {
  titleEl.textContent = session.question;
  renderTerms();
  show("map");
}

startBtn.disabled = true;
questionInput.addEventListener("input", () => {
  startBtn.disabled = !questionInput.value.trim();
});
questionInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !startBtn.disabled) startBtn.click();
});

startBtn.addEventListener("click", async () => {
  session = createSession(questionInput.value.trim());
  session.terms = [];
  await save();
  await chrome.runtime.sendMessage({ type: "START" });
  openMap();
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type !== "CONFUSED" || !session) return;
  session.terms.push(msg.term);
  renderTerms();
  traceEl.textContent = `Captured: ${msg.term}`;
  save();
});

const stored = await chrome.storage.local.get("session");
if (stored.session) {
  session = fromJSON(stored.session);
  session.terms ??= [];
  chrome.runtime.sendMessage({ type: "START" });
  openMap();
} else {
  show("start");
}
