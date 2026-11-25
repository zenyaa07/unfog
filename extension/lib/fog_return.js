import { sourceFor } from "./source_link.js";
import { PARTS, partFor } from "./engine_parts.js";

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

export const WEEK_DAYS = 7;

// Same curve as AR, with "now" moved forward by `day`; a part counts as cleared when its latest green piece was.
export function weekFog(session, day, now = Date.now()) {
  const out = new Map(PARTS.map((p) => [p, 1]));
  const cleared = new Map();
  for (const piece of session.pieces) {
    const part = partFor(piece.label);
    const at = piece.state === "green" ? lastClearedAt(session, piece.id) : null;
    if (part && at != null && at > (cleared.get(part) ?? -Infinity)) cleared.set(part, at);
  }
  for (const [part, at] of cleared) out.set(part, returnedFog(at, now + day * DAY));
  return out;
}

export function weekDayAt(elapsedMs, totalMs, days = WEEK_DAYS) {
  return days * Math.min(1, Math.max(0, elapsedMs / totalMs));
}
