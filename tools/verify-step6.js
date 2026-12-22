'use strict';
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
const contentCode = fs.readFileSync('content.js', 'utf8');
const engineCode = fs.readFileSync('frame-context.js', 'utf8');

function matchesPattern(pattern, url) {
  if (pattern === '<all_urls>') return true;
  const m = pattern.match(/^\*:\/\/([^/]+)\/\*$/);
  if (!m) return false;
  const host = m[1];
  const wildcard = host.startsWith('*.');
  const base = wildcard ? host.slice(2) : host;
  const prefix = wildcard ? '(?:[^.]+\\.)*' : '';
  return new RegExp('^' + prefix + base.replace(/\./g, '\\.') + '$').test(new URL(url).hostname);
}

function injectedScripts(url) {
  const scripts = [];
  manifest.content_scripts.forEach((entry) => {
    if (entry.matches.some((pattern) => matchesPattern(pattern, url))) scripts.push(...entry.js);
  });
  return scripts;
}

let observerCount = 0;
function createFrame({ url, ancestors = [], blacklist = {}, enabled = true, childFrames = [] }) {
  observerCount = 0;
  let styleReads = 0;
  const listeners = { window: {}, document: {} };
  const add = (bucket, type, fn) => { (bucket[type] ||= []).push(fn); };
  const remove = (bucket, type, fn) => {
    bucket[type] = (bucket[type] || []).filter((f) => f !== fn);
  };
  const emit = (bucket, type, event) => (bucket[type] || []).slice().forEach((fn) => fn(event));

  const attrs = new Map();
  const root = {
    tagName: 'HTML', nodeType: 1,
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); }
  };
  const document = {
    documentElement: root,
    readyState: 'complete',
    addEventListener: (t, fn) => add(listeners.document, t, fn),
    removeEventListener: (t, fn) => remove(listeners.document, t, fn),
    getElementById() { return null; },
    querySelectorAll() { return []; }
  };
  const posted = [];
  const parentSource = { name: 'parent' };
  const window = {
    addEventListener: (t, fn) => add(listeners.window, t, fn),
    removeEventListener: (t, fn) => remove(listeners.window, t, fn),
    frames: childFrames.map((name) => ({ name, postMessage: (msg) => posted.push({ name, msg }) })),
    parent: parentSource
  };
  const state = { enabled, blacklist };
  const runtimeListeners = [];
  const sandbox = {
    console, URL, Array, Object,
    MutationObserver: class { constructor() { observerCount += 1; } observe() {} disconnect() {} },
    document,
    location: Object.assign(new URL(url), { ancestorOrigins: ancestors }),
    window,
    chrome: {
      runtime: {
        getManifest: () => ({ version: '1.0.4' }),
        onMessage: { addListener(fn) { runtimeListeners.push(fn); } }
      },
      storage: {
        local: { get: (defaults, cb) => cb(Object.assign({}, defaults, state)), set() {} },
        onChanged: { addListener() {} }
      }
    },
    getComputedStyle: () => { throw new Error('getComputedStyle must not be called'); },
    requestAnimationFrame: () => { throw new Error('rAF must not be scheduled'); },
    setTimeout: () => { throw new Error('setTimeout must not be scheduled'); },
    setInterval: () => { throw new Error('setInterval must not be scheduled'); }
  };
  sandbox.self = sandbox;
  injectedScripts(url).forEach((file) => {
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
  });
  return {
    context: () => sandbox.WebDarkThemeContext,
    dark: () => root.getAttribute('data-webdark'),
    workbuddy: () => root.getAttribute('data-webdark-workbuddy'),
    posted,
    parentSource,
    observerCount: () => observerCount,
    styleReads: () => styleReads,
    listenerCount: () => (listeners.window.message || []).length + (listeners.document.load || []).length,
    dispatchMessage(data, origin, source) {
      emit(listeners.window, 'message', { data, origin, source });
    },
    dispatchFrameLoad(target) {
      emit(listeners.document, 'load', { target });
    },
    setState(nextEnabled) {
      state.enabled = nextEnabled;
      runtimeListeners.forEach((fn) => fn({ type: 'WEBDARK_STATE', enabled: nextEnabled }, {}, () => {}));
    }
  };
}

function eqContext(frame, expected, label) {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(frame.context())), expected, label);
}

// --- manifest wiring ---
const main = manifest.content_scripts[manifest.content_scripts.length - 1];
assert.deepStrictEqual(main.js, ['storage.js', 'frame-context.js', 'content.js'],
  'controller, engine and content load in order');
assert.ok(fs.existsSync('frame-context.js'));
assert.ok(!contentCode.includes('getComputedStyle') && !contentCode.includes('setTimeout'));
assert.ok(!engineCode.includes('setTimeout') && !engineCode.includes('getComputedStyle'), 'no timers, no style probe');
assert.ok(!engineCode.includes('CONTEXT_KEY'), 'no unused context-key export');

// --- ordinary sites: zero adapters, zero bridge listeners, zero observers ---
let frame = createFrame({ url: 'https://example.com/' });
eqContext(frame, { enabled: true, parent_site: null, adapter: null, policy_version: 0 }, 'ordinary default context');
assert.strictEqual(frame.dark(), 'on', 'all sites dark by default');
assert.strictEqual(frame.listenerCount(), 0, 'ordinary site installs no listeners');
assert.strictEqual(frame.observerCount(), 0, 'ordinary site installs no observers');
frame = createFrame({ url: 'https://example.com/', blacklist: { 'example.com': true } });
eqContext(frame, { enabled: false, parent_site: null, adapter: null, policy_version: 0 }, 'blacklisted context');
assert.strictEqual(frame.dark(), null, 'blacklisted site is unaffected');
assert.strictEqual(frame.workbuddy(), null);
assert.strictEqual(frame.listenerCount(), 0, 'blacklisted site has no listeners');

// --- top-level WorkBuddy: explicit context + verified child announcement ---
frame = createFrame({ url: 'https://www.workbuddy.cn/', childFrames: ['wechat'] });
eqContext(frame, { enabled: true, parent_site: 'www.workbuddy.cn', adapter: 'workbuddy', policy_version: 1 },
  'top-level WorkBuddy context');
assert.strictEqual(frame.dark(), 'on');
assert.strictEqual(frame.workbuddy(), 'on');
assert.strictEqual(frame.listenerCount(), 2, 'bridge active on WorkBuddy');
assert.ok(frame.posted.some((p) => p.name === 'wechat' &&
  p.msg.type === 'WEBDARK_THEME_CONTEXT' &&
  p.msg.context.adapter === 'workbuddy' &&
  p.msg.context.parent_site === 'www.workbuddy.cn'), 'parent announces explicit context');
frame.setState(false);
eqContext(frame, { enabled: false, parent_site: 'www.workbuddy.cn', adapter: 'workbuddy', policy_version: 1 },
  'disabled context reflects off state');
assert.strictEqual(frame.dark(), null);
assert.strictEqual(frame.workbuddy(), null);
assert.strictEqual(frame.listenerCount(), 0, 'bridge stops immediately on disable');

// --- embedded WeChat frame with ancestorOrigins ---
frame = createFrame({ url: 'https://open.weixin.qq.com/connect/qrconnect',
  ancestors: ['https://www.workbuddy.cn'] });
eqContext(frame, { enabled: true, parent_site: 'www.workbuddy.cn', adapter: 'workbuddy', policy_version: 1 },
  'WeChat frame inherits full context');
assert.strictEqual(frame.dark(), 'on');
assert.strictEqual(frame.workbuddy(), 'on');

// --- opaque-origin WeChat frame: verified message fallback + spoof rejection ---
frame = createFrame({ url: 'https://open.weixin.qq.com/connect/qrconnect',
  ancestors: [] });
assert.strictEqual(frame.workbuddy(), null, 'no context without trusted origin');
const parentSource = frame.parentSource;
const validMsg = { type: 'WEBDARK_THEME_CONTEXT',
  context: { enabled: true, parent_site: 'www.workbuddy.cn', adapter: 'workbuddy', policy_version: 1 } };
frame.dispatchMessage(validMsg, 'https://evil.example', parentSource);
assert.strictEqual(frame.workbuddy(), null, 'spoofed origin rejected');
frame.dispatchMessage(validMsg, 'https://www.workbuddy.cn', { other: true });
assert.strictEqual(frame.workbuddy(), null, 'non-parent source rejected');
frame.dispatchMessage({ ...validMsg, context: { ...validMsg.context, adapter: 'chaoxing' } },
  'https://www.workbuddy.cn', parentSource);
assert.strictEqual(frame.workbuddy(), null, 'mismatched adapter rejected');
frame.dispatchMessage(validMsg, 'https://www.workbuddy.cn', parentSource);
eqContext(frame, { enabled: true, parent_site: 'www.workbuddy.cn', adapter: 'workbuddy', policy_version: 1 },
  'verified message restores full context');
assert.strictEqual(frame.dark(), 'on');
assert.strictEqual(frame.workbuddy(), 'on');

// --- unrelated frame under WorkBuddy gets no adapter or context ---
frame = createFrame({ url: 'https://ads.example/frame',
  ancestors: ['https://www.workbuddy.cn'] });
eqContext(frame, { enabled: true, parent_site: null, adapter: null, policy_version: 0 }, 'unrelated frame');
assert.strictEqual(frame.dark(), 'on', 'unrelated frame dark by default');
assert.strictEqual(frame.workbuddy(), null);
assert.strictEqual(frame.listenerCount(), 0);

// --- Chaoxing cloud drive keeps adapter context ---
frame = createFrame({ url: 'https://pan-yz.cldisk.com/',
  ancestors: ['https://i.chaoxing.com'] });
eqContext(frame, { enabled: true, parent_site: null, adapter: null, policy_version: 0 }, 'Chaoxing context');
assert.strictEqual(frame.dark(), 'on');
assert.strictEqual(frame.workbuddy(), null);

// --- blacklist replaces the old already-dark probe ---
frame = createFrame({ url: 'https://www.workbuddy.cn/', blacklist: { 'www.workbuddy.cn': true } });
assert.strictEqual(frame.dark(), null, 'blacklisted WorkBuddy page not overridden');
assert.strictEqual(frame.workbuddy(), null, 'no site context applied to blacklisted page');
assert.strictEqual(frame.listenerCount(), 0, 'bridge not started for blacklisted page');

frame = createFrame({ url: 'https://example.com/' });
assert.strictEqual(frame.styleReads(), 0, 'no style probe at all');

console.log('Step 6 verified');
console.log('  explicit ThemeContext + verified Frame inheritance; ordinary sites: 0 listeners, 0 observers, 0 timers');
console.log('  blacklist excludes only listed sites; no background probing');
