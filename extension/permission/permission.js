const status = document.getElementById("status");
try {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
  stream.getTracks().forEach((t) => t.stop());
  status.textContent = "Microphone and camera ready";
  chrome.runtime.sendMessage({ type: "MIC_READY" }).catch(() => {});
} catch {
  status.textContent = "Microphone blocked. You can still type your explanation in Unfog.";
}
