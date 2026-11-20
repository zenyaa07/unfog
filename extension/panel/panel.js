import { createSession, addPieces, addSource, addBranch, setState, reddest, toJSON, fromJSON } from "../lib/session.js";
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
const directionsEl = document.getElementById("directions");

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
    map = createMap(canvas, { compact: true, onSelect: showSource });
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
        const linked = piece.state === "yellow" && piece.evidence.at(-1)?.sourceId;
        const chip = document.createElement(linked ? "button" : "span");
        chip.className = `chip chip-${piece.state}`;
        chip.textContent = piece.label;
        if (linked) {
          chip.type = "button";
          chip.addEventListener("click", () => showSource(piece.id));
        }
        li.append(chip);
      }
      return li;
    }),
  );
  retryBtn.hidden = !session.terms.some((t) => unsplit(t) && !pending.has(t.id));
  refreshDirections();
}

const pending = new Set();

const KIND_LABELS = { deeper: "Go deeper", connect: "Connect", real_world: "Real world" };
let directions = [];
let directionsKey = "";

function branchId(d) {
  return `b-${d.kind}-${d.targetPieceId}`;
}

function renderDirections() {
  directionsEl.hidden = !directions.length;
  directionsEl.replaceChildren(
    ...directions.map((d) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn";
      btn.textContent = KIND_LABELS[d.kind];
      btn.title = d.title;
      btn.disabled = session.branches.some((b) => b.id === branchId(d));
      btn.addEventListener("click", () => openDirection(d));
      return btn;
    }),
  );
}

async function openDirection(d) {
  if (/^https?:\/\//.test(d.url)) chrome.tabs.create({ url: d.url });
  addBranch(session, {
    id: branchId(d),
    kind: d.kind,
    title: d.title,
    url: d.url,
    targetPieceId: d.targetPieceId,
  });
  await save();
  renderTerms();
  renderDirections();
}

async function refreshDirections() {
  const target = reddest(session);
  if (!target) {
    directions = [];
    directionsKey = "";
    renderDirections();
    return;
  }
  const key = `${target}|${session.pieces.length}`;
  if (key === directionsKey) return;
  directionsKey = key;
  try {
    const data = await post("/directions", {
      question: session.question,
      pieces: session.pieces.map(({ id, label, question }) => ({ id, label, question })),
      reddestPieceId: target,
    });
    directions = data.directions;
  } catch {
    directionsKey = "";
    return;
  }
  renderDirections();
}

async function showSource(pieceId) {
  const piece = session?.pieces.find((p) => p.id === pieceId);
  const sourceId = piece?.state === "yellow" && piece.evidence.at(-1)?.sourceId;
  const source = sourceId && session.sources.find((x) => x.id === sourceId);
  if (!source) return;
  const bare = (u) => (u ?? "").split("#")[0];
  const tabs = await chrome.tabs.query({});
  const tab = tabs.find((t) => bare(t.url) === bare(source.url));
  const found = tab
    ? await chrome.tabs.sendMessage(tab.id, { type: "SHOW_SENTENCE", text: source.text }).catch(() => false)
    : false;
  if (!found) traceEl.textContent = "Couldn't find that sentence on this page";
}

const resolved = new Set();

async function handleSentences(msg) {
  const reds = session.pieces.filter((p) => p.state === "red");
  if (!reds.length || !msg.sentences?.length) return;
  const key = `${msg.url}|${msg.sentences.map((s) => s.id).join()}|${reds.map((p) => p.id).join()}`;
  if (resolved.has(key)) return;
  resolved.add(key);
  let data;
  try {
    data = await post("/resolve", {
      pieces: reds.map(({ id, label, question }) => ({ id, label, question })),
      sentences: msg.sentences,
      url: msg.url,
    });
  } catch {
    resolved.delete(key);
    return;
  }
  let changed = 0;
  for (const m of data.matches) {
    const sentence = msg.sentences.find((s) => s.id === m.sentenceId);
    const piece = session.pieces.find((p) => p.id === m.pieceId);
    if (!sentence || piece?.state !== "red") continue;
    addSource(session, { id: sentence.id, text: sentence.text, url: msg.url });
    setState(session, piece.id, "yellow", { sourceId: sentence.id });
    changed += 1;
  }
  if (changed) {
    await save();
    renderTerms();
    traceEl.textContent = `${changed} piece${changed > 1 ? "s" : ""} turned yellow: this page explains ${changed > 1 ? "them" : "it"}`;
  } else {
    traceEl.textContent = "Not covered on this page yet";
  }
  if (data.provider === "rules") traceEl.textContent = `${data.trace?.[0] ?? "AI unavailable, matched by shared keywords"}. ${traceEl.textContent}`;
}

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
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active) chrome.tabs.sendMessage(active.id, { type: "RESEND_SENTENCES" }).catch(() => {});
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
  if (!session) return;
  if (msg.type === "CONFUSED") handleConfused(msg);
  if (msg.type === "PAGE_SENTENCES") enqueue(() => handleSentences(msg));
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
