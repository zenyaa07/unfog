import { createSession, addPieces, addBranch, addSource, setState, toJSON } from "./session.js";

export const TOTAL_MS = 45000;
export const MIN_STATE_MS = 1200;
export const AUDIO_CAP_MS = 8000;
const MIN_MS = { pieces_added: 1200, branch_added: 1000, source_added: 400 };
const DEFAULT_AUDIO_MS = 6000;
const VIEW_DIST = { term: 5, piece: 2.8, branch: 4, green: 1.8 };

const isAudio = (e, audioMs) => {
  const key = e.type === "state_changed" && e.payload?.to === "green" && e.payload.evidence?.audioKey;
  return !!key && (!audioMs || key in audioMs);
};

function durations(events, audioMs) {
  const fixed = events.map((e) =>
    isAudio(e, audioMs) ? Math.max(MIN_STATE_MS, Math.min(audioMs?.[e.payload.evidence.audioKey] ?? DEFAULT_AUDIO_MS, AUDIO_CAP_MS)) : 0,
  );
  const mins = events.map((e, i) => fixed[i] || (e.type === "state_changed" ? MIN_STATE_MS : MIN_MS[e.type] ?? 600));
  const floor = mins.reduce((a, b) => a + b, 0);
  const flexible = events.filter((_, i) => !fixed[i]).length;
  let out;
  if (floor >= TOTAL_MS || !flexible) {
    const k = TOTAL_MS / floor;
    out = mins.map((m) => m * k);
  } else {
    const extra = (TOTAL_MS - floor) / flexible;
    out = mins.map((m, i) => (fixed[i] ? m : m + extra));
  }
  const rounded = out.map(Math.round);
  const slack = fixed.findLastIndex((f) => !f);
  rounded[slack < 0 ? rounded.length - 1 : slack] += TOTAL_MS - rounded.reduce((a, b) => a + b, 0);
  return rounded;
}

function timeline(session, audioMs) {
  const events = session.events ?? [];
  if (!events.length) return [];
  const dur = durations(events, audioMs);
  let t = 0;
  return events.map((event, i) => {
    const k = { t, dur: dur[i], event };
    t += dur[i];
    return k;
  });
}

function focus(event, next) {
  if (event.type === "pieces_added") return { id: event.payload.termId, kind: "term" };
  if (event.type === "branch_added") return { id: event.payload.id, kind: "branch" };
  if (event.type === "state_changed") return { id: event.payload.pieceId, kind: event.payload.to === "green" ? "green" : "piece" };
  return next ? focus(next) : null;
}

function viewFrom(target, kind, i) {
  const flat = Math.hypot(target[0], target[2]);
  const base = flat > 1e-3 ? Math.atan2(target[2], target[0]) : Math.PI / 2;
  const a = base + (i % 2 ? 0.35 : -0.35);
  const d = VIEW_DIST[kind] ?? 6;
  return [target[0] + Math.cos(a) * d, target[1] + d * 0.55, target[2] + Math.sin(a) * d];
}

export function buildPath(session, positions, { audioMs } = {}) {
  const posAt = typeof positions === "function" ? positions : () => positions;
  const frames = timeline(session, audioMs);
  let prev = { target: [0, 0, 0], from: [0, 9, 19] };
  return frames.map((k, i) => {
    const f = focus(k.event, frames[i + 1]?.event);
    const target = f && posAt(i).get(f.id);
    if (target) prev = { target: target.slice(), from: viewFrom(target, f.kind, i) };
    return { ...k, target: prev.target, from: prev.from };
  });
}

export function replaySteps(session, { audioMs } = {}) {
  return timeline(session, audioMs).map((k) => ({ atMs: k.t, apply: k.event }));
}

export function replaySnapshots(session) {
  let clockMs = session.startedAt ?? 0;
  const s = createSession(session.question, () => clockMs);
  s.startedAt = session.startedAt ?? 0;
  s.terms = [];
  const pieceById = new Map((session.pieces ?? []).map((p) => [p.id, p]));
  const termById = new Map((session.terms ?? []).map((t) => [t.id, t]));
  return (session.events ?? []).map((e) => {
    clockMs = s.startedAt + e.t;
    const p = e.payload;
    if (e.type === "pieces_added") {
      if (!s.terms.some((t) => t.id === p.termId)) s.terms.push(termById.get(p.termId) ?? { id: p.termId, term: "" });
      addPieces(s, p.termId, p.pieceIds.map((id) => pieceById.get(id) ?? { id, label: "", question: "" }));
    } else if (e.type === "branch_added") addBranch(s, p);
    else if (e.type === "source_added") addSource(s, p);
    else if (e.type === "state_changed") setState(s, p.pieceId, p.to, p.evidence);
    const snap = toJSON(s);
    snap.id = session.id;
    snap.layout = session.layout ?? {};
    return snap;
  });
}
