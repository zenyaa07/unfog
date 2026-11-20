import { test } from "node:test";
import assert from "node:assert/strict";
import { startTutor, nextTutorStep, shouldResendWithTranscript, MAX_FOLLOW_UPS } from "../lib/tutor.js";

test("understood turns green", () => {
  assert.deepEqual(nextTutorStep(startTutor(), "understood"), { action: "green", followUpsLeft: 2 });
});

test("two follow-ups then come back later", () => {
  assert.equal(MAX_FOLLOW_UPS, 2);
  let s = startTutor();
  s = nextTutorStep(s, "partly");
  assert.deepEqual(s, { action: "follow_up", followUpsLeft: 1 });
  s = nextTutorStep(s, "not_yet");
  assert.deepEqual(s, { action: "follow_up", followUpsLeft: 0 });
  assert.deepEqual(nextTutorStep(s, "partly"), { action: "come_back", followUpsLeft: 0 });
});

test("understood after a follow-up still turns green", () => {
  const s = nextTutorStep(startTutor(), "partly");
  assert.equal(nextTutorStep(s, "understood").action, "green");
});

test("unknown verdict never turns green", () => {
  assert.equal(nextTutorStep(startTutor(), "UNDERSTOOD").action, "follow_up");
});

test("resend with transcript only once, only after rules", () => {
  assert.equal(shouldResendWithTranscript({ provider: "rules" }, "hi", false), true);
  assert.equal(shouldResendWithTranscript({ provider: "rules" }, "hi", true), false);
  assert.equal(shouldResendWithTranscript({ provider: "rules" }, "  ", false), false);
  assert.equal(shouldResendWithTranscript({ provider: "gemini" }, "hi", false), false);
});
