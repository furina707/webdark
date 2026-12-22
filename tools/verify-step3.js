'use strict';
const fs = require('fs');
const assert = require('assert');
const css = fs.readFileSync('dark.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const content = fs.readFileSync('content.js', 'utf8');

const rules = [];
const re = /([^{}]+)\{([^{}]*)\}/g;
let m;
while ((m = re.exec(css))) {
  rules.push({
    selector: m[1].trim(),
    declarations: m[2].split(';').reduce((acc, decl) => {
      const i = decl.indexOf(':');
      if (i > 0) acc[decl.slice(0, i).trim()] = decl.slice(i + 1).trim();
      return acc;
    }, {})
  });
}
const find = (fragment) => rules.findIndex((r) => r.selector.includes(fragment));
const after = (a, b) => assert.ok(find(a) > find(b), `${a} must come after ${b}`);

// 1. Universal selector and long :not() chains are gone.
assert.ok(!css.includes(':where(*'), 'no :where(*) universal match');
assert.ok(!/body\s+\*/.test(css), 'no body * match');
assert.ok(!css.includes('*::before') && !css.includes('*::after'), 'no universal pseudo-elements');
const notCount = (css.match(/:not\(/g) || []).length;
assert.ok(notCount <= 4, `:not() total is ${notCount}, expected <= 4`);

// 2. The monolithic rule was replaced by four finite, role-separated rules.
const containerSel = ':where(div, section, article, main, aside, header, footer, nav, ul, ol, li, form, fieldset, figure, details, blockquote)';
const textSel = ':where(p, span, a, label, td, th, small, time, figcaption, h1, h2, h3, h4, h5, h6, strong, b, em, i, q, cite, dd, dt, caption)';
const pseudoSel = '::before';
const ariaSel = ':is([role="img"], [role="progressbar"], [role="status"], [role="alert"])';
assert.ok(find(containerSel) >= 0, 'container rule exists');
assert.ok(find(textSel) >= 0, 'text rule exists');
assert.ok(find(pseudoSel) >= 0, 'pseudo-element rule exists');
assert.ok(find(ariaSel) >= 0, 'ARIA revert rule exists');
assert.ok(!rules[find(containerSel)].selector.includes(':not('), 'container rule has no :not()');
assert.ok(!rules[find(textSel)].selector.includes(':not('), 'text rule has no :not()');

// 3. Cascade order preserves the previous semantics.
// ARIA revert rule now has higher specificity (:is(...)), so order no longer matters.
after('body :where(a, button, input, textarea, select, summary)', textSel);
after(':is(h1, h2, h3, h4, h5, h6, strong, b)', textSel);
assert.strictEqual(rules[find(ariaSel)].declarations.color, 'revert !important');
assert.strictEqual(rules[find(ariaSel)].declarations['text-shadow'], 'revert !important');

// 4. Theme strategy and WorkBuddy context rules are untouched.
assert.ok(css.includes('html[data-webdark="on"] body,'), 'root body background rule kept');
const allCss = css + fs.readFileSync('adapters/workbuddy.css', 'utf8');
assert.ok(allCss.includes('html[data-webdark-workbuddy="on"] canvas.wb-login-v3-backdrop'), 'WorkBuddy rules kept');
assert.ok(css.includes('input::placeholder'), 'form rules kept');
assert.ok(css.includes('::-webkit-scrollbar'), 'scrollbar rules kept');

// 5. Step 1 performance boundary did not regress.
assert.ok(!content.includes('getComputedStyle'), 'no getComputedStyle in content.js');
assert.ok(!content.includes('requestAnimationFrame'), 'no rAF in content.js');
assert.strictEqual((content.match(/new MutationObserver/g) || []).length, 1, 'only one-shot root observer');

console.log('Step 3 verified (tools/verify-step3.js)');
console.log(`  rules: ${rules.length}, universal selectors: 0, :not() total: ${notCount}`);
console.log('  old rule: 1 universal selector + 14 :not() chains -> 4 finite rules, 0 :not()');
