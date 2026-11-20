export const HOLD_MS = 1000;
export const REDUCED_HOLD_MS = 600;

export function stepTimeline(script, { reduced = false } = {}) {
  let at = 0;
  return script.steps.map((step, stepIndex) => {
    const longest = reduced ? 0 : Math.max(0, ...step.moves.map((m) => m.ms));
    const startMs = at;
    at += longest + (reduced ? REDUCED_HOLD_MS : HOLD_MS);
    return { stepIndex, startMs, endMs: at };
  });
}

export function sourceSentenceId(piece) {
  return [...piece.evidence].reverse().find((e) => e.sourceId)?.sourceId;
}

export function latestMissingPiece(piece) {
  return [...piece.evidence].reverse().find((e) => e.missingPiece)?.missingPiece ?? "";
}

export function explainerCandidates(pieces) {
  return pieces.filter((p) => {
    if (!sourceSentenceId(p)) return false;
    if (p.state === "yellow") return true;
    return p.state === "green" && p.evidence.at(-1)?.followUpsUsed >= 2;
  });
}
