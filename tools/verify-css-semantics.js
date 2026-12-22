'use strict';
// Compares the computed winning declarations of dark.css before/after a cleanup.
// Usage: node tools/verify-css-semantics.js tools/baseline-dark.css
const fs = require('fs');
const assert = require('assert');

const PROPS = ['color', 'background-color', 'background-image', 'border-color',
  'box-shadow', 'text-shadow', 'filter', 'opacity', 'border', 'border-radius', 'cursor', 'padding'];

function splitSelectors(str) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '(') depth += 1;
    else if (c === ')') depth -= 1;
    else if (c === ',' && depth === 0) {
      out.push(str.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(str.slice(start).trim());
  return out.filter(Boolean);
}

function parseRules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(clean))) {
    const selectors = splitSelectors(m[1]);
    const declarations = {};
    m[2].split(';').forEach((decl) => {
      const i = decl.indexOf(':');
      if (i <= 0) return;
      const prop = decl.slice(0, i).trim();
      const value = decl.slice(i + 1).trim();
      if (PROPS.includes(prop)) {
        declarations[prop] = { value, important: value.endsWith('!important') };
      }
    });
    rules.push({ selectors, declarations, index: rules.length });
  }
  return rules;
}

function specificity(selector) {
  let str = selector;
  let extra = [0, 0, 0];
  let previous;
  do {
    previous = str;
    str = str.replace(/:(?:is|not)\(([^)]*)\)/g, (_, inner) => {
      const parts = splitSelectors(inner);
      const best = parts.map(specificity)
        .reduce((a, b) => (cmpSpec(b, a) > 0 ? b : a), [0, 0, 0]);
      extra = [extra[0] + best[0], extra[1] + best[1], extra[2] + best[2]];
      return ' ';
    });
  } while (str !== previous);
  str = str.replace(/:where\(([^)]*)\)/g, ' ');
  const ids = (str.match(/#[a-zA-Z0-9_-]+/g) || []).length;
  str = str.replace(/#[a-zA-Z0-9_-]+/g, '');
  const attrs = (str.match(/\[[^\]]+\]/g) || []).length;
  str = str.replace(/\[[^\]]+\]/g, '');
  const classes = (str.match(/\.[a-zA-Z0-9_-]+/g) || []).length;
  str = str.replace(/\.[a-zA-Z0-9_-]+/g, '');
  const pseudoElements = (str.match(/::[a-zA-Z-]+/g) || []).length;
  const pseudoClasses = (str.match(/:(?!:)[a-zA-Z-]+/g) || []).length;
  str = str.replace(/::?[a-zA-Z-]+(\([^)]*\))?/g, '');
  const tags = (str.match(/\b[a-zA-Z][a-zA-Z0-9_-]*\b/g) || []).length;
  return [ids + extra[0], attrs + classes + pseudoClasses + extra[1],
    tags + pseudoElements + extra[2]];
}

function cmpSpec(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

function matchSimple(simple, el) {
  let s = simple.trim().replace(/^html\[data-webdark="on"\]\s*/, '');
  // All matrix samples live inside body; an explicit `body` ancestor is implicit.
  s = s.replace(/^body\s+(?=\S)/, '');
  if (!s) return false;
  if (s.includes('>')) {
    const parts = s.split('>').map((p) => p.trim());
    const parent = parts[parts.length - 2];
    const group = parent && parent.match(/:(?:is|where)\(([^)]*)\)/);
    const parentMatches = group
      ? group[1].split(',').map((o) => o.trim()).includes(el.parentTag)
      : el.parentTag === parent;
    return matchSimple(parts[parts.length - 1], el) && parentMatches;
  }
  if (s.includes('::')) {
    const [base, pseudo] = s.split('::');
    if (el.pseudo !== '::' + pseudo) return false;
    s = base.trim();
  } else if (el.pseudo) {
    return false;
  }
  const baseEl = el.pseudo ? Object.assign({}, el, { pseudo: null }) : el;
  // :not(...)
  const not = s.match(/:not\(([^)]*)\)/);
  if (not) {
    s = s.replace(/:not\(([^)]*)\)/, '');
    if (matchSimple(not[1], baseEl)) return false;
  }
  // :is(...) / :where(...)
  const group = s.match(/:(?:is|where)\(([^)]*)\)/);
  if (group) {
    const options = group[1].split(',').map((o) => o.trim());
    const matched = options.some((o) => matchSimple(o, baseEl));
    if (!matched) return false;
    s = s.replace(/:(?:is|where)\(([^)]*)\)/g, '');
  }
  if (s.includes(':visited') && el.state !== 'visited') return false;
  if (s.includes(':nth-child(even)') && !el.nthEven) return false;
  // remove structural pseudo-classes that don't change matching for our matrix
  s = s.replace(/:(?:hover|focus|visited|nth-child\([^)]*\))/g, '');
  // attributes
  const attrs = s.match(/\[[^\]]+\]/g) || [];
  attrs.forEach((attr) => {
    const content = attr.slice(1, -1);
    if (content.includes('class*=')) {
      const want = content.split('class*=')[1].replace(/["']/g, '');
      if (!(el.classes || []).some((c) => c.includes(want))) s = 'NO_MATCH';
      return;
    }
    const [name, rawValue] = content.split('=');
    const value = rawValue ? rawValue.replace(/["']/g, '') : null;
    const actual = el.attrs ? el.attrs[name] : undefined;
    if (actual === undefined || (value && actual !== value)) s = 'NO_MATCH';
  });
  if (s === 'NO_MATCH') return false;
  s = s.replace(/\[[^\]]+\]/g, '');
  // classes
  const classes = s.match(/\.[a-zA-Z0-9_-]+/g) || [];
  classes.forEach((c) => {
    if (!(el.classes || []).includes(c.slice(1))) s = 'NO_MATCH';
  });
  if (s === 'NO_MATCH') return false;
  s = s.replace(/\.[a-zA-Z0-9_-]+/g, '');
  // ids
  const ids = s.match(/#[a-zA-Z0-9_-]+/g) || [];
  ids.forEach((id) => {
    if (el.id !== id.slice(1)) s = 'NO_MATCH';
  });
  if (s === 'NO_MATCH') return false;
  s = s.replace(/#[a-zA-Z0-9_-]+/g, '');
  // tag
  s = s.trim();
  if (s && s !== 'html' && s !== '*') {
    if (s !== el.tag) return false;
  }
  return true;
}

function matchRule(selector, el) {
  return splitSelectors(selector).some((part) => {
    const p = part.trim();
    if (p.includes('html[data-webdark="on"]') && !el.enabled) return false;
    if (el.pseudo && !p.includes('::')) return false;
    if (p.includes('::') && p.split('::')[0].trim() === '') {
      return p.includes(el.pseudo);
    }
    return matchSimple(p, el);
  });
}

function compute(cssRules, el) {
  const winners = {};
  cssRules.forEach((rule) => {
    if (!rule.selectors.some((sel) => matchRule(sel, el))) return;
    const specs = rule.selectors.filter((sel) => matchRule(sel, el)).map(specificity);
    const spec = specs.reduce((best, cur) => (cmpSpec(cur, best) > 0 ? cur : best), [0, 0, 0]);
    Object.keys(rule.declarations).forEach((prop) => {
      const decl = rule.declarations[prop];
      const current = winners[prop];
      if (!current || (decl.important && !current.important) ||
          (decl.important === current.important &&
            (cmpSpec(spec, current.spec) > 0 ||
              (cmpSpec(spec, current.spec) === 0 && rule.index > current.index)))) {
        winners[prop] = { value: decl.value, important: decl.important, spec };
      }
    });
  });
  return PROPS.reduce((acc, prop) => {
    if (winners[prop]) acc[prop] = winners[prop].value;
    return acc;
  }, {});
}

const SAMPLE_TAGS = ['div', 'section', 'article', 'main', 'aside', 'header', 'footer', 'nav',
  'ul', 'ol', 'li', 'form', 'fieldset', 'figure', 'details', 'blockquote',
  'p', 'span', 'a', 'label', 'td', 'th', 'small', 'time', 'figcaption',
  'h1', 'h2', 'strong', 'b', 'em', 'i', 'q', 'cite', 'dd', 'dt', 'caption',
  'button', 'textarea', 'select', 'summary', 'img', 'picture', 'canvas', 'video',
  'svg', 'code', 'pre', 'hr', 'table', 'tr'];
const SAMPLE_ROLES = ['img', 'progressbar', 'status', 'alert', 'button', 'dialog', 'banner', 'navigation'];

function buildSamples() {
  const samples = [];
  SAMPLE_TAGS.forEach((tag) => {
    samples.push({ tag, enabled: true, pseudo: null, parentTag: 'main', classes: [], attrs: {} });
    if (['div', 'li', 'section'].includes(tag)) {
      samples.push({ tag, enabled: true, pseudo: '::before', parentTag: 'main', classes: [], attrs: {} });
      samples.push({ tag, enabled: true, pseudo: '::after', parentTag: 'main', classes: [], attrs: {} });
    }
  });
  SAMPLE_ROLES.forEach((role) => {
    samples.push({ tag: 'div', enabled: true, pseudo: null, parentTag: 'main',
      classes: [], attrs: { role } });
  });
  ['card', 'panel', 'muted', 'meta', 'button'].forEach((cls) => {
    samples.push({ tag: 'div', enabled: true, pseudo: null, parentTag: 'main',
      classes: [cls], attrs: {} });
  });
  ['root', 'app'].forEach((id) => {
    samples.push({ tag: 'div', enabled: true, pseudo: null, parentTag: 'body',
      classes: [], attrs: {}, id });
  });
  ['text', 'checkbox', 'button', 'submit', 'reset'].forEach((type) => {
    samples.push({ tag: 'input', enabled: true, pseudo: null, parentTag: 'form',
      classes: [], attrs: { type } });
  });
  ['input', 'textarea'].forEach((tag) => {
    samples.push({ tag, enabled: true, pseudo: '::placeholder', parentTag: 'form',
      classes: [], attrs: {} });
  });
  samples.push({ tag: 'a', enabled: true, pseudo: null, parentTag: 'main',
    classes: [], attrs: {}, state: 'visited' });
  samples.push({ tag: 'tr', enabled: true, pseudo: null, parentTag: 'tbody',
    classes: [], attrs: {}, nthEven: true });
  samples.push({ tag: 'html', enabled: true, pseudo: '::selection', parentTag: null, classes: [], attrs: {} });
  samples.push({ tag: 'html', enabled: true, pseudo: '::-webkit-scrollbar', parentTag: null, classes: [], attrs: {} });
  samples.push({ tag: 'html', enabled: true, pseudo: '::-webkit-scrollbar-track', parentTag: null, classes: [], attrs: {} });
  samples.push({ tag: 'html', enabled: true, pseudo: '::-webkit-scrollbar-thumb', parentTag: null, classes: [], attrs: {} });
  return samples;
}

function snapshot(filePath) {
  const css = fs.readFileSync(filePath, 'utf8');
  const rules = parseRules(css);
  const out = {};
  buildSamples().forEach((el, i) => {
    out[`${i}:${el.tag}:${el.pseudo || ''}:${el.attrs.role || ''}:${(el.classes || []).join('.')}`] =
      compute(rules, el);
  });
  return out;
}

const current = snapshot('dark.css');
if (process.argv[2]) {
  const baseline = snapshot(process.argv[2]);
  assert.deepStrictEqual(current, baseline, 'computed theme declarations changed');
  console.log('CSS semantics unchanged vs ' + process.argv[2] +
    ` (${Object.keys(current).length} sample elements × ${PROPS.length} properties)`);
} else {
  console.log(`Parsed ${Object.keys(current).length} sample outcomes from dark.css`);
}
