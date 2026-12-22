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

  let state = { enabled: true, blacklist: {} };
  let currentHost = '';

  // State distribution is owned by the Controller: storage.onChanged in
  // background.js broadcasts to every tab. The popup only persists config.
  function save() {
    WebDarkStorage.write({ enabled: state.enabled, blacklist: state.blacklist });
  }
  function isExcluded(host) {
    return WebDarkStorage.isBlacklisted(state, host);
  }
  function effectiveFor(host) {
    return WebDarkStorage.shouldApply(state, host);
  }
  function renderStatus() {
    statusText.innerHTML = 'Blacklist mode is <strong>' + (state.enabled ? 'ON' : 'OFF') + '</strong>';
    globalToggle.checked = state.enabled;
    if (currentHost) {
      siteHost.textContent = currentHost;
      siteToggle.disabled = !state.enabled;
      siteToggle.checked = !isExcluded(currentHost);
      siteHint.textContent = !state.enabled
        ? 'Turn WebDark on to manage the blacklist.'
        : effectiveFor(currentHost)
          ? 'This site uses dark mode. Uncheck to exclude it.'
          : 'This site is excluded and is not affected by WebDark.';
    } else {
      siteHost.textContent = 'No active tab';
      siteToggle.checked = false;
      siteToggle.disabled = true;
      siteHint.textContent = 'This page does not support extension scripts.';
    }
    renderList();
  }
  function renderList() {
    const hosts = Object.keys(state.blacklist).filter((host) => !!state.blacklist[host]).sort();
    exceptionCount.textContent = hosts.length ? '(' + hosts.length + ')' : '';
    siteList.innerHTML = '';
    emptyMsg.style.display = hosts.length ? 'none' : 'block';
    hosts.forEach((host) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'host';
      name.textContent = host + ' → excluded';
      name.title = host;
      const btn = document.createElement('button');
      btn.className = 'remove';
      btn.textContent = '×';
      btn.title = 'Remove from blacklist';
      btn.addEventListener('click', () => {
        delete state.blacklist[host];
        save();
        renderStatus();
      });
      li.appendChild(name);
      li.appendChild(btn);
      siteList.appendChild(li);
    });
  }

  WebDarkStorage.read((data) => {
    state = { enabled: data.enabled, blacklist: data.blacklist };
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
    if (siteToggle.checked) delete state.blacklist[currentHost];
    else state.blacklist[currentHost] = true;
    save();
    renderStatus();
  });

  resetBtn.addEventListener('click', () => {
    state = WebDarkStorage.defaults();
    WebDarkStorage.reset();
    renderStatus();
  });
})();
