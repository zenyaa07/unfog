const AUDIO_URL = /^data:audio\/[a-z0-9.+-]+(;[a-z0-9=.+-]+)*;base64,/i;

export function parseDemoBundle(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "The demo session couldn't be read." };
  const { audio = {}, ...session } = raw;
  if (typeof session.question !== "string" || !session.question.trim()) return { error: "The demo session has no question." };
  for (const field of ["pieces", "sources", "events"]) {
    if (!Array.isArray(session[field])) return { error: `The demo session is missing ${field}.` };
  }
  if (!session.events.length) return { error: "The demo session has no steps to replay." };
  const clips = {};
  for (const [key, url] of Object.entries(audio && typeof audio === "object" ? audio : {})) {
    if (typeof url === "string" && AUDIO_URL.test(url)) clips[key] = url;
  }
  return { session, audio: clips };
}

export async function loadDemoBundle(fetchFn = fetch, url = "./demo_session.json") {
  const res = await fetchFn(url).catch(() => null);
  if (!res?.ok) return { missing: true };
  const raw = await res.json().catch(() => null);
  return parseDemoBundle(raw);
}
