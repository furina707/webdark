'use strict';
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
const contentCode = fs.readFileSync('content.js', 'utf8');
const darkCss = fs.readFileSync('dark.css', 'utf8');
const workbuddyCss = fs.readFileSync('adapters/workbuddy.css', 'utf8');

function matchesPattern(pattern, url) {
  if (pattern === '<all_urls>') return true;
  const m = pattern.match(/^\*:\/\/([^/]+)\/\*$/);
  if (!m) return false;
  const host = m[1];
  const wildcard = host.startsWith('*.');
  const base = wildcard ? host.slice(2) : host;
  const prefix = wildcard ? '(?:[^.]+\\.)*' : '';
  const re = new RegExp('^' + prefix + base.replace(/\./g, '\\.') + '$');
  return re.test(new URL(url).hostname);
}

function injectedScripts(url) {
  const scripts = [];
  manifest.content_scripts.forEach((entry) => {
    if (entry.matches.some((pattern) => matchesPattern(pattern, url))) {
      scripts.push(...entry.js);
    }
  });
  return scripts;
}

// --- manifest: adapters load only on matching hosts, before content.js ---
const entries = manifest.content_scripts;
const main = entries[entries.length - 1];
assert.deepStrictEqual(main.matches, ['<all_urls>'], 'main entry covers all urls');
assert.deepStrictEqual(main.js, ['storage.js', 'frame-context.js', 'content.js'], 'main js is controller + engine + content');
assert.deepStrictEqual(main.css, ['dark.css'], 'main css is dark.css only');
assert.ok(entries.length === 3, 'two site adapter entries + one main entry');
entries.forEach((entry) => {
  assert.strictEqual(entry.run_at, 'document_start');
  assert.strictEqual(entry.all_frames, true);
  [...(entry.js || []), ...(entry.css || [])].forEach((file) => assert.ok(fs.existsSync(file), `${file} exists`));
});
assert.ok(entries[0].js.includes('adapters/workbuddy.js'), 'workbuddy adapter registered first');
assert.ok(entries[0].css.includes('adapters/workbuddy.css'), 'workbuddy css scoped to adapter');

// --- separation of CSS Adapter and Site Adapter ---
assert.ok(!darkCss.includes('data-webdark-workbuddy'), 'default CSS has no site-specific selectors');
assert.ok(workbuddyCss.includes('html[data-webdark-workbuddy="on"]'), 'WorkBuddy CSS lives in Site Adapter');

// --- content.js: generic, zero hostnames, zero dynamic work ---
assert.ok(!/workbuddy|chaoxing|weixin|cldisk/i.test(contentCode), 'content.js has no site hostnames');
assert.ok(!contentCode.includes('getComputedStyle'), 'no getComputedStyle');
assert.ok(!contentCode.includes('requestAnimationFrame'), 'no rAF');
assert.ok(!contentCode.includes('setTimeout') && !contentCode.includes('setInterval'), 'no timers');
assert.strictEqual((contentCode.match(/new MutationObserver/g) || []).length, 1, 'one-shot root observer only');

// --- runtime simulation using exactly the scripts the manifest injects ---
function runFrame({ url, ancestors = [], blacklist = {}, enabled = true }) {
  let observers = 0;
  const attrs = new Map();
  const root = { tagName: 'HTML', nodeType: 1, setAttribute(k, v) { attrs.set(k, v); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); }, removeAttribute(k) { attrs.delete(k); } };
  const document = { documentElement: root, addEventListener() {}, removeEventListener() {},
    getElementById() { return null; }, querySelectorAll() { return []; } };
  const sandbox = {
    console, URL, Array, Object,
    self: {},
    MutationObserver: class { observe() {} disconnect() {} },
    document,
    location: Object.assign(new URL(url), { ancestorOrigins: ancestors }),
    window: { addEventListener() {}, removeEventListener() {}, frames: [] },
    chrome: {
      runtime: { getManifest: () => ({ version: '1.0.4' }), onMessage: { addListener() {} } },
      storage: {
        local: { get: (d, cb) => cb({ enabled, blacklist }), set() {} },
        onChanged: { addListener() {} }
      }
    },
    getComputedStyle: () => ({ backgroundColor: 'rgb(255, 255, 255)' }),
    requestAnimationFrame: () => { throw new Error('rAF must not be scheduled'); }
  };
  sandbox.self = sandbox;
  const scripts = injectedScripts(url);
  scripts.forEach((file) => {
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
  });
  observers = (sandbox.WebDarkSiteAdapters || []).length;
  return {
    injected: scripts,
    adapters: observers,
    dark: root.getAttribute('data-webdark'),
    workbuddy: root.getAttribute('data-webdark-workbuddy')
  };
}

let frame = runFrame({ url: 'https://www.workbuddy.cn/' });
assert.deepStrictEqual(frame.injected, ['adapters/workbuddy.js', 'storage.js', 'frame-context.js', 'content.js']);
assert.strictEqual(frame.dark, 'on');
assert.strictEqual(frame.workbuddy, 'on');

frame = runFrame({ url: 'https://open.weixin.qq.com/connect/qrconnect',
  ancestors: ['https://www.workbuddy.cn'] });
assert.deepStrictEqual(frame.injected, ['adapters/workbuddy.js', 'storage.js', 'frame-context.js', 'content.js']);
assert.strictEqual(frame.dark, 'on');
assert.strictEqual(frame.workbuddy, 'on', 'WeChat frame inherits WorkBuddy context');

frame = runFrame({ url: 'https://open.weixin.qq.com/connect/qrconnect',
  ancestors: ['https://example.com'] });
assert.strictEqual(frame.dark, 'on', 'all sites dark by default');
assert.strictEqual(frame.workbuddy, null, 'unrelated parent cannot grant WorkBuddy context');

frame = runFrame({ url: 'https://open.weixin.qq.com/connect/qrconnect',
  ancestors: ['https://www.workbuddy.cn'], blacklist: { 'www.workbuddy.cn': true } });
assert.strictEqual(frame.dark, null, 'blacklisted ancestor excludes the whole tab');
assert.strictEqual(frame.workbuddy, null);

frame = runFrame({ url: 'https://ads.example/frame',
  ancestors: ['https://www.workbuddy.cn'] });
assert.deepStrictEqual(frame.injected, ['storage.js', 'frame-context.js', 'content.js'], 'unrelated frame gets no adapter');
assert.strictEqual(frame.dark, 'on', 'unrelated frame is enabled by default');
assert.strictEqual(frame.workbuddy, null, 'unrelated frame gets no WorkBuddy context');

frame = runFrame({ url: 'https://pan-yz.cldisk.com/',
  ancestors: ['https://i.chaoxing.com'] });
assert.deepStrictEqual(frame.injected, ['adapters/chaoxing.js', 'storage.js', 'frame-context.js', 'content.js']);
assert.strictEqual(frame.dark, 'on', 'Chaoxing cloud drive enabled by default');
assert.strictEqual(frame.workbuddy, null);

frame = runFrame({ url: 'https://example.com/' });
assert.deepStrictEqual(frame.injected, ['storage.js', 'frame-context.js', 'content.js'], 'ordinary site gets no adapter');
assert.strictEqual(frame.adapters, 0);
assert.strictEqual(frame.dark, 'on', 'ordinary site dark by default');
frame = runFrame({ url: 'https://example.com/', blacklist: { 'example.com': true } });
assert.strictEqual(frame.dark, null, 'blacklisted site is unaffected');
frame = runFrame({ url: 'https://www.workbuddy.cn/', enabled: false });
assert.strictEqual(frame.dark, null);
assert.strictEqual(frame.workbuddy, null);

console.log('Step 5 verified');
console.log('  content.js has 0 site hostnames; adapters load only on matching hosts; ordinary sites run 0 adapters');
