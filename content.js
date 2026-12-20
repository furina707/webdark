(() => {
  'use strict';
  const BADGE_ID = 'webdark-version-badge';
  const LIGHT_BACKGROUND_ATTRIBUTE = 'data-webdark-light-background';
  const EMBEDDED_HOST_PARENTS = {
    'pan-yz.cldisk.com': ['i.chaoxing.com']
  };
  let pendingEnabled = false;
  let rootObserver = null;
  let backgroundObserver = null;
  let observingBackgrounds = false;
  let observedBody = null;
  let observedRoot = null;
  let currentEnabled = false;

  function clearDarkBackgrounds() {
    if (backgroundObserver) {
      backgroundObserver.disconnect();
      backgroundObserver = null;
    }
    observingBackgrounds = false;
    observedBody = null;
    observedRoot = null;
    document.querySelectorAll('[' + LIGHT_BACKGROUND_ATTRIBUTE + ']').forEach((element) => {
      element.removeAttribute(LIGHT_BACKGROUND_ATTRIBUTE);
    });
  }

  function updateLightBackground(element) {
    if (!element || !element.tagName) return;
    const tag = element.tagName.toUpperCase();
    if (['IMG', 'PICTURE', 'VIDEO', 'CANVAS', 'SVG', 'SCRIPT', 'STYLE'].includes(tag)) return;

    element.removeAttribute(LIGHT_BACKGROUND_ATTRIBUTE);
    const values = getComputedStyle(element).backgroundColor.match(/[\d.]+/g);
    if (!values || values.length < 3) return;
    const red = Number(values[0]);
    const green = Number(values[1]);
    const blue = Number(values[2]);
    const alpha = values.length > 3 ? Number(values[3]) : 1;
    const brightness = (red * 0.2126 + green * 0.7152 + blue * 0.0722) * alpha;
    const saturation = Math.max(red, green, blue) - Math.min(red, green, blue);
    if (brightness >= 110 && !(saturation >= 48 && brightness < 220)) {
      element.setAttribute(LIGHT_BACKGROUND_ATTRIBUTE, alpha < 0.98 ? 'translucent' : 'opaque');
    }
  }

  function scanLightBackgrounds(root) {
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    updateLightBackground(root);
    root.querySelectorAll('*').forEach(updateLightBackground);
  }

  function updateLightBackgrounds(enabled) {
    if (!enabled) {
      clearDarkBackgrounds();
      return;
    }

    if (!document.body) {
      if (!backgroundObserver && document.documentElement) {
        backgroundObserver = new MutationObserver(() => {
          if (!document.body) return;
          backgroundObserver.disconnect();
          backgroundObserver = null;
          updateLightBackgrounds(true);
        });
        backgroundObserver.observe(document.documentElement, { childList: true });
      }
      return;
    }
    if (observingBackgrounds) return;

    observedBody = document.body;
    observedRoot = document.documentElement;
    scanLightBackgrounds(observedBody);
    backgroundObserver = new MutationObserver((records) => {
      if (document.documentElement !== observedRoot) {
        observedRoot = document.documentElement;
        if (observedRoot && currentEnabled) {
          observedRoot.setAttribute('data-webdark', 'on');
        }
      }
      if (document.body !== observedBody) {
        observedBody = document.body;
        if (observedBody) scanLightBackgrounds(observedBody);
        return;
      }
      records.forEach((record) => {
        if (record.type === 'attributes') {
          if (record.target === observedRoot &&
              record.attributeName === 'data-webdark') {
            if (currentEnabled && observedRoot.getAttribute('data-webdark') !== 'on') {
              observedRoot.setAttribute('data-webdark', 'on');
            }
            return;
          }
          updateLightBackground(record.target);
        } else {
          record.addedNodes.forEach(scanLightBackgrounds);
        }
      });
    });
    backgroundObserver.observe(document, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-webdark'],
      childList: true,
      subtree: true
    });
    observingBackgrounds = true;
  }

  document.addEventListener('load', (event) => {
    const target = event.target;
    if (!observingBackgrounds || !target || target.tagName !== 'LINK' ||
        !target.rel.toLowerCase().split(/\s+/).includes('stylesheet')) return;
    requestAnimationFrame(() => {
      if (observingBackgrounds && document.body) scanLightBackgrounds(document.body);
    });
  }, true);
  window.addEventListener('pageshow', () => {
    if (observingBackgrounds && document.body) scanLightBackgrounds(document.body);
  });

  function updateVersionBadge(enabled) {
    const existing = document.getElementById(BADGE_ID);
    if (existing) existing.remove();
    return;
    if (!enabled) {
      if (existing) existing.remove();
      return;
    }
    const badge = existing || document.createElement('div');
    badge.id = BADGE_ID;
    badge.textContent = 'WebDark v' + chrome.runtime.getManifest().version;
    badge.style.cssText = [
      'position:fixed', 'top:10px', 'right:10px', 'z-index:2147483647',
      'padding:4px 8px', 'border-radius:999px', 'background:#1e1e1e',
      'color:#9dccff', 'border:1px solid #4b6b91', 'font:12px/1.2 sans-serif',
      'letter-spacing:.2px', 'opacity:.85', 'pointer-events:none',
      'user-select:none', 'box-shadow:0 2px 8px rgba(0,0,0,.35)'
    ].join(';');
    if (!existing) (document.body || document.documentElement).appendChild(badge);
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
        rootObserver.observe(document, { childList: true, subtree: true });
      }
      return;
    }
    if (enabled) {
      root.setAttribute('data-webdark', 'on');
      updateLightBackgrounds(true);
      updateVersionBadge(true);
    } else {
      root.removeAttribute('data-webdark');
      updateLightBackgrounds(false);
      updateVersionBadge(false);
    }
  }

  function isEnabledForHost(data) {
    if (!data.enabled) return false;
    const sites = data.sites || {};
    const isWhitelisted = (host) =>
      Object.prototype.hasOwnProperty.call(sites, host) && !!sites[host];
    const isChaoxingHost = (host) =>
      host === 'chaoxing.com' || host.endsWith('.chaoxing.com');
    const host = location.hostname;
    if (isWhitelisted(host)) return true;
    if (location.ancestorOrigins) {
      for (const origin of location.ancestorOrigins) {
        try {
          const ancestorHost = new URL(origin).hostname;
          if (!isWhitelisted(ancestorHost)) continue;
          if (!host || (isChaoxingHost(host) && isChaoxingHost(ancestorHost))) return true;
          if (EMBEDDED_HOST_PARENTS[host]?.includes(ancestorHost)) return true;
        } catch (e) {}
      }
    }
    return false;
  }

  try {
    if (chrome && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get({ enabled: true, sites: {} }, (data) => {
        apply(isEnabledForHost(data));
      });
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        chrome.storage.local.get({ enabled: true, sites: {} }, (data) => {
          apply(isEnabledForHost(data));
        });
      });
    } else {
      apply(false);
    }
  } catch (e) {
    apply(false);
  }

  // React to runtime messages (instant toggle from popup/background).
  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg && msg.type === 'WEBDARK_STATE') {
        apply(msg.enabled);
        sendResponse({ ok: true });
      }
    });
  } catch (e) {}
})();
