chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

chrome.storage.session
  .setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" })
  .catch(() => {});

async function startRecording() {
  await chrome.storage.session.set({ recording: true });
  const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
  for (const tab of tabs) {
    chrome.scripting
      .executeScript({ target: { tabId: tab.id }, files: ["content.js"] })
      .then(() => chrome.tabs.sendMessage(tab.id, { type: "START" }))
      .catch(() => {});
  }
}

async function stopRecording() {
  await chrome.storage.session.set({ recording: false });
  const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
  for (const tab of tabs) chrome.tabs.sendMessage(tab.id, { type: "STOP" }).catch(() => {});
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === "START" && !sender.tab) startRecording();
  if (msg.type === "STOP" && !sender.tab) stopRecording();
});
