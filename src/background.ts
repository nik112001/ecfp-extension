// Service worker: forwards toolbar icon clicks to the content script to toggle widget.
chrome.action.onClicked.addListener((tab) => {
  if (tab.id == null) return;
  chrome.tabs.sendMessage(tab.id, { type: "ECFP_TOGGLE_WIDGET" });
});
