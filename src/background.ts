// Service worker: forwards toolbar icon clicks to the content script, which owns the widget.

// The two Chrome APIs used here, typed by hand to avoid a dependency on @types/chrome
declare const chrome: {
  action: { onClicked: { addListener(listener: (tab: { id?: number }) => void): void } };
  tabs: { sendMessage(tabId: number, message: { type: string }): Promise<unknown> };
};

chrome.action.onClicked.addListener((tab) => {
  if (tab.id == null) return;
  // On any other site there is no content script to receive this, which is
  // expected, so the "no receiving end" error is dropped.
  chrome.tabs.sendMessage(tab.id, { type: "ECFP_TOGGLE_WIDGET" }).catch(() => {});
});
