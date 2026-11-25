import { LINKS } from "./engine_parts.js";

const clocks = new WeakMap();

function log(s, type, payload) {
  s.events.push({ t: clocks.get(s)() - s.startedAt, type, payload });
}

function findPiece(s, pieceId) {
  const piece = s.pieces.find((p) => p.id === pieceId);
  if (!piece) throw new Error(`Unknown pieceId: ${pieceId}`);
  return piece;
}

export function createSession(question, now = Date.now, goals = []) {
  const s = {
    id: globalThis.crypto.randomUUID(),
    question,
    goals,
    startedAt: now(),
    pieces: [],
    branches: [],
    sources: [],
    events: [],
    layout: {},
    links: [],
  };
  clocks.set(s, now);
  return s;
}

export function addPieces(s, termId, pieces) {
  const added = pieces.map(({ id, label, question }) => ({
    id,
    termId,
    label,
    question,
    state: "red",
    evidence: [],
  }));
  s.pieces.push(...added);
  log(s, "pieces_added", { termId, pieceIds: added.map((p) => p.id) });
}

export function addBranch(s, { id, kind, title, url, targetPieceId }) {
  const branch = { id, kind, title, url, targetPieceId };
  s.branches.push(branch);
  log(s, "branch_added", branch);
}

export function addSource(s, { id, text, url }) {
  if (s.sources.some((x) => x.id === id)) return;
  const source = { id, text, url };
  s.sources.push(source);
  log(s, "source_added", source);
}

export function setState(s, pieceId, to, evidence = {}) {
  const piece = findPiece(s, pieceId);
  const from = piece.state;
  if (from === "yellow" && to === "yellow") return;
  if (from === "green") throw new Error(`Piece ${pieceId} is green and cannot change`);
  const legal = (from === "red" && to === "yellow") || (from === "yellow" && to === "green");
  if (!legal) throw new Error(`Illegal transition ${from} -> ${to} for piece ${pieceId}`);
  if (to === "green" && evidence.verdict !== "understood") {
    throw new Error(`Green requires verdict "understood" for piece ${pieceId}`);
  }
  piece.state = to;
  piece.evidence.push(evidence);
  log(s, "state_changed", { pieceId, from, to, evidence });
}

export function explainLinks(s, keys, evidence = {}) {
  s.links ??= [];
  for (const key of keys) {
    if (!LINKS.includes(key) || s.links.includes(key)) continue;
    s.links.push(key);
    log(s, "link_explained", { key, ...evidence });
  }
}

export function reddest(s) {
  return s.pieces.find((p) => p.state === "red")?.id ?? null;
}

export function toJSON(s) {
  return JSON.parse(JSON.stringify(s));
}

export function fromJSON(obj, now = Date.now) {
  const s = JSON.parse(JSON.stringify(obj));
  s.goals ??= [];
  s.layout ??= {};
  s.links ??= [];
  clocks.set(s, now);
  return s;
}
