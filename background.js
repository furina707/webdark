importScripts('storage.js');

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

  chrome.runtime.onInstalled.addListener(() => {
    WebDarkStorage.migrate(restoreAllTabs);
  });

  WebDarkStorage.onChange(() => {
    WebDarkStorage.read((data) => {
      chrome.tabs.query({}, (tabs) => {
        tabs.forEach((tab) => {
          try {
            let host = '';
            if (tab.url) { try { host = new URL(tab.url).hostname; } catch (e) {} }
            const enabled = WebDarkStorage.shouldApply(data, host);
            setIcon(tab.id, enabled);
            broadcast(tab.id, enabled);
          } catch (e) {}
        });
      });
    });
  });

  // Push the current state to every frame in a tab.
  function broadcast(tabId, enabled) {
    try {
      chrome.tabs.sendMessage(tabId, { type: 'WEBDARK_STATE', enabled }, () => {
        // Reading lastError prevents Chrome from reporting an unchecked error
        // for restricted pages or tabs where content.js is not injected.
        void chrome.runtime.lastError;
      });
    } catch (e) {}
  }

  function restoreAllTabs() {
    WebDarkStorage.read((data) => {
      chrome.tabs.query({}, (tabs) => {
        tabs.forEach((tab) => {
          let host = '';
          try { if (tab.url) host = new URL(tab.url).hostname; } catch (e) {}
          const enabled = WebDarkStorage.shouldApply(data, host);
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
      WebDarkStorage.read((data) => {
        setIcon(info.tabId, WebDarkStorage.shouldApply(data, host));
      });
    });
  });
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' || changeInfo.url) {
      let host = '';
      if (tab && tab.url) { try { host = new URL(tab.url).hostname; } catch (e) {} }
      WebDarkStorage.read((data) => {
        const enabled = WebDarkStorage.shouldApply(data, host);
        setIcon(tabId, enabled);
        broadcast(tabId, enabled);
      });
    }
  });

  restoreAllTabs();
})();
