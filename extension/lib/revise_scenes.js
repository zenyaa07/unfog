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
    pushedAt: 1.6,
  },
];

const TIT_RISE_PER_FAR = 38000;
const TIT_COMPRESSOR_EXIT = 800;
const turbineInletK = (far) => TIT_COMPRESSOR_EXIT + far * TIT_RISE_PER_FAR;

// Texts copied from backend/app/packs/turbofan.json "revise"; the extension has no endpoint for it.
// "limit" is where the push counts as too far, in the scene's own units.
const PART_SCENES = {
  fan: {
    sliderLabel: "Spin the fan faster",
    options: ["Thrust goes up", "Thrust goes down", "Nothing changes"],
    answer: 0,
    why: "A faster fan moves more air backwards each second, so the engine pushes harder. Far past design speed the blades are overstressed, which is where the engine shakes and the push stops.",
    start: 0.2,
    model: { from: 60, to: 110, limit: 95 },
    note: "Simple model: thrust is mass flow times velocity change, and both grow with fan speed, so thrust grows with speed squared. 100% is the design speed, and above 95% the blades count as overstressed.",
    read: (n, over) => ({
      text: `Fan speed ${Math.round(n)}% of design`,
      detail: `Relative thrust ${Math.round(n * n / 100)}%${over ? ". Past design speed the blades are overstressed" : ""}`,
    }),
  },
  compressor: {
    sliderLabel: "Raise the compressor pressure too far",
    options: ["The air flow breaks down and the engine shakes", "Thrust rises smoothly forever", "The fan stops"],
    answer: 0,
    why: "Past its limit the compressor cannot hold the pressure, the flow reverses for a moment (a surge) and the engine shakes.",
    start: 0,
    model: { from: 10, to: 50, limit: 40 },
    note: "Simple model: surge line fixed at pressure ratio 40, real engines vary.",
    read: (pr, over) => ({
      text: `Pressure ratio at this speed ${Math.round(pr)} (surge at 40 in this model)`,
      detail: over ? `Past the surge line (40) by ${Math.round(pr - 40)}: surge` : `Margin to the surge line (40): ${Math.round(40 - pr)}`,
    }),
  },
  "combustion chamber": {
    sliderLabel: "Add much more fuel",
    options: ["Gas gets hotter and the turbine blades risk overheating", "The engine gets colder", "Thrust drops to zero"],
    answer: 0,
    why: "More fuel makes hotter gas, which gives more power until the turbine blades reach their temperature limit.",
    start: 0,
    model: { from: 0.015, to: 0.03, limit: (1700 - TIT_COMPRESSOR_EXIT) / TIT_RISE_PER_FAR, shown: (far) => Math.round(turbineInletK(far)), shownLimit: 1700 },
    note: "Simple model: gas gets about 38 K hotter per 0.001 of fuel-air ratio, starting from 800 K compressor exit air. The allowed turbine inlet temperature is 1700 K.",
    read: (far, over) => {
      const temperature = Math.round(turbineInletK(far));
      return {
        text: `Fuel-air ratio ${far.toFixed(3)}`,
        detail: `Turbine inlet temperature ${temperature} K${over ? " (past the allowed 1700 K)" : ""}`,
        temperature,
      };
    },
  },
  turbine: {
    sliderLabel: "Raise the turbine inlet temperature too far",
    options: ["The blades glow and can fail", "The turbine spins backwards", "Nothing changes"],
    answer: 0,
    why: "The slider is the temperature of the gas entering the turbine. This model allows 1700 K. Cooled blades keep the metal below its own limit, but past the allowed gas temperature the blades overheat.",
    start: 0,
    model: { from: 1200, to: 2000, limit: 1700 },
    note: "Simple model: allowed turbine inlet gas temperature fixed at 1700 K. Real blades use cooling air and coatings, so limits vary.",
    read: (k, over) => ({
      text: `Turbine inlet gas temperature ${Math.round(k)} K`,
      detail: over ? `Past the allowed 1700 K by ${Math.round(k - 1700)} K: blades overheat` : `Margin to the allowed 1700 K: ${Math.round(1700 - k)} K`,
    }),
  },
  nozzle: {
    sliderLabel: "Make the nozzle opening much smaller",
    options: ["Pressure builds up behind it and the engine works harder", "Thrust doubles for free", "The fan speeds up"],
    answer: 0,
    why: "A smaller nozzle raises pressure behind it, so the turbine gets less pressure drop and the compressor moves toward surge.",
    start: 0,
    model: { from: 100, to: 50, limit: 70 },
    note: "Simple model: for the same flow, back pressure rises in proportion to 1 / exit area. Squeezing below 70% area counts as too far.",
    read: (area) => ({ text: `Nozzle exit area ${Math.round(area)}% of normal`, detail: `Back pressure about ${Math.round(10000 / area)}% of normal` }),
  },
};

function partScene(part) {
  const def = PART_SCENES[part];
  const { from, to, limit } = def.model;
  return { id: `engine-${part}`, part, ...def, pushedAt: (limit - from) / (to - from) };
}

export function matchScene(pieceLabel, sentence) {
  const text = `${pieceLabel ?? ""} ${sentence ?? ""}`.toLowerCase();
  const found = SCENES.find((s) => s.keywords.some((k) => text.includes(k)));
  if (found) return found;
  const part = partFor(pieceLabel) ?? partFor(sentence);
  return part ? partScene(part) : null;
}

export function checkPrediction(scene, index) {
  return scene.answer === undefined ? null : index === scene.answer;
}

function overDisplayed(scene, x) {
  const { from, to, limit, shown = Math.round, shownLimit = limit } = scene.model;
  return Math.sign(to - from) * (shown(from + (to - from) * x) - shownLimit) > 0;
}

export function isPushed(scene, value) {
  return scene.model ? overDisplayed(scene, value) : value > scene.pushedAt;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

export function effectFor(scene, v) {
  const x = clamp01(v);
  const over = clamp01((x - scene.pushedAt) / (1 - scene.pushedAt));
  const idle = { fan: 0.35, shake: 0, flame: 0, glow: 0, squeeze: 0 };
  switch (scene.part) {
    case "fan": return { ...idle, fan: x };
    case "compressor": return { ...idle, shake: over };
    case "combustion chamber": return { ...idle, flame: x };
    case "turbine": return { ...idle, glow: x };
    case "nozzle": return { ...idle, squeeze: x };
    default: return idle;
  }
}

export function readoutFor(scene, v) {
  if (!scene.model) return null;
  const x = clamp01(v);
  const { from, to } = scene.model;
  const value = from + (to - from) * x;
  const over = isPushed(scene, x);
  return { value, over, ...scene.read(value, over) };
}

export const REVISE_STEPS = ["Predict", "Push", "Watch", "Explain"];

export function reviseStep({ predicted, pushed, paused }) {
  if (paused) return 3;
  if (pushed) return 2;
  return predicted ? 1 : 0;
}

export const FAILURE_MS = 1500;
const STUTTER_MS = 300;

const FAILURES = {
  fan: { kind: "overspeed", label: "Fan over-speed" },
  compressor: { kind: "surge", label: "Compressor surge" },
  "combustion chamber": { kind: "flare", label: "Flame flare" },
  turbine: { kind: "overheat", label: "Turbine overheat" },
  nozzle: { kind: "choke", label: "Nozzle choke" },
};

export function failureFor(scene) {
  return FAILURES[scene.part] ?? null;
}

export const startFailure = () => ({ phase: "running", t: 0 });

export function advanceFailure(state, { over, dt }) {
  if (state.phase === "paused") return state;
  if (!over) return startFailure();
  const t = state.phase === "failing" ? state.t + dt : 0;
  return t >= FAILURE_MS ? { phase: "paused", t: FAILURE_MS } : { phase: "failing", t };
}

export function resetValueFor(scene) {
  return Math.min(scene.start, Math.max(0, scene.pushedAt - 0.1));
}

export function failureFx(kind, { phase, t }, reduced) {
  const none = { spin: 1, shake: 0, glow: 0, flame: 0 };
  if (phase === "running") return none;
  const paused = phase === "paused";
  const live = !paused && !reduced;
  const moving = (v) => (live ? v : 0);
  const spin = paused ? 0 : 1;
  switch (kind) {
    case "surge": return { ...none, spin: live && t % STUTTER_MS < STUTTER_MS * 0.4 ? 1 : 0, shake: moving(1) };
    case "overheat": return { ...none, spin, glow: live ? Math.min(1, t / FAILURE_MS) : 1 };
    case "flare": return { ...none, spin, flame: live ? 1 + 0.4 * Math.abs(Math.sin(t / 90)) : 1 };
    case "choke": return { ...none, spin, shake: moving(0.6) };
    case "overspeed": return { ...none, spin, shake: moving(0.5) };
    default: return none;
  }
}

export function mergeEffect(base, fx) {
  return { ...base, fan: base.fan * fx.spin, shake: Math.max(base.shake, fx.shake), glow: Math.max(base.glow, fx.glow), flame: Math.max(base.flame, fx.flame) };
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
