import { foggiestId } from "./fog.js";
import { sourceSentenceId } from "./explainer_timeline.js";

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

export function matchScene(pieceLabel, sentence) {
  const text = `${pieceLabel ?? ""} ${sentence ?? ""}`.toLowerCase();
  return SCENES.find((s) => s.keywords.some((k) => text.includes(k))) ?? null;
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
  const piece = (session.pieces ?? []).find((p) => p.id === foggiestId(session));
  const source = piece && (session.sources ?? []).find((x) => x.id === sourceSentenceId(piece));
  return source ? { piece, source } : null;
}
