const status = document.getElementById("status");
try {
  const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
  mic.getTracks().forEach((t) => t.stop());
  chrome.runtime.sendMessage({ type: "MIC_READY" }).catch(() => {});
  try {
    const cam = await navigator.mediaDevices.getUserMedia({ video: true });
    cam.getTracks().forEach((t) => t.stop());
    status.textContent = "Microphone and camera ready";
  } catch (err) {
    console.debug("[unfog]", "camera blocked", err);
    status.textContent = "Microphone ready, you can close this tab";
  }
} catch {
  status.textContent = "Microphone blocked. You can still type your explanation in Unfog.";
}
