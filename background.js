(() => {
  'use strict';
  const ICON_ON = 'icons/icon48.png';
  const ICON_OFF = 'icons/icon48-off.png';

  function setIcon(tabId, enabled) {
    try {
      chrome.action.setIcon({
        tabId,
        path: enabled ? ICON_ON : ICON_OFF
      });
      chrome.action.setTitle({
        tabId,
        title: enabled ? 'WebDark: ON (click to manage)' : 'WebDark: OFF (click to manage)'
      });
    } catch (e) {}
  }

  function stateForHost(host, data) {
    if (!data.enabled) return false;
    return !!(data.sites &&
      Object.prototype.hasOwnProperty.call(data.sites, host) &&
      data.sites[host]);
  }

  chrome.runtime.onInstalled.addListener(() => {
    chrome.storage.local.get({ enabled: true, sites: {} }, (data) => {
      if (data.enabled === undefined) chrome.storage.local.set({ enabled: true });
      if (!data.sites) chrome.storage.local.set({ sites: {} });
      restoreAllTabs();
    });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    chrome.storage.local.get({ enabled: true, sites: {} }, (data) => {
      chrome.tabs.query({}, (tabs) => {
        tabs.forEach((tab) => {
          try {
            let host = '';
            if (tab.url) { try { host = new URL(tab.url).hostname; } catch (e) {} }
            setIcon(tab.id, stateForHost(host, data));
            broadcast(tab.id, stateForHost(host, data));
          } catch (e) {}
        });
      });
    });
  });

  // Broadcast a specific state to a tab (used when popup changes a single site).
  function broadcast(tabId, enabled) {
    try {
      chrome.tabs.sendMessage(tabId, { type: 'WEBDARK_STATE', enabled }, () => {
        // Reading lastError prevents Chrome from reporting an unchecked error
        // for restricted pages or tabs where content.js is not injected.
        void chrome.runtime.lastError;
      });
    } catch (e) {}
  }
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'WEBDARK_BROADCAST') {
      if (msg.tabId !== undefined) broadcast(msg.tabId, msg.enabled);
      else {
        chrome.storage.local.get({ enabled: true, sites: {} }, (data) => {
          chrome.tabs.query({}, (tabs) => tabs.forEach((t) => {
            let host = '';
            try { if (t.url) host = new URL(t.url).hostname; } catch (e) {}
            broadcast(t.id, stateForHost(host, data));
          }));
        });
      }
      sendResponse({ ok: true });
    }
  });

  function restoreAllTabs() {
    chrome.storage.local.get({ enabled: true, sites: {} }, (data) => {
      chrome.tabs.query({}, (tabs) => {
        tabs.forEach((tab) => {
          let host = '';
          try { if (tab.url) host = new URL(tab.url).hostname; } catch (e) {}
          const enabled = stateForHost(host, data);
          setIcon(tab.id, enabled);
          broadcast(tab.id, enabled);
        });
      });
    });
  }

  chrome.runtime.onStartup.addListener(restoreAllTabs);

  chrome.tabs.onActivated.addListener((info) => {
    chrome.tabs.get(info.tabId, (tab) => {
      let host = '';
      if (tab && tab.url) { try { host = new URL(tab.url).hostname; } catch (e) {} }
      chrome.storage.local.get({ enabled: true, sites: {} }, (data) => {
        setIcon(info.tabId, stateForHost(host, data));
      });
    });
  });
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' || changeInfo.url) {
      let host = '';
      if (tab && tab.url) { try { host = new URL(tab.url).hostname; } catch (e) {} }
      chrome.storage.local.get({ enabled: true, sites: {} }, (data) => {
        const enabled = stateForHost(host, data);
        setIcon(tabId, enabled);
        broadcast(tabId, enabled);
      });
    }
  });

  restoreAllTabs();
})();
