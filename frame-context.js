// WebDark Theme Engine — explicit Frame context and verified inheritance.
// No DOM access, no scanning, no polling, no timers.
(function (root) {
  'use strict';

  const MESSAGE_TYPE = 'WEBDARK_THEME_CONTEXT';

  function ancestorHosts() {
    if (!location.ancestorOrigins) return [];
    const hosts = [];
    for (const origin of location.ancestorOrigins) {
      try {
        const host = new URL(origin).hostname;
        if (host) hosts.push(host);
      } catch (e) {}
    }
    return hosts;
  }

  function matchesOwner(host, ownerHost) {
    if (!host || !ownerHost) return false;
    if (ownerHost.startsWith('*.')) {
      const base = ownerHost.slice(1);
      return host === base.slice(1) || host.endsWith(base);
    }
    return host === ownerHost;
  }

  function isEmbeddedAllowed(adapter, childHost, parentHost) {
    if (!adapter.ownerHosts.some((owner) => matchesOwner(parentHost, owner))) return false;
    if (typeof adapter.isEmbeddedAllowed === 'function') {
      return adapter.isEmbeddedAllowed(childHost, parentHost);
    }
    return (adapter.embeddedHosts || []).includes(childHost);
  }

  function findContextAdapter(adapters, host, ancestors) {
    for (const adapter of adapters) {
      if (typeof adapter.isContext !== 'function') continue;
      if (adapter.isContext()) return adapter;
      // Verified parent message fallback when ancestorOrigins is unavailable.
      if (adapter.inheritedFrom && !ancestors.length &&
          (adapter.embeddedHosts || []).includes(host)) return adapter;
    }
    return null;
  }

  function resolve(enabled, adapters) {
    const host = location.hostname;
    const ancestors = ancestorHosts();
    const adapter = findContextAdapter(adapters, host, ancestors);
    const parentSite = adapter
      ? (adapter.inheritedFrom ||
         adapter.ownerHosts.find((owner) => matchesOwner(host, owner)) ||
         ancestors.find((ancestor) =>
           adapter.ownerHosts.some((owner) => matchesOwner(ancestor, owner))) ||
         null)
      : null;
    return {
      enabled: !!enabled,
      parent_site: parentSite,
      adapter: adapter ? adapter.id : null,
      policy_version: adapter ? (adapter.policyVersion || 1) : 0
    };
  }

  function verifyMessage(event, adapters) {
    if (!event || !event.data || event.data.type !== MESSAGE_TYPE) return null;
    if (window.parent && event.source !== window.parent) return null;
    let parentHost = '';
    try { parentHost = new URL(event.origin).hostname; } catch (e) { return null; }
    const incoming = event.data.context || {};
    const adapter = adapters.find((candidate) =>
      candidate.id === incoming.adapter &&
      isEmbeddedAllowed(candidate, location.hostname, parentHost));
    if (!adapter) return null;
    return { adapter, parentHost };
  }

  function installBridge(adapters, onVerifiedContext) {
    let installed = false;
    let lastAnnounced = null;
    let currentContext = null;

    function announce(context) {
      const key = [context.enabled, context.parent_site, context.adapter, context.policy_version].join('|');
      if (key === lastAnnounced) return;
      lastAnnounced = key;
      const message = { type: MESSAGE_TYPE, context };
      try {
        for (let i = 0; i < window.frames.length; i++) {
          window.frames[i].postMessage(message, '*');
        }
      } catch (e) {}
    }

    function onMessage(event) {
      const verified = verifyMessage(event, adapters);
      if (!verified) return;
      verified.adapter.inheritedFrom = verified.parentHost;
      onVerifiedContext();
    }

    function onFrameLoad(event) {
      if (event && event.target && event.target.tagName === 'IFRAME') {
        lastAnnounced = null;
        if (currentContext) announce(currentContext);
      }
    }

    return {
      start(context) {
        currentContext = context;
        if (!installed) {
          window.addEventListener('message', onMessage);
          document.addEventListener('load', onFrameLoad, true);
          installed = true;
        }
        announce(context);
      },
      stop() {
        if (installed) {
          window.removeEventListener('message', onMessage);
          document.removeEventListener('load', onFrameLoad, true);
          installed = false;
        }
        lastAnnounced = null;
        currentContext = null;
      }
    };
  }

  root.WebDarkFrameContext = {
    MESSAGE_TYPE,
    ancestorHosts,
    matchesOwner,
    isEmbeddedAllowed,
    resolve,
    verifyMessage,
    installBridge
  };
})(typeof self !== 'undefined' ? self : this);
