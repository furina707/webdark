'use strict';
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
const adapterCode = fs.readFileSync('adapters/chaoxing.js', 'utf8');
const adapterCss = fs.readFileSync('adapters/chaoxing.css', 'utf8');
const darkCss = fs.readFileSync('dark.css', 'utf8');
const engineCode = fs.readFileSync('frame-context.js', 'utf8');
const storageCode = fs.readFileSync('storage.js', 'utf8');
const contentCode = fs.readFileSync('content.js', 'utf8');

const chaoxingEntry = manifest.content_scripts.find((entry) =>
  entry.js.includes('adapters/chaoxing.js'));
assert.ok(chaoxingEntry, 'chaoxing adapter entry exists');
assert.deepStrictEqual(chaoxingEntry.css, ['adapters/chaoxing.css'], 'scoped CSS attached');
assert.ok(adapterCss.includes('data-webdark-light-background="opaque"'), 'opaque rule in adapter CSS');
assert.ok(adapterCss.includes('data-webdark-light-background="translucent"'), 'translucent rule in adapter CSS');
assert.ok(!darkCss.includes('data-webdark-light-background'), 'default CSS stays site-agnostic');
assert.ok(adapterCode.includes('childList: true, subtree: true'), 'only added nodes are observed');
assert.ok(!adapterCode.includes('attributes: true'), 'no attribute observation');

function makeElement(tag, background) {
  const attrs = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    nodeType: 1,
    children: [],
    setAttribute(k, v) { attrs.set(k, v); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); },
    querySelectorAll() { return el.children; },
    appendChild(child) { el.children.push(child); }
  };
  el.styles = { backgroundColor: background };
  return el;
}

const light = makeElement('div', 'rgb(250, 250, 250)');
const dark = makeElement('div', 'rgb(20, 20, 20)');
const saturated = makeElement('div', 'rgb(255, 200, 0)');
const body = makeElement('body', 'rgba(0, 0, 0, 0)');
body.children = [light, dark, saturated];
const root = makeElement('html', 'rgba(0, 0, 0, 0)');

let observers = [];
let rafQueue = [];
let styleReads = 0;
const runtimeListeners = [];
const state = { enabled: true, blacklist: {} };
const sandbox = {
  console, URL, Array, Object, Set, Math,
  MutationObserver: class {
    constructor(cb) { this.cb = cb; this.options = null; observers.push(this); }
    observe(target, options) { this.target = target; this.options = options; }
    disconnect() { this.disconnected = true; }
  },
  document: {
    documentElement: root,
    body,
    readyState: 'complete',
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll() { return body.children; }
  },
  location: Object.assign(new URL('https://i.chaoxing.com/base?t=1797942595574'),
    { ancestorOrigins: [] }),
  window: { addEventListener() {}, removeEventListener() {}, frames: [] },
  chrome: {
    runtime: { getManifest: () => ({ version: '1.0.4' }),
      onMessage: { addListener(fn) { runtimeListeners.push(fn); } } },
    storage: { local: { get: (d, cb) => cb(Object.assign({}, d, state)), set() {} },
      onChanged: { addListener() {} } }
  },
  getComputedStyle(el) { styleReads += 1; return el.styles; },
  requestAnimationFrame(fn) { rafQueue.push(fn); return rafQueue.length; },
  cancelAnimationFrame() { rafQueue = []; },
  setTimeout: () => { throw new Error('no timers'); },
  setInterval: () => { throw new Error('no timers'); }
};
sandbox.self = sandbox;
[adapterCode, storageCode, engineCode, contentCode].forEach((code, i) => {
  vm.runInNewContext(code, sandbox,
    { filename: ['chaoxing.js', 'storage.js', 'frame-context.js', 'content.js'][i] });
});

assert.strictEqual(root.getAttribute('data-webdark'), 'on', 'Chaoxing page enabled');
assert.strictEqual(light.getAttribute('data-webdark-light-background'), 'opaque', 'light block marked');
assert.strictEqual(dark.getAttribute('data-webdark-light-background'), null, 'dark block untouched');
assert.strictEqual(saturated.getAttribute('data-webdark-light-background'), null, 'saturated block untouched');
assert.strictEqual(observers.length, 1, 'one local observer');
assert.deepStrictEqual(JSON.parse(JSON.stringify(observers[0].options)),
  { childList: true, subtree: true }, 'childList only');

// Added nodes are processed once, in a rAF batch.
const added = makeElement('div', 'rgb(245, 245, 245)');
body.children.push(added);
const before = styleReads;
observers[0].cb([{ type: 'childList', addedNodes: [added] }]);
assert.strictEqual(styleReads, before, 'deferred to rAF');
rafQueue.shift()();
assert.strictEqual(added.getAttribute('data-webdark-light-background'), 'opaque', 'added light block marked');

// Disabling clears marks and stops the observer.
state.enabled = false;
runtimeListeners.forEach((fn) => fn({ type: 'WEBDARK_STATE', enabled: false }, {}, () => {}));
assert.strictEqual(root.getAttribute('data-webdark'), null, 'theme removed');
assert.strictEqual(light.getAttribute('data-webdark-light-background'), null, 'marks cleared');
assert.strictEqual(observers[0].disconnected, true, 'observer disconnected');

console.log('Chaoxing adapter verified');
console.log('  light blocks marked, dark/saturated untouched, childList-only observer, cleanup on disable');
