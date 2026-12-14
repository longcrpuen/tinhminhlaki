const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const readFile = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function walkJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJsFiles(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

function makeMockElement(tagName, id = null) {
  const attrs = new Map();
  const styleProps = new Map();
  const style = {
    setProperty(prop, val, priority = '') {
      styleProps.set(prop, { value: val, priority });
    },
    getPropertyValue(prop) {
      return styleProps.get(prop)?.value || '';
    },
    getPropertyPriority(prop) {
      return styleProps.get(prop)?.priority || '';
    },
    removeProperty(prop) {
      styleProps.delete(prop);
    },
    _props: styleProps
  };
  const classSet = new Set();
  const el = {
    tagName: tagName.toUpperCase(),
    id,
    dataset: {},
    style,
    children: [],
    parentNode: null,
    _attrs: attrs,
    _innerHTML: '',
    textContent: '',
    classList: {
      add: (...cls) => cls.forEach(c => classSet.add(c)),
      remove: (...cls) => cls.forEach(c => classSet.delete(c)),
      toggle: (c, force) => (force === undefined ? (classSet.has(c) ? (classSet.delete(c), false) : (classSet.add(c), true)) : (force ? (classSet.add(c), true) : (classSet.delete(c), false))),
      contains: (c) => classSet.has(c)
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) {
      if (child && child.children && child.tagName === '#FRAGMENT') {
        const list = child.children.slice();
        child.children.length = 0;
        list.forEach(c => { c.parentNode = el; el.children.push(c); });
        return child;
      }
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      const idx = el.children.indexOf(ref);
      const list = (child && child.tagName === '#FRAGMENT') ? child.children.splice(0) : [child];
      list.forEach(c => { c.parentNode = el; });
      if (idx === -1) el.children.push(...list);
      else el.children.splice(idx, 0, ...list);
      return child;
    },
    replaceChildren(node) {
      el.children.length = 0;
      el.appendChild(node);
    },
    querySelectorAll(sel) {
      const results = [];
      const visit = (node) => {
        for (const ch of (node.children || [])) {
          if (sel === '[data-csp-style]' && ch.hasAttribute?.('data-csp-style')) results.push(ch);
          else if (sel === '.m3e-stepper' && ch.classList?.contains('m3e-stepper')) results.push(ch);
          else if (sel === '.modal-overlay' && ch.classList?.contains('modal-overlay')) results.push(ch);
          else if (sel === '.cyber-dropdown.open' && ch.classList?.contains('open')) results.push(ch);
          else if (sel === '.modal-overlay.show' && ch.classList?.contains('show')) results.push(ch);
          visit(ch);
        }
      };
      visit(el);
      return results;
    },
    querySelector(sel) { return el.querySelectorAll(sel)[0] || null; }
  };
  return el;
}

test('[Wave G3] Strict CSP header and zero inline style= across index.html and js/**/*.js', () => {
  const headers = readFile('_headers');
  const cspLine = headers.split(/\r?\n/).find(l => l.includes('Content-Security-Policy:')) || '';
  assert(cspLine.includes("style-src 'self';") || cspLine.includes("style-src 'self'"), '_headers enables strict style-src self');
  assert(!cspLine.includes("'unsafe-inline'"), '_headers removes unsafe-inline completely');

  const indexHtml = readFile('index.html');
  assert(!/\sstyle\s*=/i.test(indexHtml), 'index.html contains zero inline style= attributes');

  const jsFiles = walkJsFiles(path.join(ROOT, 'js'));
  for (const file of jsFiles) {
    const src = readFile(path.relative(ROOT, file));
    const withoutData = src.replace(/data-csp-style=/g, '');
    assert(!/\sstyle\s*=\s*["'`]/i.test(withoutData), `${path.relative(ROOT, file)} has zero inline HTML style= attributes`);
    assert(!/\.setAttribute\s*\(\s*['"]style['"]/i.test(src), `${path.relative(ROOT, file)} has zero setAttribute('style', ...) calls`);
  }
});

test('[Wave G3] Markdown tables in rich-text.js and worker.js emit alignment classes instead of inline style=', () => {
  const richText = readFile('js/modules/rich-text.js');
  const worker = readFile('js/worker.js');
  assert(!richText.includes('style="text-align:'), 'rich-text.js does not emit style="text-align:"');
  assert(!worker.includes('style="text-align:'), 'worker.js does not emit style="text-align:"');
  assert(richText.includes('class="text-${alignments[idx]}"'), 'rich-text.js uses .text-{align} classes');
  assert(worker.includes('class="text-${alignments[idx]}"'), 'worker.js uses .text-{align} classes');

  const styleCss = readFile('css/style.css');
  assert(styleCss.includes('.text-left') && styleCss.includes('.text-center') && styleCss.includes('.text-right'),
    'style.css defines .text-left, .text-center, .text-right utilities');
});

test('[Wave G3] KaTeX CSP hydration helpers convert style= to CSSOM safely and preserve text/caches', async () => {
  const { richTextModule } = require('../js/modules/rich-text.js');

  // 1. Tag-only attribute rewriting (prose & escaped code untouched)
  const raw = '<span class="mord" style="height: 0.6944em; top: -3.23em !important;">x</span><pre><code>&lt;div style="color:red"&gt;</code></pre>';
  const rewritten = richTextModule._rewriteInlineStyleAttrsToData(raw);
  assert(rewritten.includes('data-csp-style="height: 0.6944em; top: -3.23em !important;"'), 'rewrites HTML open-tag style= to data-csp-style');
  assert(rewritten.includes('&lt;div style="color:red"&gt;'), 'leaves escaped code block text untouched');
  assert.strictEqual(richTextModule._rewriteInlineStyleAttrsToData('<b>plain</b>'), '<b>plain</b>', 'fast-path skips HTML without style=');

  // 2. CSSOM application preserves normal properties and !important priorities
  const mockEl = makeMockElement('span');
  richTextModule._applyCssTextViaCssom(mockEl, 'height: 0.6944em; top: -3.23em !important; --custom-gap: 4px;');
  assert.strictEqual(mockEl.style.getPropertyValue('height'), '0.6944em');
  assert.strictEqual(mockEl.style.getPropertyPriority('height'), '');
  assert.strictEqual(mockEl.style.getPropertyValue('top'), '-3.23em');
  assert.strictEqual(mockEl.style.getPropertyPriority('top'), 'important');
  assert.strictEqual(mockEl.style.getPropertyValue('--custom-gap'), '4px');

  // 3. hydrateInlineStyles removes data-csp-style and applies CSSOM
  const root = makeMockElement('div');
  const child = makeMockElement('span');
  child.setAttribute('data-csp-style', 'margin-right: 0.05em; border-bottom-width: 0.04em !important;');
  root.appendChild(child);
  richTextModule.hydrateInlineStyles(root);
  assert.strictEqual(child.hasAttribute('data-csp-style'), false, 'removes data-csp-style after hydration');
  assert.strictEqual(child.style.getPropertyValue('margin-right'), '0.05em');
  assert.strictEqual(child.style.getPropertyPriority('border-bottom-width'), 'important');

  // 4. setSafeHtml uses <template> fragment when available
  const savedDoc = global.document;
  try {
    global.document = {
      createElement(tag) {
        if (tag === 'template') {
          const frag = makeMockElement('#fragment');
          const childNode = makeMockElement('span');
          const tpl = {
            content: {
              ...frag,
              cloneNode: () => frag,
              querySelectorAll: (s) => (s === '[data-csp-style]' ? [childNode] : [])
            },
            set innerHTML(val) {
              frag.children.length = 0;
              if (val.includes('data-csp-style="')) {
                const m = val.match(/data-csp-style="([^"]*)"/);
                if (m) childNode.setAttribute('data-csp-style', m[1]);
              }
              frag.children.push(childNode);
            }
          };
          return tpl;
        }
        return makeMockElement(tag);
      }
    };
    const mount = makeMockElement('div');
    richTextModule.setSafeHtml(mount, '<span class="katex" style="height: 1.2em;"></span>');
    assert.strictEqual(mount.children.length, 1);
    assert.strictEqual(mount.children[0].style.getPropertyValue('height'), '1.2em');
    assert.strictEqual(mount.children[0].hasAttribute('data-csp-style'), false);
  } finally {
    global.document = savedDoc;
  }

  // 5. Render cache remains intact
  assert(readFile('js/modules/rich-text.js').includes('_msFullLatexCache'), 'preserves _msFullLatexCache');
  assert(readFile('js/worker.js').includes('latexWorkerCache') || readFile('js/worker.js').includes('Map('), 'preserves worker cache');
});

test('[Wave G3] Lazy-mount <template> modals: 13 templates, 2 live modals, idempotent ensureModalMounted, safe closeAllModals', () => {
  const indexHtml = readFile('index.html');
  const lazyIds = [
    'modal-exam-setup', 'modal-topic-picker', 'modal-sprint-setup', 'modal-session-complete',
    'modal-free-setup', 'modal-blind-setup', 'modal-edit-card', 'modal-create-subject',
    'modal-manage-subject', 'modal-bulk-reassign-decks', 'modal-confirm-delete-deck',
    'modal-suggest-merge-subjects', 'modal-duplicate-scanner'
  ];
  for (const id of lazyIds) {
    assert(indexHtml.includes(`<template id="tpl-${id}">`), `${id} is wrapped inside <template id="tpl-${id}">`);
  }
  assert(indexHtml.includes('<div id="modal-confirm-dialog"') && !indexHtml.includes('<template id="tpl-modal-confirm-dialog">'),
    'modal-confirm-dialog stays mounted live');
  assert(indexHtml.includes('<div id="modal-lightbox"') && !indexHtml.includes('<template id="tpl-modal-lightbox">'),
    'modal-lightbox stays mounted live');

  const { modalsModule } = require('../js/modules/modals.js');
  const savedDoc = global.document;
  try {
    const byId = new Map();
    const body = makeMockElement('body');
    const confirmEl = makeMockElement('div', 'modal-confirm-dialog');
    body.appendChild(confirmEl);
    byId.set('modal-confirm-dialog', confirmEl);

    const lazyEl = makeMockElement('div', 'modal-exam-setup');
    const tpl = {
      id: 'tpl-modal-exam-setup',
      content: {
        cloneNode() {
          const frag = makeMockElement('#fragment');
          frag.appendChild(lazyEl);
          return frag;
        }
      }
    };
    byId.set('tpl-modal-exam-setup', tpl);

    global.document = {
      body,
      getElementById(id) {
        if (byId.has(id)) return byId.get(id);
        if (id === 'modal-exam-setup' && body.children.includes(lazyEl)) return lazyEl;
        return null;
      },
      querySelectorAll(sel) { return body.querySelectorAll(sel); },
      querySelector(sel) { return body.querySelector(sel); }
    };

    let stepperCalls = 0;
    const ctx = Object.create(modalsModule);
    ctx._resetAllModalCyberDropdownMenus = () => {};
    ctx.initNumberSteppers = () => { stepperCalls++; };

    // Before mount, closeAllModals must safely no-op on unmounted modals
    assert.doesNotThrow(() => ctx.closeAllModals());

    const mounted1 = ctx.ensureModalMounted('modal-exam-setup');
    assert.strictEqual(mounted1, lazyEl);
    assert.strictEqual(mounted1.dataset.wired, '1');
    assert.strictEqual(stepperCalls, 1);
    assert.strictEqual(body.children.indexOf(lazyEl) < body.children.indexOf(confirmEl), true, 'mounts before #modal-confirm-dialog');

    // Second call is idempotent
    const mounted2 = ctx.ensureModalMounted('modal-exam-setup');
    assert.strictEqual(mounted2, lazyEl);
    assert.strictEqual(stepperCalls, 1, 'does not re-wire already mounted modal');

    // Missing template returns null cleanly
    assert.strictEqual(ctx.ensureModalMounted('modal-does-not-exist'), null);
  } finally {
    global.document = savedDoc;
  }
});

test('[Wave G3] GPU tuning, perf-lite parity, content-visibility offscreen lists, SW bump, and CSS caps', () => {
  const styleCss = readFile('css/style.css');
  const themeCss = readFile('css/theme.css');
  const swJs = readFile('sw.js');

  // Cache prefix bumped
  assert(swJs.includes("const CACHE_VERSION_PREFIX = 'tinhminhlakey-v4.26.0'"), 'sw.js cache version bumped to v4.26.0');

  // No static will-change: transform, opacity or always-on skeletons/timers
  assert(!/will-change\s*:\s*transform\s*,\s*opacity/i.test(styleCss), 'style.css never contains will-change: transform, opacity');
  assert(!/\.bank-skeleton-row,\s*\.bank-skeleton-pill[^}]*will-change\s*:/i.test(styleCss), 'bank skeleton does not statically pin will-change');
  assert(!/\.quiz-progress-fill[^}]*will-change\s*:/i.test(styleCss), 'quiz-progress-fill does not pin will-change: width');
  assert(!/\.per-q-timer-fill\s*\{[^}]*will-change\s*:/i.test(styleCss), 'per-q-timer-fill does not statically pin will-change');

  // Theme lofi bar & eq bars
  assert(themeCss.includes('.hero-lofi-bar.playing .lofi-eq-bars span'), 'lofi eq will-change scoped to playing state');
  assert(themeCss.includes('body.perf-lite *') && themeCss.includes('body.disable-backdrop-blur .app-topbar'),
    'perf-lite & disable-backdrop-blur disable backdrop-filter consistently');

  // Extended content-visibility + opt-out
  for (const cls of ['.stats-log-row', '.exam-history-row', '.exam-review-item', '.dedup-master-item', '.bulk-deck-row']) {
    assert(styleCss.includes(`body:not(.no-content-visibility) ${cls}`), `${cls} has content-visibility: auto rule`);
    assert(styleCss.includes(`body.no-content-visibility ${cls}`), `${cls} respects body.no-content-visibility opt-out`);
  }

  // !important ceiling <= 67 and 9 @layer order
  const importantCount = ((styleCss + themeCss).match(/!important/g) || []).length;
  assert(importantCount <= 67, `!important count (${importantCount}) stays <= 67`);
  assert(styleCss.includes('@layer reset, tokens, base, layout, components, views, themes, perf, utilities;'),
    'style.css preserves exact 9-@layer declaration order');
});
