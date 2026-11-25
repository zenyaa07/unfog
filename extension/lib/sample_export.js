export function greenAudioKeys(session) {
  const keys = (session.events ?? [])
    .filter((e) => e.type === "state_changed" && e.payload?.to === "green")
    .map((e) => e.payload.evidence?.audioKey)
    .filter(Boolean);
  return [...new Set(keys)];
}

export function yellowShotKeys(session) {
  const keys = (session.events ?? [])
    .filter((e) => e.type === "state_changed" && e.payload?.to === "yellow")
    .map((e) => e.payload.evidence?.shotKey)
    .filter(Boolean);
  return [...new Set(keys)];
}

export async function buildSampleBundle(session, getAudio, blobToBase64, lastTil) {
  const audio = {};
  for (const key of greenAudioKeys(session)) {
    const blob = await getAudio(key).catch(() => null);
    if (!(blob instanceof Blob) || !blob.size) continue;
    audio[key] = `data:${blob.type || "audio/webm"};base64,${await blobToBase64(blob)}`;
  }
  const shots = {};
  for (const key of yellowShotKeys(session)) {
    const blob = await getAudio(key).catch(() => null);
    if (!(blob instanceof Blob) || !blob.size) continue;
    shots[key] = `data:${blob.type || "image/jpeg"};base64,${await blobToBase64(blob)}`;
  }
  const bundle = { ...session, audio, shots };
  if (lastTil?.card && lastTil.sessionId === session.id) bundle.til = lastTil.card;
  return bundle;
}
