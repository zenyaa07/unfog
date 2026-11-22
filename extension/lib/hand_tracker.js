const BASE = chrome.runtime.getURL("vendor/mediapipe/");
const FRAME_MS = 1000 / 15;

let landmarkerPromise = null;

async function loadLandmarker() {
  const { FilesetResolver, HandLandmarker } = await import(BASE + "vision_bundle.mjs");
  const fileset = await FilesetResolver.forVisionTasks(BASE + "wasm");
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: BASE + "hand_landmarker.task" },
    runningMode: "VIDEO",
    numHands: 1,
  });
}

export function startHandTracker(video, onFrame, onError = () => {}) {
  let stopped = false;
  let stream = null;
  let timer = 0;

  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };

  (async () => {
    landmarkerPromise ??= loadLandmarker();
    const landmarker = await landmarkerPromise;
    if (stopped) return;
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 } });
    if (stopped) return stop();
    video.srcObject = stream;
    await video.play();
    const tick = () => {
      if (stopped) return;
      const result = landmarker.detectForVideo(video, performance.now());
      onFrame(result.landmarks?.[0] ?? null);
      timer = setTimeout(tick, FRAME_MS);
    };
    tick();
  })().catch((err) => {
    landmarkerPromise = null;
    console.debug("[unfog]", "hand tracker failed", err);
    stop();
    onError(err);
  });

  return stop;
}
