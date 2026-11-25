import { test } from "node:test";
import assert from "node:assert/strict";
import { LINKS, linkKey, linkLabel, linksNamed, linksFromGrade, connectedParts, partStages, stillToConnect } from "../lib/engine_parts.js";
import { createSession, addPieces, setState, explainLinks, fromJSON, toJSON } from "../lib/session.js";

test("link_key_is_order_free_and_only_for_neighbours", () => {
  assert.equal(linkKey("compressor", "fan"), "fan|compressor");
  assert.equal(linkKey("fan", "compressor"), "fan|compressor");
  assert.equal(linkKey("Combustor", "turbine"), "combustion chamber|turbine");
  assert.equal(linkKey("fan", "nozzle"), null);
  assert.equal(linkKey("fan", "fan"), null);
  assert.equal(linkKey("fan", "landing gear"), null);
});

test("links_are_airflow_plus_shaft", () => {
  assert.deepEqual(LINKS, [
    "fan|compressor",
    "compressor|combustion chamber",
    "combustion chamber|turbine",
    "turbine|nozzle",
    "compressor|turbine",
    "fan|turbine",
  ]);
  assert.equal(linkLabel("compressor|turbine"), "Compressor and turbine");
});

test("links_named_in_text", () => {
  assert.deepEqual(linksNamed("How does the turbine drive the compressor and the fan?"), ["fan|compressor", "compressor|turbine", "fan|turbine"]);
  assert.deepEqual(linksNamed("Why does the nozzle matter?"), []);
});

test("links_from_grade_needs_understood_and_both_parts", () => {
  const q = "How does the turbine connect to the compressor?";
  assert.deepEqual(linksFromGrade({ verdict: "understood", question: q }), ["compressor|turbine"]);
  assert.deepEqual(linksFromGrade({ verdict: "partly", question: q }), []);
  assert.deepEqual(linksFromGrade({ verdict: "understood", question: "Explain the turbine." }), []);
  assert.deepEqual(linksFromGrade({ verdict: "understood", question: "", link: "fan|compressor" }), ["fan|compressor"]);
  assert.deepEqual(linksFromGrade({ verdict: "understood", question: "", link: "fan|nozzle" }), []);
});

function engineSession() {
  const s = createSession("q", () => 0);
  addPieces(s, "t-1", ["Fan", "Compressor", "Turbine"].map((label, i) => ({ id: `p${i}`, label, question: "" })));
  return s;
}

test("explain_links_records_once_logs_and_persists", () => {
  const s = engineSession();
  explainLinks(s, ["compressor|turbine", "compressor|turbine", "bad|key"], { pieceId: "p2" });
  assert.deepEqual(s.links, ["compressor|turbine"]);
  assert.equal(s.events.filter((e) => e.type === "link_explained").length, 1);
  assert.deepEqual(fromJSON(toJSON(s)).links, ["compressor|turbine"]);
  assert.deepEqual(fromJSON({ pieces: [], events: [] }).links, []);
});

test("connected_needs_understood_and_explained_link", () => {
  const s = engineSession();
  explainLinks(s, ["compressor|turbine"]);
  assert.deepEqual([...connectedParts(s)], []);
  setState(s, "p2", "yellow");
  setState(s, "p2", "green", { verdict: "understood" });
  assert.deepEqual([...connectedParts(s)], ["turbine"]);
  const stages = partStages(s);
  assert.equal(stages.get("turbine"), "connected");
  assert.equal(stages.get("compressor"), "none");
});

test("still_to_connect_lists_unexplained_links_between_present_parts", () => {
  const s = engineSession();
  setState(s, "p2", "yellow");
  explainLinks(s, ["fan|turbine"]);
  assert.deepEqual(stillToConnect(s), [
    { key: "fan|compressor", label: "Fan and compressor", pieceId: null },
    { key: "compressor|turbine", label: "Compressor and turbine", pieceId: "p2" },
  ]);
});
