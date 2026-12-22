'use strict';
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const storageCode = fs.readFileSync('storage.js', 'utf8');
const backgroundCode = fs.readFileSync('background.js', 'utf8');
const popupCode = fs.readFileSync('popup.js', 'utf8');
const popupHtml = fs.readFileSync('popup.html', 'utf8');

function makeChrome(store, listeners) {
  return {
    storage: {
      local: {
        get(defaults, cb) { cb(Object.assign({}, defaults, store)); },
        set(patch, cb) { Object.assign(store, patch); if (cb) cb(); }
      },
      onChanged: { addListener(fn) { listeners.changes.push(fn); } }
    }
  };
}

function loadStorage(sandbox) {
  vm.runInNewContext(storageCode, sandbox, { filename: 'storage.js' });
  return sandbox.WebDarkStorage;
}

function eq(actual, expected, label) {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected, label);
}

function resetStore(target) {
  Object.keys(target).forEach((key) => delete target[key]);
  return target;
}

// --- storage.js: owns defaults, normalization and persistence ---
let store = {};
const listeners = { changes: [] };
const sandbox = { chrome: makeChrome(store, listeners), Object, console };
const S = loadStorage(sandbox);

let state;
S.read((data) => { state = data; });
eq(state, { enabled: true, blacklist: { 'mail.google.com': true } }, 'defaults');

store.enabled = false;
store.blacklist = { a: true, b: false };
S.read((data) => { state = data; });
eq(state, { enabled: false, blacklist: { a: true } }, 'normalize');

resetStore(store);
S.write({ blacklist: { x: true, y: false }, enabled: true });
eq(store, { blacklist: { x: true }, enabled: true }, 'write normalizes blacklist');

assert.strictEqual(S.shouldApply({ enabled: true, blacklist: {} }, 'a'), true);
assert.strictEqual(S.shouldApply({ enabled: true, blacklist: { a: true } }, 'a'), false);
assert.strictEqual(S.shouldApply({ enabled: false, blacklist: {} }, 'a'), false);
assert.strictEqual(S.shouldApply({ enabled: true, blacklist: {} }, ''), false);
assert.strictEqual(S.isBlacklisted({ blacklist: { a: true } }, 'a'), true);
assert.strictEqual(S.isBlacklisted({ blacklist: { a: true } }, 'b'), false);

resetStore(store);
let setCalls = 0;
const origSet = sandbox.chrome.storage.local.set;
sandbox.chrome.storage.local.set = (patch, cb) => { setCalls += 1; origSet(patch, cb); };
store.blacklist = null;
S.migrate(() => {});
eq(store, { blacklist: { 'mail.google.com': true } }, 'migration ensures blacklist');
assert.strictEqual(setCalls, 1);
S.migrate(() => {});
assert.strictEqual(setCalls, 1, 'second migration is a no-op');
let notified = 0;
S.onChange(() => { notified += 1; });
const changeListener = listeners.changes[listeners.changes.length - 1];
changeListener({}, 'sync');
assert.strictEqual(notified, 0, 'non-local storage changes ignored');
changeListener({}, 'local');
assert.strictEqual(notified, 1, 'local storage changes forwarded');

// --- background.js: no direct storage access, delegates to Controller ---
assert.ok(!backgroundCode.includes('chrome.storage.local.get'), 'background has no direct get');
assert.ok(!backgroundCode.includes('chrome.storage.local.set'), 'background has no direct set');
assert.ok(!backgroundCode.includes('chrome.storage.onChanged.addListener'), 'background delegates change listener');
assert.ok(!backgroundCode.includes('WEBDARK_BROADCAST'), 'no dead broadcast message path');
assert.ok(backgroundCode.startsWith("importScripts('storage.js');"), 'background imports storage module');
assert.ok(!backgroundCode.includes('isSiteEnabled'), 'no whitelist-era API left');

const bgStore = { enabled: true, blacklist: { 'example.com': true } };
const bgListeners = { installed: [], updated: [], activated: [], startup: [], messages: [] };
const sent = [];
const bgSandbox = {
  chrome: {
    runtime: {
      onInstalled: { addListener(fn) { bgListeners.installed.push(fn); } },
      onStartup: { addListener(fn) { bgListeners.startup.push(fn); } },
      onMessage: { addListener(fn) { bgListeners.messages.push(fn); } },
      lastError: null
    },
    storage: makeChrome(bgStore, { changes: [] }).storage,
    tabs: {
      query(q, cb) { cb([{ id: 1, url: 'https://www.workbuddy.cn/' }, { id: 2, url: 'https://example.com/' }]); },
      sendMessage(id, msg, cb) { sent.push({ id, msg }); if (cb) cb(); },
      get(id, cb) { cb({ id, url: 'https://www.workbuddy.cn/' }); },
      onActivated: { addListener(fn) { bgListeners.activated.push(fn); } },
      onUpdated: { addListener(fn) { bgListeners.updated.push(fn); } }
    },
    action: { setIcon() {}, setTitle() {} }
  },
  importScripts(file) {
    assert.strictEqual(file, 'storage.js');
    loadStorage(bgSandbox);
  },
  URL, Object, console
};
vm.runInNewContext(backgroundCode, bgSandbox, { filename: 'background.js' });
bgListeners.installed[0]();
assert.ok(bgStore.blacklist, 'install migration ran through storage module');
bgListeners.updated[0](2, { status: 'complete' }, { id: 2, url: 'https://example.com/' });
assert.ok(sent.some((s) => s.id === 2 && s.msg.enabled === false), 'blacklisted tab broadcast off');
bgListeners.updated[0](1, { status: 'complete' }, { id: 1, url: 'https://www.workbuddy.cn/' });
assert.ok(sent.some((s) => s.id === 1 && s.msg.enabled === true), 'non-blacklisted tab broadcast on');

// --- popup.js: no direct storage access, delegates to Controller ---
assert.ok(!popupCode.includes('chrome.storage.local.get'), 'popup has no direct get');
assert.ok(!popupCode.includes('chrome.storage.local.set'), 'popup has no direct set');
assert.ok(!popupCode.includes('chrome.runtime.sendMessage'), 'popup does not duplicate Controller broadcasts');
assert.ok(popupHtml.indexOf('storage.js') < popupHtml.indexOf('popup.js'), 'storage.js loaded before popup.js');
assert.ok(popupHtml.includes('Site blacklist'), 'popup UI switched to blacklist');

const ids = ['siteHost', 'statusText', 'siteHint', 'siteList', 'emptyMsg', 'exceptionCount',
  'resetBtn', 'globalToggle', 'siteToggle'];
const elements = {};
ids.forEach((id) => {
  elements[id] = { textContent: '', innerHTML: '', checked: false, disabled: false,
    style: {}, listeners: {}, appendChild() {}, addEventListener(type, fn) { this.listeners[type] = fn; } };
});
const popupStore = { enabled: true, blacklist: {} };
const popupWrites = [];
const popupSandbox = {
  console, Object, URL,
  WebDarkStorage: {
    read(cb) { cb({ enabled: popupStore.enabled, blacklist: popupStore.blacklist }); },
    write(patch) { popupWrites.push(patch); },
    isBlacklisted: S.isBlacklisted,
    shouldApply: S.shouldApply,
    defaults: S.defaults,
    reset() { popupWrites.push(S.defaults()); }
  },
  chrome: {
    tabs: { query(q, cb) { cb([{ id: 1, url: 'https://a.test/' }]); } },
    runtime: { sendMessage() {} }
  },
  document: {
    getElementById: (id) => elements[id],
    createElement: () => ({ className: '', textContent: '', title: '', style: {},
      appendChild() {}, addEventListener() {} })
  }
};
vm.runInNewContext(popupCode, popupSandbox, { filename: 'popup.js' });
assert.strictEqual(elements.siteHost.textContent, 'a.test', 'popup initialized via storage module');
assert.strictEqual(elements.siteToggle.checked, true, 'non-blacklisted site toggle is on');
elements.siteToggle.checked = false;
elements.siteToggle.listeners.change();
assert.ok(popupWrites.some((p) => p.blacklist && p.blacklist['a.test']), 'unchecked site added to blacklist');
elements.globalToggle.checked = false;
elements.globalToggle.listeners.change();
assert.ok(popupWrites.some((p) => p.enabled === false), 'popup writes via storage module');

console.log('Step 4 verified');
console.log('  blacklist mode: all sites dark unless excluded; storage is the only config authority');
