import { createSession, addPieces, toJSON, fromJSON } from "../lib/session.js";
import { post } from "../lib/api.js";
import { createMap } from "../lib/map3d.js";

const screens = {
  start: document.getElementById("screen-start"),
  map: document.getElementById("screen-map"),
};
const questionInput = document.getElementById("question");
const startBtn = document.getElementById("start");
const titleEl = document.getElementById("question-title");
const termsEl = document.getElementById("terms");
const traceEl = document.getElementById("trace");
const retryBtn = document.getElementById("retry");
const canvas = document.getElementById("map");
const termsCard = document.getElementById("terms-card");

const TRACE_STEP_MS = 350;
const FAIL_TEXT = "Couldn't reach Unfog. Try again.";

let session = null;
let map = null;

function show(name) {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
}

function save() {
  return chrome.storage.local.set({ session: toJSON(session) });
}

function ensureMap() {
  if (map || canvas.hidden) return;
  try {
    map = createMap(canvas, { compact: true });
    termsCard.hidden = true;
  } catch {
    canvas.hidden = true;
    termsCard.hidden = false;
  }
}

function renderTerms() {
  map?.update(session);
  termsEl.replaceChildren(
    ...session.terms.map((record) => {
      const li = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = record.term;
      li.append(name);
      for (const piece of session.pieces.filter((p) => p.termId === record.id)) {
        const chip = document.createElement("span");
        chip.className = `chip chip-${piece.state}`;
        chip.textContent = piece.label;
        li.append(chip);
      }
      return li;
    }),
  );
  retryBtn.hidden = !session.terms.some((t) => unsplit(t) && !pending.has(t.id));
}

const pending = new Set();

function unsplit(record) {
  return !session.pieces.some((p) => p.termId === record.id);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function playTrace(lines) {
  for (const line of lines) {
    traceEl.textContent = line;
    await wait(TRACE_STEP_MS);
  }
}

async function splitTerm(record) {
  traceEl.textContent = `Splitting "${record.term}"`;
  let data;
  try {
    data = await post("/split", { term: record.term, context: record.context ?? "", question: session.question });
  } catch {
    traceEl.textContent = FAIL_TEXT;
    return;
  }
  await playTrace(data.trace);
  addPieces(session, record.id, data.pieces);
  await save();
  renderTerms();
}

function openMap() {
  titleEl.textContent = session.question;
  show("map");
  ensureMap();
  renderTerms();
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

let queue = Promise.resolve();

function enqueue(task) {
  queue = queue.then(task, task);
  return queue;
}

async function handleConfused(msg) {
  if (session.terms.some((t) => t.term === msg.term)) return;
  const record = {
    id: `t-${session.terms.length + 1}`,
    term: msg.term,
    url: msg.url,
    context: msg.context ?? "",
  };
  session.terms.push(record);
  await save();
  renderTerms();
  scheduleSplit(record);
}

function scheduleSplit(record) {
  if (pending.has(record.id)) return;
  pending.add(record.id);
  renderTerms();
  return enqueue(async () => {
    try {
      await splitTerm(record);
    } finally {
      pending.delete(record.id);
      renderTerms();
    }
  });
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type !== "CONFUSED" || !session) return;
  handleConfused(msg);
});

retryBtn.addEventListener("click", () => {
  const record = session.terms.find((t) => unsplit(t) && !pending.has(t.id));
  if (record) scheduleSplit(record);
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
