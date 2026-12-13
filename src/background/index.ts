chrome.runtime.onInstalled.addListener(() => {
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }

  if (chrome.contextMenus) {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: 'markmind-highlight',
        title: 'MarkMind: Highlight selection',
        contexts: ['selection'],
      });
      chrome.contextMenus.create({
        id: 'markmind-note',
        title: 'MarkMind: Highlight & add note',
        contexts: ['selection'],
      });
      chrome.contextMenus.create({
        id: 'markmind-copy-ai',
        title: 'MarkMind: Copy selection as AI snippet',
        contexts: ['selection'],
      });
    });
  }
});

chrome.contextMenus?.onClicked?.addListener((info, tab) => {
  if (!tab?.id || !info.selectionText) return;
  chrome.tabs
    .sendMessage(tab.id, {
      type: 'MARKMIND_CONTEXT_ACTION',
      action: info.menuItemId,
      selectionText: info.selectionText,
    })
    .catch(() => {});
});

chrome.action?.onClicked?.addListener((tab) => {
  if (chrome.sidePanel?.open && tab.windowId !== undefined) {
    chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    return;
  }
  const g = globalThis as unknown as { browser?: { sidebarAction?: { open?: () => Promise<void> } } };
  if (g.browser?.sidebarAction?.open) {
    g.browser.sidebarAction.open().catch(() => {
      chrome.tabs.create({ url: chrome.runtime.getURL('src/sidepanel/index.html') });
    });
    return;
  }
  chrome.tabs.create({ url: chrome.runtime.getURL('src/sidepanel/index.html') });
});
