(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const siteHost = $('siteHost');
  const statusText = $('statusText');
  const siteHint = $('siteHint');
  const siteList = $('siteList');
  const emptyMsg = $('emptyMsg');
  const exceptionCount = $('exceptionCount');
  const resetBtn = $('resetBtn');
  const globalToggle = $('globalToggle');
  const siteToggle = $('siteToggle');

  let state = { enabled: true, sites: {} };
  let currentHost = '';

  function save() {
    chrome.storage.local.set({ enabled: state.enabled, sites: state.sites });
    broadcastCurrent();
  }
  function broadcastCurrent() {
    const on = effectiveFor(currentHost);
    try {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tabId = tabs && tabs[0] && tabs[0].id;
        chrome.runtime.sendMessage({ type: 'WEBDARK_BROADCAST', tabId, enabled: on });
      });
    } catch (e) {}
  }
  function effectiveFor(host) {
    return state.enabled &&
      Object.prototype.hasOwnProperty.call(state.sites, host) &&
      !!state.sites[host];
  }
  function renderStatus() {
    statusText.innerHTML = 'Whitelist mode is <strong>' + (state.enabled ? 'ON' : 'OFF') + '</strong>';
    globalToggle.checked = state.enabled;
    if (currentHost) {
      siteHost.textContent = currentHost;
      siteToggle.disabled = !state.enabled;
      siteToggle.checked = effectiveFor(currentHost);
      siteHint.textContent = effectiveFor(currentHost)
        ? 'This site is whitelisted and uses dark mode.'
        : state.enabled
          ? 'This site is not whitelisted. Enable it to use dark mode.'
          : 'Turn WebDark on to manage the whitelist.';
    } else {
      siteHost.textContent = 'No active tab';
      siteToggle.checked = false;
      siteToggle.disabled = true;
      siteHint.textContent = 'This page does not support extension scripts.';
    }
    renderList();
  }
  function renderList() {
    const hosts = Object.keys(state.sites).filter((host) => !!state.sites[host]).sort();
    exceptionCount.textContent = hosts.length ? '(' + hosts.length + ')' : '';
    siteList.innerHTML = '';
    emptyMsg.style.display = hosts.length ? 'none' : 'block';
    hosts.forEach((host) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'host';
      name.textContent = host + ' → ON';
      name.title = host;
      const btn = document.createElement('button');
      btn.className = 'remove';
      btn.textContent = '×';
      btn.title = 'Remove from whitelist';
      btn.addEventListener('click', () => {
        delete state.sites[host];
        save();
        renderStatus();
      });
      li.appendChild(name);
      li.appendChild(btn);
      siteList.appendChild(li);
    });
  }

  chrome.storage.local.get({ enabled: true, sites: {} }, (data) => {
    const storedSites = data.sites || {};
    const whitelist = {};
    Object.keys(storedSites).forEach((host) => {
      if (storedSites[host]) whitelist[host] = true;
    });
    state = { enabled: data.enabled !== false, sites: whitelist };
    if (Object.keys(whitelist).length !== Object.keys(storedSites).length) {
      chrome.storage.local.set({ sites: whitelist });
    }
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs && tabs[0] && tabs[0].url) {
        try { currentHost = new URL(tabs[0].url).hostname; } catch (e) {}
      }
      renderStatus();
    });
  });

  globalToggle.addEventListener('change', () => {
    state.enabled = globalToggle.checked;
    save();
    renderStatus();
  });

  siteToggle.addEventListener('change', () => {
    if (!currentHost || !state.enabled) return;
    if (siteToggle.checked) {
      state.sites[currentHost] = true;
    } else {
      delete state.sites[currentHost];
    }
    save();
    renderStatus();
  });

  resetBtn.addEventListener('click', () => {
    state = { enabled: true, sites: {} };
    save();
    renderStatus();
  });
})();
