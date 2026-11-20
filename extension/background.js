chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" });

async function broadcastStart() {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    chrome.tabs.sendMessage(tab.id, { type: "START" }).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === "START" && !sender.tab) {
    chrome.storage.session.set({ recording: true }).then(broadcastStart);
  } else if (msg.type === "CONFUSED" && sender.tab) {
    chrome.runtime.sendMessage(msg).catch(() => {});
  }
});
