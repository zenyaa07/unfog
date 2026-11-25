import { linksFromGrade } from "./engine_parts.js";

export const MAX_FOLLOW_UPS = 2;

export function startTutor() {
  return { action: "ask", followUpsLeft: MAX_FOLLOW_UPS };
}

export function nextTutorStep(state, verdict) {
  if (verdict === "understood") return { action: "green", followUpsLeft: state.followUpsLeft };
  if (state.followUpsLeft > 0) return { action: "follow_up", followUpsLeft: state.followUpsLeft - 1 };
  return { action: "come_back", followUpsLeft: 0 };
}

export function shouldResendWithTranscript(response, transcript, alreadyResent) {
  const unheard = response.provider === "rules" || (response.provider === "prepared" && !response.transcript);
  return unheard && Boolean(transcript?.trim()) && !alreadyResent;
}

export function relatedSources(session, piece, max = 4) {
  const text = (p) => session.sources.find((s) => s.id === p.evidence.findLast((e) => e.sourceId)?.sourceId)?.text;
  return session.pieces
    .filter((p) => p.id !== piece.id && p.termId === piece.termId && text(p))
    .slice(0, max)
    .map((p) => ({ label: p.label, sourceSentence: text(p).slice(0, 600) }));
}

export function feedbackTags(data) {
  if (data.provider === "rules") return [];
  return [
    ["Misconception", data.misconception],
    ["Missing link", data.missingPiece],
  ]
    .filter(([, text]) => text)
    .map(([tag, text]) => ({ tag, text }));
}

export function linksToCredit({ verdict, question, followUp = "", link }) {
  const named = linksFromGrade({ verdict, question, link });
  if (link || !followUp) return named;
  const again = linksFromGrade({ verdict, question: followUp });
  return named.filter((k) => again.includes(k));
}

const KINDS = ["right", "wrong"];

export function segmentTranscript(text, highlights) {
  if (!text) return [];
  const ranges = [];
  for (const { text: phrase, kind } of highlights ?? []) {
    if (!phrase || !KINDS.includes(kind)) continue;
    const pattern = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    for (const m of text.matchAll(pattern)) {
      const end = m.index + m[0].length;
      if (ranges.some((r) => m.index < r.end && r.start < end)) continue;
      ranges.push({ start: m.index, end, kind });
      break;
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  const out = [];
  let at = 0;
  for (const r of ranges) {
    if (r.start > at) out.push({ text: text.slice(at, r.start), kind: null });
    out.push({ text: text.slice(r.start, r.end), kind: r.kind });
    at = r.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), kind: null });
  return out;
}
