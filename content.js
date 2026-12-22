(() => {
  'use strict';
  let pendingEnabled = false;
  let rootObserver = null;
  let bridge = null;
  let currentEnabled = false;

  function getAdapters() {
    return (typeof self !== 'undefined' && self.WebDarkSiteAdapters) || [];
  }

  function getEngine() {
    return (typeof self !== 'undefined' && self.WebDarkFrameContext) || null;
  }

  function applyAttributes(root, context, adapters) {
    if (context.enabled) root.setAttribute('data-webdark', 'on');
    else root.removeAttribute('data-webdark');
    adapters.forEach((adapter) => {
      if (!adapter.attribute) return;
      if (context.enabled && context.adapter === adapter.id) {
        root.setAttribute(adapter.attribute, 'on');
      } else {
        root.removeAttribute(adapter.attribute);
      }
    });
  }

  function apply(enabled) {
    currentEnabled = !!enabled;
    const root = document.documentElement;
    if (!root) {
      pendingEnabled = enabled;
      if (!rootObserver) {
        rootObserver = new MutationObserver(() => {
          if (!document.documentElement) return;
          rootObserver.disconnect();
          rootObserver = null;
          apply(pendingEnabled);
        });
        rootObserver.observe(document, { childList: true });
      }
      return;
    }
    const adapters = getAdapters();
    const engine = getEngine();
    const context = engine
      ? engine.resolve(currentEnabled, adapters)
      : { enabled: currentEnabled, parent_site: null, adapter: null, policy_version: 0 };
    if (typeof self !== 'undefined') self.WebDarkThemeContext = context;
    applyAttributes(root, context, adapters);

    if (adapters.length && engine) {
      if (currentEnabled) {
        if (!bridge) bridge = engine.installBridge(adapters, () => apply(currentEnabled));
        bridge.start(context);
      } else if (bridge) {
        bridge.stop();
      }
    }
    adapters.forEach((adapter) => {
      if (typeof adapter.install !== 'function') return;
      if (currentEnabled) adapter.install();
      else if (typeof adapter.uninstall === 'function') adapter.uninstall();
    });
  }

  function isEnabledForHost(data) {
    if (!data.enabled) return false;
    const blacklist = data.blacklist || {};
    const isBlocked = (host) => !!host &&
      Object.prototype.hasOwnProperty.call(blacklist, host) && !!blacklist[host];
    const host = location.hostname;
    if (isBlocked(host)) return false;
    if (location.ancestorOrigins) {
      for (const origin of location.ancestorOrigins) {
        let ancestorHost;
        try { ancestorHost = new URL(origin).hostname; } catch (e) { continue; }
        if (isBlocked(ancestorHost)) return false;
      }
    }
    return true;
  }

  try {
    if (typeof self !== 'undefined' && self.WebDarkStorage) {
      self.WebDarkStorage.read((data) => apply(isEnabledForHost(data)));
      self.WebDarkStorage.onChange(() => {
        self.WebDarkStorage.read((data) => apply(isEnabledForHost(data)));
      });
    } else {
      apply(false);
    }
  } catch (e) {
    apply(false);
  }

  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg && msg.type === 'WEBDARK_STATE') {
        apply(msg.enabled);
        sendResponse({ ok: true });
      }
    });
  } catch (e) {}
})();
