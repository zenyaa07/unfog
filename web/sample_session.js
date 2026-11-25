const AUDIO_URL = /^data:audio\/[a-z0-9.+-]+(;[a-z0-9=.+-]+)*;base64,/i;

const SHOT_URL = /^data:image\/(jpeg|png);base64,/i;

function validTil(til) {
  if (!til || typeof til !== "object" || !Array.isArray(til.lines) || !Array.isArray(til.stillRed)) return null;
  if (!til.lines.every((l) => l && typeof l.text === "string" && typeof l.sourceId === "string")) return null;
  if (!til.stillRed.every((x) => typeof x === "string")) return null;
  return { lines: til.lines, stillRed: til.stillRed, provider: typeof til.provider === "string" ? til.provider : "recorded" };
}

export function parseSampleBundle(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "The sample session couldn't be read." };
  const { audio = {}, shots = {}, til = null, ...session } = raw;
  if (typeof session.question !== "string" || !session.question.trim()) return { error: "The sample session has no question." };
  for (const field of ["pieces", "sources", "events"]) {
    if (!Array.isArray(session[field])) return { error: `The sample session is missing ${field}.` };
  }
  if (!session.events.length) return { error: "The sample session has no steps to replay." };
  const clips = {};
  for (const [key, url] of Object.entries(audio && typeof audio === "object" ? audio : {})) {
    if (typeof url === "string" && AUDIO_URL.test(url)) clips[key] = url;
  }
  const images = {};
  for (const [key, url] of Object.entries(shots && typeof shots === "object" ? shots : {})) {
    if (typeof url === "string" && SHOT_URL.test(url)) images[key] = url;
  }
  return { session, audio: clips, shots: images, til: validTil(til) };
}

export async function loadSampleBundle(fetchFn = fetch, url = "./sample_session.json") {
  const res = await fetchFn(url).catch(() => null);
  if (!res?.ok) return { missing: true };
  const raw = await res.json().catch(() => null);
  return parseSampleBundle(raw);
}
