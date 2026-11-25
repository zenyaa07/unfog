import { createMap } from "../lib/map3d.js";
import { layoutPositions } from "../lib/layout.js";
import { getAudio } from "../lib/audiostore.js";
import { post } from "../lib/api.js";
import { loadTil } from "../lib/til.js";
import { sourceFor, renderSourceCard } from "../lib/source_link.js";
import { startHandTracker } from "../lib/hand_tracker.js";
import { isPointing, createMissTolerance } from "../lib/gestures.js";
import { smooth, tipToNdc } from "../lib/hand_math.js";
import { createDwell } from "../lib/dwell.js";
import { buildPath, replaySnapshots, TOTAL_MS } from "../lib/camera_path.js";

const stage = document.getElementById("stage");
const canvas = document.getElementById("map");
const intro = document.getElementById("intro");
const questionEl = document.getElementById("question");
const statusEl = document.getElementById("status");
const playBtn = document.getElementById("play");
const caption = document.getElementById("caption");
const captionTitle = document.getElementById("caption-title");
const captionSub = document.getElementById("caption-sub");
const progress = document.getElementById("progress");
const progressBar = document.getElementById("progress-bar");
const endCard = document.getElementById("end-card");
const sourceCard = document.getElementById("source-card");
const fogMeter = document.getElementById("fog-meter");
const fogValue = document.getElementById("fog-value");
const handToggle = document.getElementById("hand-toggle");
const handCam = document.getElementById("hand-cam");
const handCursor = document.getElementById("hand-cursor");

const GLIDE_MAX_MS = 2200;
const OUTRO_MS = 2600;
const OVERVIEW = { from: [0, 13, 21], target: [0, 0, 0] };
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);

async function loadSession() {
  if (new URLSearchParams(location.search).get("sample") === "1") {
    const res = await fetch("./sample_session.json").catch(() => null);
    if (!res?.ok) return { error: "The sample session isn't available right now." };
    const session = await res.json().catch(() => null);
    return session ? { session } : { error: "The sample session couldn't be read." };
  }
  const stored = await globalThis.chrome?.storage?.local.get("lastSession").catch(() => null);
  if (!stored?.lastSession) return { error: "No session to replay yet. Press End in the Unfog panel to see it here." };
  return { session: stored.lastSession };
}

async function audioDuration(blob) {
  const ctx = new OfflineAudioContext(1, 1, 44100);
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  return buf.duration * 1000;
}

async function loadAudio(session) {
  const clips = new Map();
  const keys = session.events
    .filter((e) => e.type === "state_changed" && e.payload?.to === "green")
    .map((e) => e.payload.evidence?.audioKey)
    .filter(Boolean);
  await Promise.all(
    keys.map(async (key) => {
      const blob = await getAudio(key).catch(() => null);
      if (!(blob instanceof Blob)) return;
      const ms = await audioDuration(blob).catch(() => undefined);
      clips.set(key, { url: URL.createObjectURL(blob), ms });
    }),
  );
  return clips;
}

function describe(event, snap) {
  const p = event.payload;
  const piece = (id) => snap.pieces.find((x) => x.id === id);
  if (event.type === "pieces_added") {
    const term = snap.terms.find((t) => t.id === p.termId)?.term || "A term";
    const n = p.pieceIds.length;
    return { title: `"${term}"`, sub: `split into ${n} piece${n === 1 ? "" : "s"} you didn't get yet` };
  }
  if (event.type === "source_added") return { title: `"${clip(p.text, 110)}"`, sub: "Found on the page" };
  if (event.type === "branch_added") return { title: p.title, sub: "You followed a new branch" };
  if (event.type === "state_changed" && p.to === "yellow") return { title: piece(p.pieceId)?.label ?? "", sub: "The page explains it" };
  if (event.type === "state_changed" && p.to === "green") return { title: piece(p.pieceId)?.label ?? "", sub: p.evidence?.audioKey ? "You explained it" : "You explained it (typed)", voice: !!p.evidence?.audioKey };
  return null;
}

function setCaption(text) {
  if (!text) return;
  caption.classList.add("swap");
  setTimeout(() => {
    captionTitle.textContent = text.title;
    captionSub.textContent = text.sub;
    caption.classList.toggle("voice", !!text.voice);
    caption.hidden = false;
    caption.classList.remove("swap");
  }, reduced ? 0 : 180);
}

function blink() {
  stage.classList.add("blink");
  requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.remove("blink")));
}

let currentSession = null;
let cardOpen = false;
let pausedMs = 0;

let playing = false;
let playStart = 0;
let openedAt = 0;
let resumeVoice = false;

function freezeBar() {
  const fraction = Math.min(1, (performance.now() - playStart - pausedMs) / TOTAL_MS);
  progressBar.style.transition = "none";
  progressBar.style.transform = `scaleX(${fraction})`;
  resumeVoice = !!voice && !voice.paused && !voice.ended;
  if (resumeVoice) voice.pause();
}

function resumeBarAndVoice() {
  const remaining = Math.max(0, TOTAL_MS - (performance.now() - playStart - pausedMs));
  void progressBar.offsetWidth;
  progressBar.style.transition = `transform ${remaining}ms linear`;
  progressBar.style.transform = "scaleX(1)";
  if (resumeVoice) voice.play().catch(() => {});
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

let voice = null;
function stopVoice() {
  voice?.pause();
  voice = null;
}

function trackFog(map) {
  const tick = () => {
    fogValue.textContent = map.fogCleared();
    requestAnimationFrame(tick);
  };
  tick();
}

async function play(session, map, clips) {
  const snaps = replaySnapshots(session);
  const audioMs = Object.fromEntries([...clips].map(([k, v]) => [k, v.ms]));
  const path = buildPath(session, (i) => layoutPositions(snaps[i]), { audioMs });

  progress.hidden = false;
  progressBar.style.transition = `transform ${TOTAL_MS}ms linear`;
  requestAnimationFrame(() => (progressBar.style.transform = "scaleX(1)"));

  playStart = performance.now();
  playing = true;
  fogMeter.hidden = false;
  for (const [i, k] of path.entries()) {
    await waitUntil(k.t);
    stopVoice();
    map.update(snaps[i]);
    if (reduced) blink();
    map.glideTo(k.from, k.target, Math.min(k.dur * 0.85, GLIDE_MAX_MS));
    setCaption(describe(k.event, snaps[i]));
    const clipFor = clips.get(k.event.payload?.evidence?.audioKey);
    if (k.event.payload?.to === "green" && clipFor) {
      voice = new Audio(clipFor.url);
      voice.play().catch(() => {});
    }
  }
  const last = path.at(-1);
  if (last) await waitUntil(last.t + last.dur);
  playing = false;
  stopVoice();
  caption.hidden = true;
  progress.hidden = true;
  map.glideTo(OVERVIEW.from, OVERVIEW.target, OUTRO_MS);
  await wait(reduced ? 0 : OUTRO_MS);
  stage.classList.add("dim");
  endCard.hidden = false;
  loadTil(document.getElementById("til-root"), session, post, {
    onCard: (card) => globalThis.chrome?.storage?.local.set({ lastTil: { sessionId: session.id, card } }).catch(() => {}),
    onClose: () => {
      endCard.hidden = true;
      stage.classList.remove("dim");
    },
  });
}

let stopHand = null;
let permissionTabOpened = false;

function stopHandControl() {
  stopHand?.();
  stopHand = null;
  handCam.hidden = true;
  handCursor.hidden = true;
  handToggle.textContent = "Use your hand";
  handToggle.setAttribute("aria-pressed", "false");
}

function startHandControl(map) {
  const dwell = createDwell({ holdMs: 500 });
  const held = createMissTolerance(2);
  let tip = null;
  handToggle.textContent = "Stop hand";
  handToggle.setAttribute("aria-pressed", "true");
  handCam.hidden = false;
  stopHand = startHandTracker(
    handCam,
    (landmarks) => {
      const pointing = held(isPointing(landmarks));
      if (landmarks) tip = smooth(tip, tipToNdc(landmarks[8]));
      else if (!pointing) tip = null;
      handCursor.hidden = !tip;
      if (!tip) return dwell.update(null, performance.now());
      handCursor.style.transform = `translate(${((tip.x + 1) / 2) * innerWidth}px, ${((1 - tip.y) / 2) * innerHeight}px)`;
      handCursor.classList.toggle("pointing", pointing);
      const id = pointing && !cardOpen ? map.pickAt(tip.x, tip.y) : null;
      const opened = dwell.update(id, performance.now());
      if (opened) showSourceCard(opened);
    },
    (err) => {
      stopHandControl();
      if (err?.name === "NotAllowedError" && !permissionTabOpened) {
        permissionTabOpened = true;
        chrome.tabs.create({ url: chrome.runtime.getURL("permission/permission.html") });
      }
    },
  );
}

document.addEventListener("visibilitychange", () => document.hidden && stopHandControl());
addEventListener("pagehide", stopHandControl);

const { session, error } = await loadSession();
if (error) {
  questionEl.textContent = "Nothing to replay";
  statusEl.textContent = error;
} else {
  currentSession = session;
  questionEl.textContent = session.question || "Your session";
  let map = null;
  try {
    map = createMap(canvas, { compact: false, drift: false, onSelect: showSourceCard });
  } catch {
    statusEl.textContent = "3D isn't available in this browser.";
  }
  if (map) {
    handToggle.hidden = false;
    handToggle.addEventListener("click", () => (stopHand ? stopHandControl() : startHandControl(map)));
    map.glideTo(OVERVIEW.from, OVERVIEW.target, 0);
    trackFog(map);
    const clips = await loadAudio(session).catch(() => new Map());
    if (!session.events?.length) {
      statusEl.textContent = "This session has no steps to replay yet.";
    } else {
      playBtn.hidden = false;
      playBtn.focus();
      playBtn.addEventListener(
        "click",
        () => {
          intro.hidden = true;
          play(session, map, clips);
        },
        { once: true },
      );
    }
  }
}
