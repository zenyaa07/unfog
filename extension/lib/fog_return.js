import { sourceFor } from "./source_link.js";

const DAY = 24 * 60 * 60 * 1000;
const CLEAR_MS = DAY;
const FULL_MS = 4 * DAY;

export function lastClearedAt(session, pieceId) {
  const e = session?.events?.findLast((e) => e.type === "state_changed" && e.payload?.pieceId === pieceId && e.payload.to === "green");
  return e ? (session.startedAt ?? 0) + e.t : null;
}

export function returnedFog(clearedAt, now) {
  if (clearedAt == null) return 1;
  const age = now - clearedAt;
  if (age <= CLEAR_MS) return 0;
  return Math.min(1, (age - CLEAR_MS) / (FULL_MS - CLEAR_MS));
}

export function nowFor(search, realNow) {
  const days = Number(new URLSearchParams(search ?? "").get("days"));
  return Number.isFinite(days) ? realNow + days * DAY : realNow;
}

export function recallSteps(piece, session) {
  if (!piece) return { audioKey: null, sentence: null };
  const audioKey = piece.evidence?.findLast((e) => e.audioKey)?.audioKey ?? null;
  const sentence = sourceFor(session, piece.id)?.text ?? null;
  return { audioKey, sentence };
}
