// WebDark Site Adapter — Chaoxing family and its cloud drive frame.
// Loaded only on matching hosts via manifest.json.
(function () {
  'use strict';
  function isChaoxingHost(host) {
    return host === 'chaoxing.com' || host.endsWith('.chaoxing.com');
  }

  const EMBEDDED_HOSTS = ['pan-yz.cldisk.com'];
  const LIGHT_ATTRIBUTE = 'data-webdark-light-background';
  const MAX_ELEMENTS = 3000;
  const SKIP_TAGS = ['IMG', 'PICTURE', 'VIDEO', 'CANVAS', 'SVG', 'SCRIPT', 'STYLE'];
  let observer = null;
  let frameId = null;
  let pending = new Set();
  let installed = false;

  function mark(element) {
    if (!element || element.nodeType !== 1 || !element.tagName) return;
    if (SKIP_TAGS.includes(element.tagName.toUpperCase())) return;
    element.removeAttribute(LIGHT_ATTRIBUTE);
    const values = getComputedStyle(element).backgroundColor.match(/[\d.]+/g);
    if (!values || values.length < 3) return;
    const red = Number(values[0]);
    const green = Number(values[1]);
    const blue = Number(values[2]);
    const alpha = values.length > 3 ? Number(values[3]) : 1;
    const brightness = (red * 0.2126 + green * 0.7152 + blue * 0.0722) * alpha;
    const saturation = Math.max(red, green, blue) - Math.min(red, green, blue);
    if (brightness >= 110 && !(saturation >= 48 && brightness < 220)) {
      element.setAttribute(LIGHT_ATTRIBUTE, alpha < 0.98 ? 'translucent' : 'opaque');
    }
  }

  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    mark(root);
    const descendants = root.querySelectorAll('*');
    const limit = Math.min(descendants.length, MAX_ELEMENTS);
    for (let i = 0; i < limit; i++) mark(descendants[i]);
  }

  function flush() {
    frameId = null;
    const elements = pending;
    pending = new Set();
    elements.forEach(scan);
  }

  function schedule(element) {
    if (!installed || !element || element.nodeType !== 1) return;
    pending.add(element);
    if (frameId === null) frameId = requestAnimationFrame(flush);
  }

  // P2 adapter: bounded scan once, then only added nodes. No attribute watching.
  function install() {
    if (installed) return;
    installed = true;
    const host = document.body || document.documentElement;
    if (host) {
      const run = () => { if (installed && document.body) scan(document.body); };
      if (document.readyState === 'complete' || document.readyState === 'interactive') run();
      else window.addEventListener('load', run, { once: true });
      observer = new MutationObserver((records) => {
        records.forEach((record) => record.addedNodes.forEach(schedule));
      });
      observer.observe(host, { childList: true, subtree: true });
    }
  }

  function uninstall() {
    if (!installed) return;
    installed = false;
    if (frameId !== null) {
      cancelAnimationFrame(frameId);
      frameId = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    pending.clear();
    document.querySelectorAll('[' + LIGHT_ATTRIBUTE + ']').forEach((element) => {
      element.removeAttribute(LIGHT_ATTRIBUTE);
    });
  }

  const adapter = {
    id: 'chaoxing',
    policyVersion: 1,
    ownerHosts: ['chaoxing.com', '*.chaoxing.com'],
    embeddedHosts: EMBEDDED_HOSTS,
    attribute: null,
    isEmbeddedAllowed(childHost, parentHost) {
      return EMBEDDED_HOSTS.includes(childHost) ||
        (isChaoxingHost(childHost) && isChaoxingHost(parentHost));
    },
    isContext() {
      return false;
    },
    install,
    uninstall
  };

  (self.WebDarkSiteAdapters = self.WebDarkSiteAdapters || []).push(adapter);
})();
