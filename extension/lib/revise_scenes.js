import { foggiestId } from "./fog.js";
import { setState } from "./session.js";
import { sourceSentenceId } from "./explainer_timeline.js";
import { partFor } from "./engine_parts.js";

const SCENES = [
  {
    id: "learning-rate",
    keywords: ["learning rate", "step size"],
    options: [
      "The ball reaches the bottom faster",
      "The ball jumps past the bottom and swings wider",
      "The ball stops moving",
    ],
    sliderLabel: "Push the learning rate",
  },
];

const ENGINE_SCENE = {
  id: "engine",
  options: [
    "Air leaves the nozzle faster and thrust goes up",
    "Nothing changes after the fan",
    "The combustion chamber gets cooler",
  ],
  sliderLabel: "Push the fan speed",
};

export function matchScene(pieceLabel, sentence) {
  const text = `${pieceLabel ?? ""} ${sentence ?? ""}`.toLowerCase();
  const found = SCENES.find((s) => s.keywords.some((k) => text.includes(k)));
  if (found) return found;
  return partFor(pieceLabel) || partFor(sentence) ? ENGINE_SCENE : null;
}

export const LIMIT = 4.6;

export function ballPath(lr, a = 0.4, x0 = 3.2, steps = 14) {
  const path = [x0];
  let x = x0;
  for (let i = 0; i < steps; i++) {
    x = Math.max(-LIMIT, Math.min(LIMIT, x - lr * 2 * a * x));
    path.push(x);
  }
  return path;
}

export function revisablePiece(session) {
  const pieces = session.pieces ?? [];
  const sourceOf = (p) => (session.sources ?? []).find((x) => x.id === sourceSentenceId(p));
  const foggiest = pieces.find((p) => p.id === foggiestId(session));
  const piece =
    (foggiest?.state === "red" && sourceOf(foggiest) ? foggiest : null) ??
    pieces.find((p) => p.state === "yellow" && sourceOf(p));
  return piece ? { piece, source: sourceOf(piece) } : null;
}

export function showRevisePiece(session, { piece, source }) {
  if (piece.state === "red") setState(session, piece.id, "yellow", { sourceId: source.id });
}
