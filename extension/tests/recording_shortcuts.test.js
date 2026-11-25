import { test } from "node:test";
import assert from "node:assert/strict";
import { freshGhostEngine, misconceptionMoment, dayWeekFade, recordingShortcutFor, RECORDING_QUESTION } from "../lib/recording_shortcuts.js";
import { viewFor } from "../lib/engine_parts.js";
import { weekFog, lastClearedAt } from "../lib/fog_return.js";
import { segmentTranscript, feedbackTags } from "../lib/tutor.js";
import { fromJSON } from "../lib/session.js";

const NOW = 1_800_000_000_000;
const DAY = 86400000;
const states = (s) => Object.fromEntries(s.pieces.map((p) => [p.label, p.state]));

test("1: five red pieces, engine view", () => {
  const { session, tutor } = freshGhostEngine(NOW);
  assert.equal(session.question, RECORDING_QUESTION);
  assert.deepEqual(session.pieces.map((p) => p.label), ["Fan", "Compressor", "Combustion chamber", "Turbine", "Nozzle"]);
  assert.ok(session.pieces.every((p) => p.state === "red"));
  assert.equal(viewFor(session), "engine");
  assert.equal(tutor, null);
});

test("2: fan green, compressor yellow with pack source, grade payload", () => {
  const { session, tutor } = misconceptionMoment(NOW);
  assert.deepEqual(states(session), { Fan: "green", Compressor: "yellow", "Combustion chamber": "red", Turbine: "red", Nozzle: "red" });
  const comp = session.pieces.find((p) => p.label === "Compressor");
  const src = session.sources.find((x) => x.id === comp.evidence.at(-1).sourceId);
  assert.match(src.text, /low-pressure compressor \(LPC\)/);
  assert.equal(tutor.pieceId, comp.id);
  const g = tutor.grade;
  assert.equal(g.provider, "prepared");
  assert.notEqual(g.verdict, "understood");
  assert.equal(feedbackTags(g)[0].tag, "Misconception");
  const wrong = segmentTranscript(tutor.answer, g.highlights).find((p) => p.kind === "wrong");
  assert.equal(wrong.text, "main job is to heat");
  assert.match(g.followUp, /raise/);
});

test("3: all green seven days ago, fog fully returned", () => {
  const { session } = dayWeekFade(NOW);
  assert.ok(session.pieces.every((p) => p.state === "green"));
  for (const p of session.pieces) assert.equal(Math.round((NOW - lastClearedAt(session, p.id)) / DAY), 7);
  for (const v of weekFog(fromJSON(session), 0, NOW).values()) assert.equal(v, 1);
});

test("keys: ignores typing targets and modifiers", () => {
  const ok = { key: "2", target: { tagName: "DIV" } };
  assert.equal(recordingShortcutFor(ok), misconceptionMoment);
  assert.equal(recordingShortcutFor({ ...ok, ctrlKey: true }), null);
  assert.equal(recordingShortcutFor({ ...ok, target: { tagName: "INPUT" } }), null);
  assert.equal(recordingShortcutFor({ ...ok, target: { tagName: "DIV", isContentEditable: true } }), null);
  assert.equal(recordingShortcutFor({ key: "4", target: {} }), null);
});

test("3: every green piece has the exact pack source", async () => {
  const { readFileSync } = await import("node:fs");
  const pack = JSON.parse(readFileSync(new URL("../../backend/app/packs/turbofan.json", import.meta.url), "utf8"));
  const { session } = dayWeekFade(NOW);
  for (const part of pack.parts) {
    const piece = session.pieces.find((p) => p.id === `p-${part.id}`);
    const src = session.sources.find((x) => x.id === piece.evidence.at(-1).sourceId);
    assert.equal(src?.text, part.source, part.id);
  }
});
