// WebDark Controller — single source of truth for configuration persistence.
// No DOM access, no page inspection, no theme decisions.
(function (root) {
  'use strict';

  // Gmail is a known case the generic CSS Adapter cannot render cleanly.
  const DEFAULT_BLACKLIST = { 'mail.google.com': true };
  const DEFAULTS = {
    enabled: true,
    blacklist: DEFAULT_BLACKLIST
  };

  function defaults() {
    return { enabled: true, blacklist: Object.assign({}, DEFAULT_BLACKLIST) };
  }

  function normalize(data) {
    const raw = (data && data.blacklist) || {};
    const blacklist = {};
    Object.keys(raw).forEach((host) => {
      if (raw[host]) blacklist[host] = true;
    });
    return {
      enabled: !data || data.enabled !== false,
      blacklist
    };
  }

  function read(callback) {
    chrome.storage.local.get(Object.assign({}, DEFAULTS), (data) => callback(normalize(data)));
  }

  function write(patch, callback) {
    const normalized = Object.assign({}, patch);
    if (Object.prototype.hasOwnProperty.call(normalized, 'blacklist')) {
      const raw = normalized.blacklist || {};
      const blacklist = {};
      Object.keys(raw).forEach((host) => {
        if (raw[host]) blacklist[host] = true;
      });
      normalized.blacklist = blacklist;
    }
    chrome.storage.local.set(normalized, callback);
  }

  function isBlacklisted(state, host) {
    return !!(state && host && state.blacklist &&
      Object.prototype.hasOwnProperty.call(state.blacklist, host) && state.blacklist[host]);
  }

  // All sites are dark unless globally disabled or explicitly blacklisted.
  function shouldApply(state, host) {
    return !!(state && state.enabled && host && !isBlacklisted(state, host));
  }

  function migrate(callback) {
    chrome.storage.local.get(Object.assign({}, DEFAULTS), (data) => {
      if (!data.blacklist) {
        chrome.storage.local.set({ blacklist: Object.assign({}, DEFAULT_BLACKLIST) }, callback);
      } else callback();
    });
  }

  function reset(callback) {
    write(defaults(), callback);
  }

  function onChange(callback) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local') callback(changes);
    });
  }

  root.WebDarkStorage = {
    defaults,
    normalize,
    read,
    write,
    isBlacklisted,
    shouldApply,
    migrate,
    reset,
    onChange
  };
})(typeof self !== 'undefined' ? self : this);
