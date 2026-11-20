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
  return response.provider === "rules" && Boolean(transcript?.trim()) && !alreadyResent;
}
