const MAX_MS = 60_000;

export async function micStatus() {
  try {
    return (await navigator.permissions.query({ name: "microphone" })).state;
  } catch {
    return "prompt";
  }
}

export function joinResults(results) {
  return Array.from(results, (r) => r[0].transcript.trim()).filter(Boolean).join(" ");
}

export async function record({ onAutoStop, onInterim } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
  let recorder;
  try {
    recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 });
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    throw err;
  }
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((resolve) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      resolve(new Blob(chunks, { type: mimeType }));
    };
  });

  const Speech = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
  let transcript = "";
  let speech = null;
  if (Speech) {
    speech = new Speech();
    speech.continuous = true;
    speech.interimResults = true;
    speech.onresult = (e) => {
      transcript = joinResults(e.results);
      onInterim?.(transcript);
    };
    speech.onerror = (e) => console.warn("[unfog] speech error:", e.error);
    try {
      speech.start();
    } catch {
      speech = null;
    }
  }

  recorder.start();
  const timer = setTimeout(() => {
    stop();
    onAutoStop?.();
  }, MAX_MS);

  let stopping = null;
  function stop() {
    if (stopping) return stopping;
    clearTimeout(timer);
    speech?.stop();
    if (recorder.state !== "inactive") recorder.stop();
    // Web Speech delivers its final result shortly after stop(); wait briefly so the fallback transcript is complete.
    stopping = done.then((blob) => new Promise((r) => setTimeout(() => r(blob), speech ? 400 : 0)));
    return stopping;
  }

  return { stop, transcript: () => transcript, maxMs: MAX_MS };
}

export async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
