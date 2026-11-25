import { createMap } from "./lib/map3d.js";
import { layoutPositions } from "./lib/layout.js";
import { buildPath, replaySnapshots, TOTAL_MS } from "./lib/camera_path.js";
import { rulesCard, renderTil } from "./lib/til.js";
import { sourceFor, renderSourceCard } from "./lib/source_link.js";
import { loadSampleBundle } from "./sample_session.js";

const $ = (id) => document.getElementById(id);
const questionEl = $("question");
const banner = $("banner");
const empty = $("empty");
const emptyText = $("empty-text");
const content = $("content");
const playBtn = $("play");
const caption = $("caption");
const statusEl = $("status");
const bar = $("progress-bar");
const piecesEl = $("pieces");
const sourceCard = $("source-card");

let currentSession = null;
let cardOpen = false;
let pausedMs = 0;

let playing = false;
let playStart = 0;
let openedAt = 0;
let resumeVoice = false;

function freezeBar() {
  const fraction = Math.min(1, (performance.now() - playStart - pausedMs) / TOTAL_MS);
  bar.style.transition = "none";
  bar.style.transform = `scaleX(${fraction})`;
  resumeVoice = !!voiceEl && !voiceEl.paused && !voiceEl.ended;
  if (resumeVoice) voiceEl.pause();
}

function resumeBarAndVoice() {
  const remaining = Math.max(0, TOTAL_MS - (performance.now() - playStart - pausedMs));
  void bar.offsetWidth;
  bar.style.transition = `transform ${remaining}ms linear`;
  bar.style.transform = "scaleX(1)";
  if (resumeVoice) voiceEl.play().catch(() => {});
  resumeVoice = false;
}

export function closeSourceCard() {
  if (cardOpen && playing) {
    pausedMs += performance.now() - openedAt;
    resumeBarAndVoice();
  }
  cardOpen = false;
  sourceCard.hidden = true;
}

export function showSourceCard(pieceId) {
  const source = currentSession && sourceFor(currentSession, pieceId);
  if (!source) return false;
  if (!cardOpen && playing) {
    openedAt = performance.now();
    freezeBar();
  }
  cardOpen = true;
  renderSourceCard(sourceCard, source, closeSourceCard);
  sourceCard.hidden = false;
  return true;
}

async function waitUntil(t) {
  for (;;) {
    while (cardOpen) await wait(100);
    const remaining = playStart + pausedMs + t - performance.now();
    if (remaining <= 0) return;
    await wait(Math.min(remaining, 100));
  }
}

const OVERVIEW = { from: [0, 13, 21], target: [0, 0, 0] };
const GLIDE_MAX_MS = 2200;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);

function describe(event, snap) {
  const p = event.payload;
  const label = (id) => snap.pieces.find((x) => x.id === id)?.label ?? "";
  if (event.type === "pieces_added") {
    const term = snap.terms.find((t) => t.id === p.termId)?.term || "A term";
    const n = p.pieceIds.length;
    return `"${term}" split into ${n} piece${n === 1 ? "" : "s"} you didn't get yet`;
  }
  if (event.type === "source_added") return `Found on the page: "${clip(p.text, 110)}"`;
  if (event.type === "branch_added") return `You followed a new branch: ${p.title}`;
  if (event.type === "state_changed" && p.to === "yellow") return `${label(p.pieceId)}: the page explains it`;
  if (event.type === "state_changed" && p.to === "green") return `${label(p.pieceId)}: you explained it`;
  return "";
}

function renderPieces(snap) {
  piecesEl.replaceChildren(
    ...snap.pieces.map((p) => {
      const li = document.createElement("li");
      const dot = document.createElement("span");
      dot.className = `dot ${p.state}`;
      const name = document.createElement("span");
      name.textContent = p.label;
      li.append(dot, name);
      return li;
    }),
  );
}

async function prepareClips(audio) {
  const clips = new Map();
  await Promise.all(
    Object.entries(audio).map(async ([key, dataUrl]) => {
      const blob = await fetch(dataUrl).then((r) => r.blob()).catch(() => null);
      if (!blob) return;
      const ms = await new OfflineAudioContext(1, 1, 44100)
        .decodeAudioData(await blob.arrayBuffer())
        .then((b) => b.duration * 1000)
        .catch(() => undefined);
      clips.set(key, { url: URL.createObjectURL(blob), ms });
    }),
  );
  return clips;
}

let voiceEl = null;
const stopVoice = () => voiceEl?.pause();

const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";

async function play(session, map, clips) {
  playBtn.disabled = true;
  if (!voiceEl) {
    voiceEl = new Audio(SILENT);
    voiceEl.play().then(() => voiceEl.pause()).catch(() => {});
  }
  const snaps = replaySnapshots(session);
  const audioMs = Object.fromEntries([...clips].map(([k, v]) => [k, v.ms]));
  const path = buildPath(session, (i) => layoutPositions(snaps[i]), { audioMs });
  bar.style.transition = "none";
  bar.style.transform = "scaleX(0)";
  requestAnimationFrame(() => {
    bar.style.transition = `transform ${TOTAL_MS}ms linear`;
    bar.style.transform = "scaleX(1)";
  });
  map.update(snaps[0]);
  $("fog-meter").hidden = false;
  pausedMs = 0;
  playStart = performance.now();
  playing = true;
  for (const [i, k] of path.entries()) {
    await waitUntil(k.t);
    stopVoice();
    map.update(snaps[i]);
    map.glideTo(k.from, k.target, reduced ? 0 : Math.min(k.dur * 0.85, GLIDE_MAX_MS));
    caption.textContent = describe(k.event, snaps[i]);
    renderPieces(snaps[i]);
    const voiceClip = clips.get(k.event.payload?.evidence?.audioKey);
    if (k.event.payload?.to === "green" && voiceClip) {
      voiceEl.src = voiceClip.url;
      voiceEl.play().catch(() => {});
    }
  }
  const last = path.at(-1);
  await waitUntil(last.t + last.dur);
  playing = false;
  stopVoice();
  map.glideTo(OVERVIEW.from, OVERVIEW.target, reduced ? 0 : 2400);
  caption.textContent = "That was the session. Your Research Notes are below.";
  playBtn.textContent = "Play again";
  playBtn.disabled = false;
}

const result = await loadSampleBundle();
if (result.missing || result.error) {
  questionEl.textContent = "Unfog";
  empty.hidden = false;
  if (result.error) {
    empty.querySelector("h2").textContent = "This session can't be shown";
    emptyText.textContent = result.error;
  }
} else {
  const { session, audio, til } = result;
  currentSession = session;
  questionEl.textContent = session.question;
  banner.hidden = false;
  content.hidden = false;
  const finalSnap = replaySnapshots(session).at(-1);
  renderPieces(finalSnap);
  renderTil($("til-root"), til ?? rulesCard(session), session);

  let map = null;
  try {
    map = createMap($("map"), { compact: false, drift: false, onSelect: showSourceCard });
  } catch {
    statusEl.textContent = "3D isn't available in this browser. The pieces and card below still show the session.";
    playBtn.hidden = true;
  }
  if (map) {
    map.glideTo(OVERVIEW.from, OVERVIEW.target, 0);
    map.update(finalSnap);
    const fogValue = $("fog-value");
    const tick = () => {
      fogValue.textContent = map.fogCleared();
      requestAnimationFrame(tick);
    };
    tick();
    const clips = await prepareClips(audio);
    playBtn.addEventListener("click", () => play(session, map, clips));
  }
}
