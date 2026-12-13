const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  createAssertTracker
} = require('./helpers/test-env');

const { App } = require(path.join(ROOT_DIR, 'js/app.js'));
const {
  ARRIVE_DURATION_MS,
  ARRIVE_STEP_MS,
  ARRIVE_MAX_SEQ,
  ARRIVE_SPEED_STORAGE_KEY,
  ARRIVE_SPEED_PRESETS,
  normalizeAnimSpeed,
  computeArriveDelayMs,
  isArriveDisabled
} = require(path.join(ROOT_DIR, 'js/modules/arrive.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-d3.test.js: ${tracker.getCount()}`);
});

function createMockElement(tag = 'div', id = '') {
  const attrs = {};
  const styleMap = new Map();
  const classSet = new Set();
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    dataset: {},
    children: [],
    isConnected: true,
    _innerHTML: '',
    textContent: '',
    style: {
      setProperty(k, v) { styleMap.set(k, String(v)); },
      getPropertyValue(k) { return styleMap.get(k) || ''; },
      removeProperty(k) { styleMap.delete(k); }
    },
    classList: {
      add(...cls) { cls.forEach(c => classSet.add(c)); },
      remove(...cls) { cls.forEach(c => classSet.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (classSet.has(c)) { classSet.delete(c); return false; }
          classSet.add(c); return true;
        }
        if (force) classSet.add(c); else classSet.delete(c);
        return Boolean(force);
      },
      contains(c) { return classSet.has(c); }
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      const list = listeners.get(ev.type) || [];
      list.slice().forEach(fn => fn(ev));
    },
    appendChild(child) {
      if (child && child.__isFragment) {
        this.children.push(...child.children);
      } else if (child) {
        this.children.push(child);
      }
      return child;
    },
    insertBefore(child, ref) {
      const idx = this.children.indexOf(ref);
      const items = (child && child.__isFragment) ? child.children : [child];
      if (idx === -1) this.children.push(...items);
      else this.children.splice(idx, 0, ...items);
      return child;
    },
    remove() { this.isConnected = false; },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const selectors = sel.split(',').map(s => s.trim()).filter(Boolean);
      const matchEl = (node, s) => {
        if (s.startsWith('#')) return node.id === s.slice(1);
        if (s.startsWith('.')) {
          const parts = s.slice(1).split('.');
          return parts.every(cls => node.classList?.contains(cls));
        }
        if (s === '[data-arrive-group]') return Boolean(node.dataset?.arriveGroup !== undefined || node.getAttribute?.('data-arrive-group') !== null);
        if (s === '[data-arrive-item]') return Boolean(node.dataset?.arriveItem !== undefined || node.getAttribute?.('data-arrive-item') !== null);
        return false;
      };
      const walk = (node) => {
        for (const ch of (node.children || [])) {
          if (selectors.some(s => matchEl(ch, s))) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
  };
  Object.defineProperty(el, 'childElementCount', { get() { return this.children.length; } });
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._innerHTML; },
    set(val) {
      this._innerHTML = String(val || '');
      if (!this._innerHTML) { this.children = []; return; }
      const cardMatches = this._innerHTML.match(/class="bank-card-item/g) || [];
      if (cardMatches.length > 0) {
        this.children = cardMatches.map((_, idx) => {
          const cardNode = createMockElement('div', `bank-card-${idx}`);
          cardNode.classList.add('bank-card-item');
          return cardNode;
        });
      }
    }
  });
  return el;
}

test('[Wave D3-1] Off-thread Worker KaTeX batch rendering, XSS safety, LRU cache sync & fallback', async () => {
  const workerSrc = readProjectFile('js/worker.js');
  const katexSrc = readProjectFile('lib/katex/katex.min.js');

  const runWorkerSandbox = ({ allowKatex = true } = {}) => {
    let posted = null;
    const sandbox = {
      console,
      crypto: require('crypto').webcrypto,
      importScripts(rel) {
        if (!allowKatex) throw new Error('Network disabled');
        if (rel.includes('katex.min.js')) {
          vm.runInContext(katexSrc, sandbox);
        }
      },
      self: {
        postMessage(msg) { posted = msg; }
      }
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(workerSrc, sandbox);
    return {
      call(id, action, payload) {
        posted = null;
        sandbox.self.onmessage({ data: { id, action, payload } });
        return posted;
      }
    };
  };

  // 1. Worker loads local KaTeX and renders RENDER_KATEX_BATCH + RENDER_BANK_BATCH cleanly
  const wOk = runWorkerSandbox({ allowKatex: true });
  const batchRes = wOk.call(1, 'RENDER_KATEX_BATCH', {
    texts: [
      'Tính $x^2 + \\frac{1}{2}$ và <script>alert(1)</script>',
      'Giá trị `const a = 1` là \\$100'
    ]
  });
  assert(batchRes && batchRes.success === true, '[D3-Worker-1] RENDER_KATEX_BATCH succeeds in worker sandbox');
  assert(batchRes.result.katexAvailable === true, '[D3-Worker-2] Worker reports katexAvailable: true');
  assert(batchRes.result.htmls[0].includes('class="katex"'), '[D3-Worker-3] Worker renders real KaTeX HTML');
  assert(!batchRes.result.htmls[0].includes('<script>') && batchRes.result.htmls[0].includes('&lt;script&gt;'),
    '[D3-Worker-4] Worker escapes injected HTML tags safely');
  assert(batchRes.result.htmls[1].includes('<code class="inline-code">const a = 1</code>') && batchRes.result.htmls[1].includes('$100'),
    '[D3-Worker-5] Worker preserves inline code and escaped currency dollar');

  const bankBatchRes = wOk.call(2, 'RENDER_BANK_BATCH', {
    cards: [{ id: 'c1', question: 'Tính $\\alpha + \\beta$', options: ['A. $\\alpha$', 'B. $\\beta$'], explanation: 'Do $\\alpha + \\beta$' }]
  });
  assert(bankBatchRes.success && bankBatchRes.result.entries.length === 4,
    '[D3-Worker-6] RENDER_BANK_BATCH deduplicates and renders card fields');

  // 2. Graceful fallback when importScripts fails or in Node env
  const wFail = runWorkerSandbox({ allowKatex: false });
  const failRes = wFail.call(3, 'RENDER_KATEX_BATCH', { texts: ['$\\int x dx$'] });
  assert(failRes.success === true && failRes.result.katexAvailable === false && failRes.result.entries.length === 0,
    '[D3-Worker-7] Worker returns katexAvailable: false cleanly when KaTeX script cannot be loaded');

  // 3. workerClientModule.renderKatexBatch seeds _msFullLatexCache & falls back to main thread on error
  globalThis._msFullLatexCache = new Map();
  const harness = Object.create(App);
  harness._workerDisabled = false;
  harness.callWorker = async () => batchRes.result;
  const resFromWorker = await harness.renderKatexBatch(['Tính $x^2 + \\frac{1}{2}$ và <script>alert(1)</script>']);
  assert.strictEqual(resFromWorker.source, 'worker', '[D3-Worker-8] Client uses worker output when katexAvailable=true');
  assert.strictEqual(globalThis._msFullLatexCache.size >= 1, true, '[D3-Worker-9] Worker results seed _msFullLatexCache');

  // Warm cache hit skips worker RPC completely (0ms)
  let workerCalledOnWarm = 0;
  harness.callWorker = async () => { workerCalledOnWarm++; return batchRes.result; };
  const warmRes = await harness.renderKatexBatch(['Tính $x^2 + \\frac{1}{2}$ và <script>alert(1)</script>']);
  assert(warmRes.source === 'cache' && workerCalledOnWarm === 0,
    '[D3-Worker-10] Warm cache hit returns immediately without redundant worker RPC');

  // Fallback to main thread when worker rejects or returns katexAvailable: false
  globalThis._msFullLatexCache.clear();
  harness.callWorker = async () => { throw new Error('Simulated worker error'); };
  const fbRes = await harness.renderKatexBatch(['Fallback **bold** $x$']);
  assert(fbRes.source === 'main-thread' && globalThis._msFullLatexCache.has('RT:Fallback **bold** $x$'),
    '[D3-Worker-11] Client falls back gracefully to main thread formatRichText and populates cache');
});

test('[Wave D3-2] Time-sliced <= 4ms rAF Bank commit, stale _bankRenderGen cancellation & zero read-after-write', async () => {
  const bankSrc = readProjectFile('js/modules/bank.js');
  assert(
    bankSrc.includes('FRAME_BUDGET_MS = 4') &&
    bankSrc.includes('SLICE_MAX_CARDS = 2') &&
    bankSrc.includes('_bankRenderGen') &&
    bankSrc.includes("rootMargin: '1400px 0px'"),
    '[D3-Bank-1] bank.js defines 4ms frame budget, 2-card slice cap, _bankRenderGen, and 1400px prefetch rootMargin'
  );

  // Runtime test: simulate 18 cards, sentinel intersection, <= 2 cards per slice, and stale _bankRenderGen abort
  const savedDoc = global.document;
  const savedDb = global.db;
  const savedRaf = global.requestAnimationFrame;
  const savedCancelRaf = global.cancelAnimationFrame;
  const savedIO = global.IntersectionObserver;
  const savedPerf = global.performance;

  try {
    const cards = Array.from({ length: 18 }, (_, i) => ({
      id: `card_${i + 1}`,
      deckId: 'd1',
      subjectId: 's1',
      question: `Câu ${i + 1}: $x^{${i + 1}}$`,
      options: ['A', 'B', 'C', 'D'],
      correct_option_id: 'a'
    }));

    const ids = [
      'bank-subject-dropdown-label', 'bank-subject-dropdown-icon', 'bank-subject-filter', 'bank-subject-dropdown-menu',
      'bank-deck-filter', 'bank-deck-dropdown-label', 'bank-deck-dropdown-menu',
      'bank-topic-filter', 'bank-topic-dropdown-menu', 'bank-topic-dropdown-label', 'bank-topic-chips',
      'bank-difficulty-filter', 'bank-diff-dropdown-label', 'bank-diff-count-all', 'bank-diff-count-easy',
      'bank-diff-count-medium', 'bank-diff-count-hard', 'bank-diff-dropdown-menu',
      'bank-count-bookmark', 'bank-count-flag', 'bank-count-review', 'bank-filter-review',
      'bank-count-cram-preset', 'bank-filter-cram-preset',
      'bank-source-dropdown-label', 'bank-source-dropdown-menu', 'bank-cards-list'
    ];
    const elMap = Object.fromEntries(ids.map(id => [id, createMockElement('div', id)]));
    global.document = {
      documentElement: { getAttribute: () => 'violet-rose' },
      body: { classList: { contains: () => false } },
      getElementById: (id) => elMap[id] || null,
      querySelectorAll: () => [],
      createElement: (tag) => createMockElement(tag),
      createDocumentFragment: () => ({ __isFragment: true, children: [], appendChild(c) { this.children.push(c); } })
    };
    global.db = {
      revision: 1,
      getAllSubjects: async () => [{ id: 's1', name: 'Toán', icon: 'book' }],
      getCardsBySubject: async () => cards,
      getDecksBySubject: async () => [{ id: 'd1', name: 'Deck 1', subjectId: 's1' }]
    };

    const rafQueue = new Map();
    let nextRaf = 1;
    global.requestAnimationFrame = (cb) => { const id = nextRaf++; rafQueue.set(id, cb); return id; };
    global.cancelAnimationFrame = (id) => { rafQueue.delete(id); };

    let ioCallback = null;
    global.IntersectionObserver = class {
      constructor(cb) { ioCallback = cb; }
      observe() {}
      disconnect() {}
    };

    let fakeNow = 0;
    global.performance = { now: () => fakeNow };

    const bankApp = Object.create(App);
    bankApp.currentView = 'bank';
    bankApp.currentBankSubjectId = 's1';
    bankApp.bankFilters = { search: '', deckId: '', topic: '', difficulty: '', source: '', bookmarkOnly: false, flagOnly: false, reviewOnly: false, cramPreset: false };
    bankApp.observeUnrevealedItems = () => {};
    bankApp.observeArriveGroups = () => {};
    bankApp.hydrateMediaImages = () => {};

    let resolveBatch = null;
    bankApp.prefetchBankCardsMath = () => new Promise(res => { resolveBatch = res; });

    await bankApp.renderQuestionBank();
    const list = elMap['bank-cards-list'];
    const countCards = () => list.children.filter(c => c.classList.contains('bank-card-item')).length;
    assert.strictEqual(countCards(), 4, '[D3-Bank-2] Initial sync paint renders 4 cards');

    // Step initial chunk rAF -> 8 cards
    const [[id1, cb1]] = Array.from(rafQueue.entries());
    rafQueue.delete(id1);
    cb1();
    assert.strictEqual(countCards(), 8, '[D3-Bank-3] Initial rAF finishes batch to 8 cards');

    // Clear sentinel check rAF without triggering (simulate sentinel far below fold)
    for (const [rid] of Array.from(rafQueue.entries())) rafQueue.delete(rid);

    // Trigger IntersectionObserver -> does NOT synchronously insert cards; waits for worker promise
    const sentinelEl = list.querySelector('.bank-lazy-sentinel');
    ioCallback([{ isIntersecting: true, target: sentinelEl }]);
    assert.strictEqual(countCards(), 8, '[D3-Bank-4] IntersectionObserver does not synchronously insert cards');

    // Resolve worker prefetch -> queues time-sliced rAF commit
    resolveBatch({ source: 'worker', count: 8 });
    await Promise.resolve();
    await Promise.resolve();

    // Run 1 commit rAF -> commits at most SLICE_MAX_CARDS = 2 cards
    const commitEntries = Array.from(rafQueue.entries());
    assert(commitEntries.length === 1, '[D3-Bank-5] Resolved worker batch schedules time-sliced rAF');
    const [[cid1, ccb1]] = commitEntries;
    rafQueue.delete(cid1);
    ccb1();
    assert.strictEqual(countCards(), 10, '[D3-Bank-6] Time-sliced rAF commits max 2 cards per frame (8 -> 10)');

    // Now test stale _bankRenderGen cancellation: start another IO prefetch, then change filter before worker resolves
    for (const [rid] of Array.from(rafQueue.entries())) rafQueue.delete(rid);
    const genBefore = bankApp._bankRenderGen;
    let resolveStale = null;
    bankApp.prefetchBankCardsMath = () => new Promise(res => { resolveStale = res; });
    bankApp.bankFilters.search = 'Câu 18';
    await bankApp.renderQuestionBank();
    assert(bankApp._bankRenderGen > genBefore, '[D3-Bank-7] Re-rendering bank increments _bankRenderGen');
    if (resolveStale) {
      resolveStale({ source: 'worker', count: 1 });
      await Promise.resolve();
    }
    assert.strictEqual(countCards(), 1, '[D3-Bank-8] Stale worker completion never corrupts new filtered render');
  } finally {
    global.document = savedDoc;
    global.db = savedDb;
    global.requestAnimationFrame = savedRaf;
    global.cancelAnimationFrame = savedCancelRaf;
    global.IntersectionObserver = savedIO;
    global.performance = savedPerf;
  }
});

test('[Wave D3-3] CSS containment, zero scroll blur, zero permanent will-change & CSS governance', () => {
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');

  const totalImportant = (themeCss.match(/!important/g) || []).length + (styleCss.match(/!important/g) || []).length;
  assert(totalImportant <= 67, `[D3-CSS-1] Total !important stays <= 67 (actual: ${totalImportant})`);
  assert(
    !/z-index\s*:\s*(?:999|[1-9]\d{3,})/.test(styleCss) &&
    !/z-index\s*:\s*(?:999|[1-9]\d{3,})/.test(themeCss),
    '[D3-CSS-2] Zero z-index >= 999'
  );

  assert(
    styleCss.includes('content-visibility: auto;') &&
    styleCss.includes('contain-intrinsic-size: auto 280px;') &&
    styleCss.includes('contain-intrinsic-size: auto 220px;') &&
    /contain:\s*layout\s+(?:paint\s+)?style;/.test(styleCss),
    '[D3-CSS-3] .bank-card / .bank-card-item and .deck-card apply content-visibility: auto + contain-intrinsic-size + layout containment'
  );

  const perfLayer = styleCss.slice(styleCss.indexOf('@layer perf'), styleCss.indexOf('@layer utilities'));
  assert(
    perfLayer.includes('.bank-list') &&
    perfLayer.includes('#view-bank') &&
    perfLayer.includes('#view-decks') &&
    perfLayer.includes('backdrop-filter: none;'),
    '[D3-CSS-4] @layer perf enforces backdrop-filter: none on scrolling lists and views'
  );
  assert(!/will-change\s*:\s*transform\s*,\s*opacity/i.test(styleCss),
    '[D3-CSS-5] Zero permanent will-change: transform, opacity on cards');

  const keyframesStart = styleCss.indexOf('@keyframes arriveFloatIn');
  assert(keyframesStart !== -1, '[D3-CSS-6] @keyframes arriveFloatIn defined');
  const kf = styleCss.slice(keyframesStart, keyframesStart + 260);
  assert(
    kf.includes('translate3d(0, 10px, 0)') &&
    kf.includes('translate3d(0, 0, 0)') &&
    !kf.includes('0.16px') &&
    !kf.includes('85%') &&
    styleCss.includes('cubic-bezier(0.22, 1, 0.36, 1)') &&
    styleCss.includes('animation-fill-mode: backwards;'),
    '[D3-CSS-7] Smooth continuous arriveFloatIn GPU deceleration through 100% with zero premature dead-stop'
  );
});

test('[Wave D3-4] ytm-rs arrive.js stagger cap, speed persistence, boot hydration & reduced-motion bypass', () => {
  assert.strictEqual(ARRIVE_DURATION_MS, 280, '[D3-Arrive-1] ARRIVE_DURATION_MS = 280');
  assert.strictEqual(ARRIVE_STEP_MS, 20, '[D3-Arrive-2] ARRIVE_STEP_MS = 20');
  assert.strictEqual(ARRIVE_MAX_SEQ, 8, '[D3-Arrive-3] ARRIVE_MAX_SEQ = 8');
  assert.strictEqual(ARRIVE_SPEED_STORAGE_KEY, 'mindsparks_anim_speed', '[D3-Arrive-4] Storage key is mindsparks_anim_speed');

  assert.strictEqual(computeArriveDelayMs(0, '1x'), 0, '[D3-Arrive-5] seq=0 delay is 0ms');
  assert.strictEqual(computeArriveDelayMs(5, '1x'), 100, '[D3-Arrive-6] seq=5 at 1x is 100ms');
  assert.strictEqual(computeArriveDelayMs(50, '1x'), 8 * 20, '[D3-Arrive-7] seq=50 clamps to MAX_SEQ=8 (160ms)');
  assert.strictEqual(computeArriveDelayMs(6, '2x'), 60, '[D3-Arrive-8] 2x halves step to 10ms');
  assert.strictEqual(computeArriveDelayMs(6, '4x'), 30, '[D3-Arrive-9] 4x quarters step to 5ms');
  assert.strictEqual(computeArriveDelayMs(10, 'off'), 0, '[D3-Arrive-10] off sets delay to 0ms');
  assert.strictEqual(normalizeAnimSpeed('invalid'), '1x', '[D3-Arrive-11] Unknown speed normalizes to 1x');
  assert(ARRIVE_SPEED_PRESETS['2x'].durationMs === 140 && ARRIVE_SPEED_PRESETS['4x'].durationMs === 70,
    '[D3-Arrive-12] Speed presets scale duration cleanly');

  // Early boot hydration of mindsparks_anim_speed
  const bootJs = readProjectFile('js/boot.js');
  const rootProps = {};
  const rootAttrs = {};
  vm.runInNewContext(bootJs, {
    location: { hostname: 'localhost' },
    navigator: {},
    localStorage: {
      getItem: (k) => (k === 'mindsparks_anim_speed' ? '2x' : null)
    },
    document: {
      readyState: 'complete',
      documentElement: {
        setAttribute(k, v) { rootAttrs[k] = String(v); },
        getAttribute(k) { return rootAttrs[k] || null; },
        style: { setProperty(k, v) { rootProps[k] = String(v); }, removeProperty() {} }
      },
      body: { classList: { add() {}, contains: () => false } },
      querySelector: () => null,
      getElementById: () => null,
      addEventListener() {}
    }
  });
  assert.strictEqual(rootAttrs['data-anim'], '2x', '[D3-Arrive-13] boot.js hydrates data-anim="2x" before paint');
  assert.strictEqual(rootProps['--arrive-duration'], '140ms', '[D3-Arrive-14] boot.js sets --arrive-duration: 140ms');
  assert.strictEqual(rootProps['--arrive-step'], '10ms', '[D3-Arrive-15] boot.js sets --arrive-step: 10ms');

  // Reduced motion & perf-lite bypass
  assert.strictEqual(isArriveDisabled({
    document: {
      documentElement: { getAttribute: () => '1x' },
      body: { classList: { contains: (c) => c === 'perf-lite' } }
    }
  }), true, '[D3-Arrive-16] body.perf-lite disables arrive');
  assert.strictEqual(isArriveDisabled({
    document: {
      documentElement: { getAttribute: () => '1x' },
      body: { classList: { contains: () => false } }
    },
    matchMedia: () => ({ matches: true })
  }), true, '[D3-Arrive-17] prefers-reduced-motion: reduce disables arrive');
  assert.strictEqual(isArriveDisabled({
    document: {
      documentElement: { getAttribute: () => 'off' },
      body: { classList: { contains: () => false } }
    },
    matchMedia: () => ({ matches: false })
  }), true, '[D3-Arrive-18] data-anim="off" disables arrive');

  // DOM arrivePage reset + no re-trigger on already-arrived groups
  const savedDoc = global.document;
  const savedWin = global.window;
  const savedLS = global.localStorage;
  const savedIO = global.IntersectionObserver;
  const savedRaf = global.requestAnimationFrame;
  try {
    const store = new Map();
    const docEl = createMockElement('html');
    const viewEl = createMockElement('section', 'view-settings');
    const card1 = createMockElement('div'); card1.classList.add('quiz-card');
    const card2 = createMockElement('div'); card2.classList.add('quiz-card');
    viewEl.appendChild(card1);
    viewEl.appendChild(card2);

    const ioObserved = [];
    let ioCb = null;
    global.IntersectionObserver = class {
      constructor(cb) { ioCb = cb; }
      observe(el) { ioObserved.push(el); }
      unobserve() {}
      disconnect() {}
    };
    global.requestAnimationFrame = (cb) => { cb(); return 1; };
    global.localStorage = {
      getItem: (k) => store.get(k) || null,
      setItem: (k, v) => store.set(k, String(v))
    };
    global.window = { matchMedia: () => ({ matches: false }), addEventListener() {} };
    global.document = {
      documentElement: docEl,
      body: { classList: { contains: () => false } },
      getElementById: (id) => (id === 'view-settings' ? viewEl : null),
      querySelectorAll: () => []
    };

    const arriveApp = Object.create(App);
    arriveApp.setAnimSpeed('4x');
    assert.strictEqual(store.get('mindsparks_anim_speed'), '4x', '[D3-Arrive-19] setAnimSpeed persists to localStorage');
    assert.strictEqual(docEl.getAttribute('data-anim'), '4x', '[D3-Arrive-20] setAnimSpeed sets html[data-anim]');

    arriveApp.arrivePage(viewEl);
    assert.strictEqual(ioObserved.length, 2, '[D3-Arrive-21] arrivePage observes view groups via IntersectionObserver');
    ioCb([{ isIntersecting: true, target: card1 }]);
    assert(card1.classList.contains('is-arriving') && card1.dataset.arriveGroupState === 'arrived',
      '[D3-Arrive-22] Intersecting group triggers .is-arriving and marks group arrived');

    // Micro-update calling observeArriveGroups must NOT re-trigger already arrived card1
    card1.classList.remove('is-arriving');
    arriveApp.observeArriveGroups(viewEl);
    assert(!card1.classList.contains('is-arriving'),
      '[D3-Arrive-23] observeArriveGroups skips already-arrived groups on micro-updates');

    // Tab switch reset via arrivePage replays smoothly
    arriveApp.arrivePage(viewEl);
    ioCb([{ isIntersecting: true, target: card1 }]);
    assert(card1.classList.contains('is-arriving'),
      '[D3-Arrive-24] arrivePage resets arrived state on tab switch so cascade replays');
  } finally {
    global.document = savedDoc;
    global.window = savedWin;
    global.localStorage = savedLS;
    global.IntersectionObserver = savedIO;
    global.requestAnimationFrame = savedRaf;
  }
});

test('[Wave D3-5] Cold tab switch <16ms active feedback, deferred hydration & SW 65 STATIC_ASSETS parity', () => {
  const { STATIC_ASSETS } = require(path.join(ROOT_DIR, 'sw.js'));
  assert.strictEqual(STATIC_ASSETS.length, 65, `[D3-SW-1] sw.js STATIC_ASSETS has 65 entries (actual: ${STATIC_ASSETS.length})`);
  assert(STATIC_ASSETS.includes('./js/modules/arrive.js'), '[D3-SW-2] sw.js precaches ./js/modules/arrive.js');
  assert(
    STATIC_ASSETS.includes('./icons/icon-192.png') && STATIC_ASSETS.includes('./icons/icon-512.png'),
    '[D3-SW-3] sw.js precaches ./icons/icon-192.png and ./icons/icon-512.png'
  );
  const nonDefaultBgs = [
    './backgrounds/bg-pixel-meadow.webp',
    './backgrounds/bg-starry-garden.webp',
    './backgrounds/bg-lofi-purple.webp',
    './backgrounds/bg-cyberpunk-teal.webp',
    './backgrounds/bg-sunset.webp',
    './backgrounds/bg-alol.webp'
  ];
  assert(
    nonDefaultBgs.every(bg => !STATIC_ASSETS.includes(bg)),
    '[D3-SW-4] sw.js excludes non-default backgrounds/*.webp from eager STATIC_ASSETS precache'
  );

  const savedDoc = global.document;
  const savedWin = global.window;
  const savedRaf = global.requestAnimationFrame;
  const savedCancelRaf = global.cancelAnimationFrame;
  const savedDb = global.db;
  try {
    const navBank = createMockElement('li'); navBank.dataset.view = 'bank';
    const navDash = createMockElement('li'); navDash.dataset.view = 'dashboard';
    const secDash = createMockElement('section', 'view-dashboard'); secDash.classList.add('view-section', 'active');
    const secBank = createMockElement('section', 'view-bank'); secBank.classList.add('view-section');
    const titleEl = createMockElement('span');

    global.window = { scrollTo() {}, matchMedia: () => ({ matches: true }) };
    global.db = { revision: 1 };
    global.document = {
      documentElement: createMockElement('html'),
      body: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
      querySelectorAll: (sel) => {
        if (sel === '.nav-item') return [navDash, navBank];
        if (sel === '.view-section') return [secDash, secBank];
        return [];
      },
      querySelector: (sel) => (sel === '.topbar-title' ? titleEl : null),
      getElementById: (id) => (id === 'view-bank' ? secBank : id === 'view-dashboard' ? secDash : null)
    };

    const rafQueue = [];
    global.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };
    global.cancelAnimationFrame = () => {};

    let bankRenderCount = 0;
    let resumeCount = 0;
    const navApp = Object.create(App);
    navApp.currentView = 'dashboard';
    navApp._viewRendered = { dashboard: true, decks: false, bank: false, stats: false };
    navApp._renderedViewRevision = { dashboard: 1, decks: 0, bank: 0, stats: 0 };
    navApp._disconnectBankObservers = () => {};
    navApp.arrivePage = () => {};
    navApp.observeArriveGroups = () => {};
    navApp.renderQuestionBank = async () => {
      bankRenderCount++;
      navApp._viewRendered.bank = true;
      navApp._renderedViewRevision.bank = 1;
    };
    navApp._resumeBankInfiniteScroll = () => { resumeCount++; };

    // Cold switch -> active state & view reveal happen immediately in frame 0 before heavy hydration runs
    navApp.navigateTo('bank');
    assert(navBank.classList.contains('active') && secBank.classList.contains('active'),
      '[D3-Nav-1] Frame-0 updates active sidebar item and shows #view-bank immediately');
    assert.strictEqual(bankRenderCount, 0,
      '[D3-Nav-2] Cold tab switch defers heavy renderQuestionBank() to rAF');
    assert.strictEqual(rafQueue.length, 1, '[D3-Nav-3] 1 hydration rAF queued');
    rafQueue.shift()();
    assert.strictEqual(bankRenderCount, 1, '[D3-Nav-4] Deferred rAF hydrates #view-bank');

    // Warm switch back -> resumes infinite scroll synchronously with 0ms re-render
    navApp.navigateTo('dashboard');
    navApp.navigateTo('bank');
    assert.strictEqual(resumeCount, 1, '[D3-Nav-5] Warm re-entry resumes Bank infinite scroll immediately');
    assert.strictEqual(bankRenderCount, 1, '[D3-Nav-6] Warm re-entry preserves 0ms render cache');
  } finally {
    global.document = savedDoc;
    global.window = savedWin;
    global.requestAnimationFrame = savedRaf;
    global.cancelAnimationFrame = savedCancelRaf;
    global.db = savedDb;
  }
});

test('[Wave D3-6] Visual & Motion Root-Cause Guards (Anti-FOUC, Smooth Arrive, Cram Switch, Slider, Modal Inputs)', () => {
  const indexHtml = readProjectFile('index.html');
  const bootJs = readProjectFile('js/boot.js');
  const arriveJs = readProjectFile('js/modules/arrive.js');
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');

  // 1. Zero purple FOUC: no unscoped body purple token override & boot suppresses transitions + syncs body dataset
  const tokensLayer = themeCss.slice(themeCss.indexOf('@layer tokens'), themeCss.indexOf('@layer base'));
  assert(!/\n\s*body\s*\{\s*--lg-card-rest-bg:/i.test(tokensLayer),
    '[D3-Fix-1] theme.css @layer tokens has no unscoped body purple --lg-card-rest-bg override');
  assert(bootJs.includes("rootEl.classList.add('theme-switching')") && bootJs.includes('document.body.dataset.theme = theme'),
    '[D3-Fix-2] boot.js suppresses initial boot transitions and syncs body.dataset.theme');

  // 2. Zero arrive frame-0 flash & zero animationend class-toggle snap
  assert(arriveJs.includes("it.classList.add('arrive-item', 'arrive-pending')") && !arriveJs.includes("addEventListener('animationend'"),
    '[D3-Fix-3] arrive.js hides pending items before first paint and avoids animationend class-toggle layer snap');
  assert(styleCss.includes('.arrive-item.arrive-pending') && styleCss.includes('.deck-card.arrive-item'),
    '[D3-Fix-4] style.css defines .arrive-item.arrive-pending and stabilizes content-visibility on arrived cards');

  // 3. Clean .cram-mode-switch without white-orange input clobber
  assert(styleCss.includes('[data-theme="white-orange"] input:not([type="checkbox"]):not([type="radio"]):not([type="range"])'),
    '[D3-Fix-5] white-orange input rule excludes checkboxes, radios, and range sliders');
  assert(styleCss.includes('.cram-mode-switch:checked') && styleCss.includes('var(--accent-primary, var(--accent))'),
    '[D3-Fix-6] .cram-mode-switch uses clean accent track and elevated white thumb');

  // 4. Separate WebKit/Firefox slider track selectors & centered thumb
  assert(!/::-webkit-slider-runnable-track[^\{]*::-moz-range-track/.test(styleCss),
    '[D3-Fix-7] ::-webkit-slider-runnable-track and ::-moz-range-track are never combined in one selector list');
  assert(styleCss.includes('margin-top: calc((8px - 20px) / 2);'),
    '[D3-Fix-8] ::-webkit-slider-thumb is mathematically centered on the 8px track');

  // 5. Zero broken var(--primary) / native blue checkboxes & radios in #modal-exam-setup
  assert(!indexHtml.includes('accent-color: var(--primary)'),
    '[D3-Fix-9] index.html removes undefined var(--primary) from exam modal inputs');
  assert(styleCss.includes('.modal-overlay input[type="radio"]') && styleCss.includes('.modal-overlay input[type="checkbox"]:not(.cram-mode-switch)'),
    '[D3-Fix-10] style.css themes modal checkboxes and radios with active theme accent tokens');

  // 6. Reload anti-FOUC: Hero boot-settled (keeps Easter Egg fallback) + synchronous sidebar-collapsed
  assert(
    indexHtml.includes('id="view-dashboard" class="view-section active boot-settled"') &&
    indexHtml.includes('TÔI') && indexHtml.includes('NGU') && indexHtml.includes('BẠN CŨNG THẾ') &&
    styleCss.includes('.view-section.active:not(.boot-settled)') &&
    styleCss.includes('html.sidebar-collapsed .app-sidebar') &&
    bootJs.includes("rootEl.classList.add('sidebar-collapsed')") &&
    bootJs.includes('mindsparks_sidebar_collapsed') &&
    arriveJs.includes("viewEl.classList.remove('boot-settled')") &&
    arriveJs.includes("container.classList.contains('boot-settled')"),
    '[D3-Fix-11] Reload anti-FOUC settles initial Hero opacity and collapsed sidebar synchronously while preserving Easter Egg text'
  );
});

test('[Wave D3-7] Editorial Scrims, High-Opacity Tonal Surfaces & Hero Typography Hierarchy', () => {
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');

  // 1. Theme-scoped atmospheric wallpaper scrims with transparent unscoped base (zero purple FOUC)
  const baseLayer = styleCss.slice(styleCss.indexOf('@layer base'), styleCss.indexOf('@layer layout'));
  const baseAfterMatch = baseLayer.match(/#bg-layer::after\s*\{[\s\S]*?\}/);
  assert(baseAfterMatch && baseAfterMatch[0].includes('background: transparent;'),
    '[D3-UI-1] Unscoped #bg-layer::after remains transparent to prevent purple FOUC');
  assert(
    styleCss.includes('radial-gradient(ellipse 85% 65% at 50% 8%, rgba(16, 11, 28, 0.24) 0%, rgba(10, 7, 18, 0.54) 62%, rgba(8, 5, 15, 0.68) 100%)') &&
    styleCss.includes('radial-gradient(ellipse 85% 65% at 50% 8%, rgba(10, 10, 12, 0.28) 0%, rgba(7, 7, 9, 0.58) 64%, rgba(5, 5, 7, 0.72) 100%)') &&
    styleCss.includes('linear-gradient(180deg, rgba(252, 248, 244, 0.55) 0%, rgba(248, 242, 236, 0.78) 100%)') &&
    styleCss.includes('linear-gradient(145deg, rgba(28, 20, 50, 0.44) 0%, rgba(18, 13, 34, 0.38) 100%)') &&
    styleCss.includes('linear-gradient(145deg, rgba(22, 22, 26, 0.44) 0%, rgba(12, 12, 16, 0.38) 100%)') &&
    styleCss.includes('linear-gradient(145deg, rgba(255, 253, 250, 0.74) 0%, rgba(252, 245, 237, 0.68) 100%)'),
    '[D3-UI-2] Theme-scoped breathing atmospheric scrims and luminous hero glass configured for violet-rose, monochrome, and white-orange'
  );

  // 2. High-opacity tonal study surfaces & 144Hz scroll perf guard
  const themesLayer = styleCss.slice(styleCss.indexOf('@layer themes'), styleCss.indexOf('@layer perf'));
  for (const sel of ['.deck-card', '.mode-card', '.bank-card', '.bank-card-item', '.import-card', '.stats-card', '.settings-card', '.editorial-stat-card']) {
    assert(themesLayer.includes(sel), `[D3-UI-3] Tonal surface rules cover ${sel}`);
  }
  assert(
    themesLayer.includes('rgba(24, 18, 44, 0.80)') &&
    themesLayer.includes('rgba(24, 16, 44, 0.18)') &&
    themesLayer.includes('rgba(216, 180, 254, 0.52)') &&
    themesLayer.includes('rgba(18, 18, 22, 0.80)') &&
    themesLayer.includes('rgba(20, 20, 26, 0.18)') &&
    themesLayer.includes('rgba(255, 255, 255, 0.48)') &&
    themesLayer.includes('rgba(14, 18, 22, 0.80)') &&
    themesLayer.includes('rgba(12, 18, 18, 0.18)') &&
    themesLayer.includes('rgba(52, 211, 153, 0.48)') &&
    themesLayer.includes('rgba(255, 251, 247, 0.94)') &&
    themesLayer.includes('rgba(180, 115, 68, 0.14)') &&
    themesLayer.includes('isolation: isolate;') &&
    themesLayer.includes('inset: 22% -12% -12%;') &&
    themesLayer.includes('filter: blur(15px);') &&
    themesLayer.includes('rgb(254 50 0 / 0.85)') &&
    themesLayer.includes('animation: m3-feature-flame 4.5s ease-in-out infinite;') &&
    styleCss.includes('@keyframes m3-feature-flame') &&
    !/\)\s+:/.test(styleCss) &&
    themesLayer.includes('rgba(249, 87, 22, 0.12)') &&
    themesLayer.includes('color: #1c1917;'),
    '[D3-UI-4] Dark themes rest matte (0.76-0.80) and pop luminous clear-glass on hover (0.16-0.22); white-orange clones Modulify .feature-flame ::before glow with dark upper text, on-tone deck CTAs, restored stat-card hover, minifier-safe selectors, and restrained reading-card glow'
  );
  const perfLayer = styleCss.slice(styleCss.indexOf('@layer perf'), styleCss.indexOf('@layer utilities'));
  assert(
    perfLayer.includes('.import-card') &&
    perfLayer.includes('.editorial-stat-card') &&
    perfLayer.includes('backdrop-filter: none;') &&
    perfLayer.includes('content-visibility: auto;'),
    '[D3-UI-5] @layer perf preserves backdrop-filter: none and content-visibility: auto on cards/lists'
  );

  // 3. Bold Display Hero typography for dark themes, Montserrat 900 + Playfair italic 600 accent for white-orange, tight stage & M3E theme cards
  const baseHeroAccent = (styleCss.match(/\n\s*\.hero-title-accent\s*\{[\s\S]*?\}/) || [''])[0];
  const darkHeroAccent = (styleCss.match(/html\[data-theme="(?:violet-rose|monochrome)"\][^\{]*\.hero-title-accent[\s\S]*?\}/g) || []).join('\n');
  assert(
    styleCss.includes('font-family: var(--font-poster);') &&
    styleCss.includes('font-weight: 900;') &&
    !baseHeroAccent.includes('Playfair Display') &&
    !baseHeroAccent.includes('font-style: italic;') &&
    !darkHeroAccent.includes('Playfair Display') &&
    !darkHeroAccent.includes('font-style: italic;') &&
    themeCss.includes('--hero-accent-color: #f472b6;') &&
    themeCss.includes('--hero-accent-bg: #ffffff;') &&
    /html\[data-theme="white-orange"\] \.hero-title,[\s\S]{0,120}#hero-title \.hero-title-main[\s\S]{0,260}Montserrat[\s\S]{0,120}font-weight:\s*900;/.test(themeCss) &&
    /html\[data-theme="white-orange"\] #hero-title \.hero-title-accent[\s\S]{0,200}Playfair Display[\s\S]{0,120}font-weight:\s*600;[\s\S]{0,80}font-style:\s*italic;/.test(themeCss) &&
    styleCss.includes('min-height: calc(100dvh - 86px);') &&
    styleCss.includes('justify-content: center;'),
    '[D3-UI-6] Hero uses bold Display (900) on dark themes, Montserrat 900 + Playfair italic 600 on white-orange, and full-viewport centered stage'
  );
  assert(
    styleCss.includes('.m3e-theme-grid') &&
    styleCss.includes('.m3e-theme-card') &&
    !styleCss.includes('#theme-energy-chamber'),
    '[D3-UI-6b] Settings replaces Energy Wave chamber with full-bleed M3E Theme Cards'
  );
  assert(
    styleCss.includes('font-variant-numeric: tabular-nums;') &&
    styleCss.includes('--fs-2xs: 0.68rem;') &&
    styleCss.includes('font-size: var(--fs-2xs);') &&
    styleCss.includes('letter-spacing: 0.09em;'),
    '[D3-UI-7] Editorial stat cards use tabular-nums KPI numerals and tracked 0.68rem uppercase labels'
  );

  // 4. CSS governance parity
  const totalImportant = (themeCss.match(/!important/g) || []).length + (styleCss.match(/!important/g) || []).length;
  assert(totalImportant <= 67, `[D3-UI-8] Total !important stays <= 67 (actual: ${totalImportant})`);
  assert(!/z-index\s*:\s*(?:999|[1-9]\d{3,})/.test(styleCss) && !/z-index\s*:\s*(?:999|[1-9]\d{3,})/.test(themeCss),
    '[D3-UI-9] Zero z-index >= 999');
});

test('[Wave D3-8] Final M3E Polish (White-Orange Montserrat 900, 4 M3E Theme Cards + 7-Shape Morph, Topbar Squircle Toggle, Auto-FPS Hysteresis & Manual Lock)', () => {
  const indexHtml = readProjectFile('index.html');
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');
  const settingsJs = readProjectFile('js/modules/settings.js');
  const eventsJs = readProjectFile('js/modules/events.js');
  const perfCfg = require(path.join(ROOT_DIR, 'js/perf-config.js'));

  // 1. White-orange black hero text -> Montserrat 900 + Playfair Display italic 600 orange accent
  assert(
    /html\[data-theme="white-orange"\] \.editorial-hero-stage \.hero-title-main,[\s\S]{0,220}Montserrat[\s\S]{0,120}font-weight:\s*900;/.test(styleCss) &&
    /html\[data-theme="white-orange"\] \.editorial-hero-stage \.hero-title-accent,[\s\S]{0,220}Playfair Display[\s\S]{0,120}font-style:\s*italic;[\s\S]{0,80}font-weight:\s*600;/.test(styleCss) &&
    /html\[data-theme="white-orange"\] \.hero-title-main, html\[data-theme="white-orange"\] \.hero-title-sub[\s\S]{0,220}Montserrat[\s\S]{0,120}font-weight:\s*900;/.test(themeCss),
    '[D3-M3E-1] white-orange hero base text uses Montserrat 900 while accent keeps Playfair Display italic 600'
  );

  // 2. Verbatim M3E spring tokens & @supports fallback inside @layer tokens
  const tokensBlock = styleCss.slice(styleCss.indexOf('@layer tokens'), styleCss.indexOf('@layer base'));
  assert(
    tokensBlock.includes('--md-spring-fast-spatial-dur: 360ms;') &&
    tokensBlock.includes('--md-spring-default-spatial-dur: 435ms;') &&
    tokensBlock.includes('--md-spring-fast-effects-dur: 150ms;') &&
    tokensBlock.includes('1.0944 39.5%') &&
    tokensBlock.includes('1.0147 64.8%') &&
    tokensBlock.includes('0.9953 99.8%') &&
    tokensBlock.includes('--md-loading-step-rot-ease: cubic-bezier(0.24, 0, 0.68, 0.91);') &&
    tokensBlock.includes('@supports not (animation-timing-function: linear(0, 1))') &&
    tokensBlock.includes('cubic-bezier(0.42, 1.67, 0.21, 0.90)'),
    '[D3-M3E-2] Verbatim M3E spring tokens and @supports fallback live inside @layer tokens'
  );

  // 3. 4 Full-bleed M3E theme cards with unified SoftBurst resting shape & 7-shape morph only on active/hover
  const cardShapeMatches = indexHtml.match(/<path class="m3-loading-shape" d="([^"]+)"/g) || [];
  assert.strictEqual(cardShapeMatches.length, 4, '[D3-M3E-3] All 4 theme cards render 44x44 M3E morphing SVG emblem');
  assert(cardShapeMatches.every(m => m === cardShapeMatches[0]) && cardShapeMatches[0].includes('M24.0 10.5 C25.0 10.5 25.9 8.2'),
    '[D3-M3E-4] All 4 M3E theme cards rest on identical 0% SoftBurst path');
  assert(
    !indexHtml.includes('theme-energy-wave-chamber') &&
    !indexHtml.includes('theme-energy-slider') &&
    !settingsJs.includes('_waveLUT') &&
    !eventsJs.includes('select-theme-wave') &&
    styleCss.includes('border-radius: 18px;') &&
    styleCss.includes('border-radius: 24px;') &&
    styleCss.includes('border-radius: 30px;') &&
    styleCss.includes('.m3e-theme-card.active .m3-loading-shape,') &&
    styleCss.includes('.m3e-theme-card:hover .m3-loading-shape,') &&
    styleCss.includes('.m3e-theme-card:focus-visible .m3-loading-shape {') &&
    styleCss.includes('animation: m3-spin-global 4666ms linear infinite;') &&
    styleCss.includes('animation: m3-step-rot 2600ms var(--md-loading-step-rot-ease) infinite;') &&
    styleCss.includes('animation: m3-morph-7 4550ms var(--md-loading-morph-ease) infinite;'),
    '[D3-M3E-5] Energy Wave canvas/LUT removed; 7-shape morph activates strictly on active or :hover'
  );

  // Check all 7 stops in @keyframes m3-morph-7 verbatim
  const morphStart = styleCss.indexOf('@keyframes m3-morph-7');
  const morphBlock = styleCss.slice(morphStart);
  ['0%, 100%', '14.286%', '28.571%', '42.857%', '57.143%', '71.429%', '85.714%'].forEach(stop => {
    assert(morphBlock.includes(stop), `[D3-M3E-6] @keyframes m3-morph-7 includes verbatim ${stop} stop`);
  });
  assert(
    styleCss.includes('body.perf-lite .m3-loading-shape') &&
    styleCss.includes('html[data-anim="off"] .m3-loading-shape') &&
    /\.m3-loading-spin,\s*\.m3-loading-step-rot,\s*\.m3-loading-shape\s*\{\s*animation:\s*none;/.test(styleCss),
    '[D3-M3E-7] Reduced motion, perf-lite, and data-anim="off" stop M3E 7-shape morph'
  );

  // 4. Top-right .theme-icon-btn circle -> squircle spring morph
  const iconBtnStart = styleCss.search(/\r?\n\s*\.theme-icon-btn\s*\{/);
  const iconBtnRule = styleCss.slice(iconBtnStart, styleCss.indexOf('.theme-icon-btn:hover', iconBtnStart));
  const iconBtnActiveRule = styleCss.slice(styleCss.indexOf('.theme-icon-btn.active {', iconBtnStart), styleCss.indexOf('.theme-icon-btn svg', iconBtnStart));
  assert(
    iconBtnRule.includes('border-radius: calc(var(--btn-h) / 2);') &&
    !iconBtnRule.includes('9999px') &&
    iconBtnRule.includes('--md-spring-fast-spatial-dur') &&
    iconBtnActiveRule.includes('border-radius: 10px;'),
    '[D3-M3E-8] Top-right .theme-icon-btn morphs from calc(var(--btn-h) / 2) circle to 10px squircle via M3E fast spatial spring'
  );

  // 5. FPS-Threshold Adaptive Auto Performance Mode (default auto, 0 idle rAF, hysteresis, manual lock)
  assert(
    perfCfg.FPS_GOOD_THRESHOLD === 50 &&
    perfCfg.FPS_LOW_THRESHOLD === 40 &&
    perfCfg.FPS_LOW_CONSECUTIVE_WINDOWS === 2,
    '[D3-FPS-1] Auto-FPS thresholds match >=50 good, <40 low, 2 consecutive windows'
  );

  // 5a. Interaction-only sampling: 0 idle rAF + burst auto-stops after idle timeout
  let rafQueue = new Map();
  let nextRafId = 1;
  let fakeNow = 1000;
  let mode = 'auto';
  let downgradeCalls = [];
  const monitor = perfCfg.createAutoFpsMonitor({
    getMode: () => mode,
    onDowngrade: (info) => downgradeCalls.push(info),
    requestAnimationFrame: (cb) => { const id = nextRafId++; rafQueue.set(id, cb); return id; },
    cancelAnimationFrame: (id) => { rafQueue.delete(id); },
    now: () => fakeNow,
    isHidden: () => false,
    windowMs: 400,
    interactionBurstMs: 500,
    minSamplesPerWindow: 4
  });

  assert.strictEqual(rafQueue.size, 0, '[D3-FPS-2] Zero idle rAF loops before user interaction');
  assert.strictEqual(monitor.notifyInteraction(1000), true, '[D3-FPS-3] Interaction starts FPS burst');
  assert.strictEqual(rafQueue.size, 1, '[D3-FPS-4] One rAF callback queued on active interaction');

  // Advance past interactionBurstMs without further interaction -> loop stops cleanly
  const firstCb = Array.from(rafQueue.values())[0];
  rafQueue.clear();
  fakeNow = 1650;
  firstCb(1650);
  assert.strictEqual(rafQueue.size, 0, '[D3-FPS-5] FPS sampler stops itself when interaction burst goes idle');
  assert.strictEqual(monitor.getState().running, false, '[D3-FPS-6] Monitor running=false at idle');

  // 5b. Hysteresis: >= 50 FPS stays full; single < 40 FPS window + recovery does NOT downgrade; 2 consecutive < 40 FPS windows downgrades
  let r = monitor.recordWindowFps(58);
  assert(!r.downgraded && r.lowStreak === 0, '[D3-FPS-7] >=50 FPS stays in full quality');
  r = monitor.recordWindowFps(34);
  assert(!r.downgraded && r.lowStreak === 1 && downgradeCalls.length === 0, '[D3-FPS-8] Single <40 FPS window does not flap to lite');
  r = monitor.recordWindowFps(52);
  assert(!r.downgraded && r.lowStreak === 0 && downgradeCalls.length === 0, '[D3-FPS-9] Recovery >=50 FPS resets lowStreak');
  monitor.recordWindowFps(35);
  r = monitor.recordWindowFps(32);
  assert(r.downgraded && downgradeCalls.length === 1 && monitor.getState().autoDowngraded === true,
    '[D3-FPS-10] 2 consecutive <40 FPS windows triggers auto-downgrade');
  assert.strictEqual(monitor.notifyInteraction(2000), false, '[D3-FPS-11] Once downgraded, sampler stays idle (0 rAF)');

  // 5c. Tab-pause > 250ms delta does not count as low FPS
  monitor.reset();
  rafQueue.clear();
  fakeNow = 3000;
  monitor.notifyInteraction(3000);
  const stepFrame = (t) => {
    fakeNow = t;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    entries.forEach(([, cb]) => cb(t));
  };
  stepFrame(3000);
  stepFrame(3020);
  // Long tab switch gap (400ms > 250ms maxFrameDtMs) resets window cleanly
  monitor.notifyInteraction(3420);
  stepFrame(3420);
  assert.strictEqual(monitor.getState().lowStreak, 0, '[D3-FPS-12] Long >250ms frame gap ignored without incrementing lowStreak');
  monitor.stop();

  // 5d. Manual lock ('full' / 'lite') in Settings prevents auto-downgrade
  const savedDoc = global.document;
  const savedWin = global.window;
  const savedLS = global.localStorage;
  const savedPerfCfg = global.PERF_CONFIG;
  try {
    const store = new Map();
    const bodyClasses = new Set();
    const badgeEl = createMockElement('span', 'perf-tier-resolved-badge');
    const mockBtns = ['auto', 'full', 'lite'].map(t => {
      const b = createMockElement('button');
      b.classList.add('perf-tier-btn');
      b.dataset.tier = t;
      return b;
    });
    global.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v))
    };
    global.document = {
      documentElement: createMockElement('html'),
      body: {
        dataset: {},
        classList: {
          add: (...cs) => cs.forEach(c => bodyClasses.add(c)),
          remove: (...cs) => cs.forEach(c => bodyClasses.delete(c)),
          contains: (c) => bodyClasses.has(c)
        }
      },
      getElementById: (id) => (id === 'perf-tier-resolved-badge' ? badgeEl : null),
      querySelectorAll: (sel) => (sel === '.perf-tier-btn[data-tier]' ? mockBtns : []),
      addEventListener() {}
    };
    global.window = { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} };
    global.PERF_CONFIG = perfCfg;

    // Default auto on high-spec -> full
    const fpsApp = Object.create(App);
    fpsApp._perfTierListenersBound = false;
    fpsApp._autoFpsListenersBound = false;
    fpsApp._fpsAutoDowngraded = false;
    fpsApp._fpsMonitor = null;
    fpsApp.syncAnimSpeedUI = () => {};
    Object.defineProperty(global, 'navigator', { value: { hardwareConcurrency: 8, deviceMemory: 16 }, configurable: true });
    assert.strictEqual(fpsApp.applyPerfTier(), 'full', '[D3-FPS-13] Default auto mode on strong hardware resolves to full');

    // Simulate manual lock to 'full' -> auto FPS monitor refuses to downgrade
    fpsApp.setPerfTier('full');
    const lockedMonitor = perfCfg.createAutoFpsMonitor({
      getMode: () => perfCfg.getPerfTierPreference(),
      onDowngrade: () => { fpsApp._fpsAutoDowngraded = true; fpsApp.applyPerfTier(); },
      requestAnimationFrame: () => 1
    });
    assert.strictEqual(lockedMonitor.notifyInteraction(5000), false, '[D3-FPS-14] Manual "full" lock disables interaction FPS rAF');
    lockedMonitor.recordWindowFps(20);
    const lockRes = lockedMonitor.recordWindowFps(15);
    assert(lockRes.locked && !lockRes.downgraded && !bodyClasses.has('perf-lite'),
      '[D3-FPS-15] Manual "full" lock cannot be auto-downgraded by low FPS');

    // Switch back to 'auto', simulate 2 low-FPS windows -> downgrades to perf-lite and updates Settings badge
    fpsApp.setPerfTier('auto');
    lockedMonitor.reset();
    lockedMonitor.recordWindowFps(30);
    lockedMonitor.recordWindowFps(28);
    assert(bodyClasses.has('perf-lite') && badgeEl.textContent.includes('Tự động hạ do FPS thấp'),
      '[D3-FPS-16] Auto mode downgrades to perf-lite after 2 low-FPS windows and updates Settings badge');

    // Manual 'lite' lock stays lite
    fpsApp.setPerfTier('lite');
    assert(bodyClasses.has('perf-lite') && store.get('tinhminh_perf_tier') === 'lite',
      '[D3-FPS-17] Manual "lite" lock enforces perf-lite');
  } finally {
    global.document = savedDoc;
    global.window = savedWin;
    global.localStorage = savedLS;
    global.PERF_CONFIG = savedPerfCfg;
  }
});

test('[Wave D3-9] Final 4-Point UI Polish (Full-Width Settings + 4-Col Theme Grid, Circle+Icon Emblem, Full-Viewport Hero, Zero Purple Hover Leak)', () => {
  const indexHtml = readProjectFile('index.html');
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');

  // 1. #view-settings full-width container + 4-column desktop #settings-theme-grid collapsing to 2x2 < 860px
  const settingsSec = indexHtml.slice(indexHtml.indexOf('id="view-settings"'), indexHtml.indexOf('id="view-settings"') + 320);
  assert(
    settingsSec.includes('class="settings-container"') && !settingsSec.includes('max-width: 780px'),
    '[D3-Polish-1] #view-settings removes cramped inline max-width: 780px wrapper'
  );
  assert(
    styleCss.includes('html body #view-settings, html body #view-settings > div') &&
    !styleCss.includes('min-width: min(100%, 1020px)'),
    '[D3-Polish-2] #view-settings matches full desktop width of Dashboard, Decks, Bank, and Stats'
  );
  const themeGridRule = styleCss.slice(styleCss.indexOf('.m3e-theme-grid {'), styleCss.indexOf('.m3e-theme-card {'));
  assert(
    themeGridRule.includes('grid-template-columns: repeat(4, minmax(0, 1fr));') &&
    themeGridRule.includes('@media (max-width: 859.98px)') &&
    themeGridRule.includes('grid-template-columns: repeat(2, minmax(0, 1fr));'),
    '[D3-Polish-3] #settings-theme-grid renders 4 columns on desktop (>=860px) and 2x2 below 860px'
  );

  // 2. Theme card emblem: clean circle + upright centered signature icon at rest; 7-shape morph cross-fades behind icon on active/hover
  const emblemIcons = indexHtml.match(/class="m3e-theme-emblem-icon"/g) || [];
  assert.strictEqual(emblemIcons.length, 4, '[D3-Polish-4] All 4 theme cards embed upright centered signature SVG icons');
  assert(
    styleCss.includes('.m3e-theme-emblem-wrap::before') &&
    styleCss.includes('border-radius: 50%;') &&
    styleCss.includes('.m3e-theme-emblem-icon {') &&
    styleCss.includes('z-index: 2;') &&
    styleCss.includes('.m3e-theme-card.active .m3e-theme-emblem,') &&
    styleCss.includes('.m3e-theme-card:hover .m3e-theme-emblem,') &&
    styleCss.includes('.m3e-theme-card:focus-visible .m3e-theme-emblem {') &&
    styleCss.includes('transform: scale(1) rotate(0deg);') &&
    styleCss.includes('var(--md-spring-fast-spatial-dur, 360ms) var(--md-spring-fast-spatial-ease) 60ms') &&
    styleCss.includes('transform: scale(0.35) rotate(-25deg);') &&
    styleCss.includes('--md-spring-default-effects-ease:') &&
    styleCss.includes('opacity 220ms var(--md-spring-default-effects-ease) 0ms,') &&
    styleCss.includes('transform 240ms var(--md-spring-default-effects-ease) 0ms;') &&
    styleCss.includes('body.perf-lite .m3e-theme-card.active .m3e-theme-emblem-wrap::before') &&
    styleCss.includes('body.perf-lite .m3e-theme-card.active .m3e-theme-emblem-icon,'),
    '[D3-Polish-5] Theme emblem rests as clean circle + upright icon and implodes icon with micro-twist on active/hover/focus-visible while morphing 7-shape badge, with perf-lite/reduced-motion bypass'
  );

  // 3. Full-viewport centered Hero Stage across all themes
  const heroStageRule = styleCss.slice(styleCss.indexOf('.editorial-hero-stage {'), styleCss.indexOf('.editorial-quote-canvas {'));
  assert(
    heroStageRule.includes('min-height: calc(100dvh - 86px);') &&
    heroStageRule.includes('display: flex;') &&
    heroStageRule.includes('flex-direction: column;') &&
    heroStageRule.includes('justify-content: center;') &&
    heroStageRule.includes('margin-bottom: 36px;'),
    '[D3-Polish-6] .editorial-hero-stage fills initial desktop viewport centered with zero bottom peek'
  );

  // 4. Zero residual purple hover shadow/glow on Hero in ASCII, Monochrome, White-Orange & unscoped :root
  const purpleShadowRe = /(192,\s*132,\s*252|168,\s*85,\s*247|139,\s*92,\s*246|232,\s*121,\s*249|147,\s*51,\s*234|216,\s*180,\s*254)/;
  const rootHeroHoverMatch = themeCss.match(/:root\s+\.hero-card:hover[^\{]*\{[\s\S]*?\}/);
  assert(
    rootHeroHoverMatch && !purpleShadowRe.test(rootHeroHoverMatch[0]) && rootHeroHoverMatch[0].includes('var(--hero-hover-shadow'),
    '[D3-Polish-7] Unscoped :root .hero-card:hover uses var(--hero-hover-shadow) with zero hardcoded purple shadow'
  );
  const asciiHeroHoverStyle = styleCss.match(/html\[data-theme="ascii"\] \.hero-card:hover[\s\S]*?\}/);
  const asciiHeroHoverTheme = themeCss.match(/html\[data-theme="ascii"\] \.hero-card:hover[\s\S]*?\}/);
  const monoHeroHoverTheme = themeCss.match(/html\[data-theme="monochrome"\] \.hero-card:hover[\s\S]*?\}/);
  const woHeroHoverTheme = themeCss.match(/html\[data-theme="white-orange"\] \.hero-card:hover[\s\S]*?\}/);
  assert(
    asciiHeroHoverStyle && !purpleShadowRe.test(asciiHeroHoverStyle[0]) && asciiHeroHoverStyle[0].includes('var(--hero-hover-shadow)') &&
    asciiHeroHoverTheme && !purpleShadowRe.test(asciiHeroHoverTheme[0]) && asciiHeroHoverTheme[0].includes('var(--hero-hover-shadow)') &&
    monoHeroHoverTheme && !purpleShadowRe.test(monoHeroHoverTheme[0]) && monoHeroHoverTheme[0].includes('var(--hero-hover-shadow)') &&
    woHeroHoverTheme && !purpleShadowRe.test(woHeroHoverTheme[0]) && woHeroHoverTheme[0].includes('var(--hero-hover-shadow)'),
    '[D3-Polish-8] ASCII, Monochrome, and White-Orange hero hover rules use theme-scoped --hero-hover-shadow with zero purple leakage'
  );
  const asciiBlock = themeCss.slice(themeCss.indexOf('[data-theme="ascii"], html[data-theme="ascii"]'), themeCss.indexOf('body[data-theme="ascii"] {'));
  assert(
    asciiBlock.includes('--hero-hover-shadow:') && !purpleShadowRe.test(asciiBlock),
    '[D3-Polish-9] ASCII theme block defines emerald/neutral --hero-hover-shadow with zero purple values'
  );
});

test('[Wave D3-10] Native View Transitions API Circular Reveal on Theme Switch & Fallbacks', async () => {
  const styleCss = readProjectFile('css/style.css');
  const eventsJs = readProjectFile('js/modules/events.js');
  const asciiJs = readProjectFile('js/ascii-bg.js');

  // 1. CSS pseudo-element rules scoped to html.theme-transitioning in @layer perf
  const perfLayer = styleCss.slice(styleCss.indexOf('@layer perf'), styleCss.indexOf('@layer utilities'));
  assert(
    perfLayer.includes('html.theme-transitioning::view-transition-old(root),') &&
    perfLayer.includes('html.theme-transitioning::view-transition-new(root) {') &&
    perfLayer.includes('animation: none;') &&
    perfLayer.includes('mix-blend-mode: normal;') &&
    perfLayer.includes('z-index: 1;') &&
    perfLayer.includes('z-index: 2;'),
    '[D3-VT-1] @layer perf defines html.theme-transitioning view-transition old/new root stacking and blend rules'
  );

  // 2. Delegated set-theme action passes click event & triggerEl and AsciiBg exposes setTransitionPaused
  assert(
    eventsJs.includes("this.setTheme(ds.theme, { syncDefaultBg: true, event: e, triggerEl: el })") &&
    asciiJs.includes('setTransitionPaused(paused)'),
    '[D3-VT-2] events.js forwards click origin/triggerEl to setTheme and ascii-bg.js exposes setTransitionPaused'
  );

  const savedDoc = global.document;
  const savedWin = global.window;
  try {
    const htmlClasses = new Set();
    const bodyClasses = new Set();
    let hiddenFlag = false;
    let reducedMotionFlag = false;
    const animateCalls = [];
    const asciiPausedCalls = [];
    const transitions = [];

    const docEl = {
      _theme: 'violet-rose',
      getAttribute: (k) => (k === 'data-theme' ? docEl._theme : null),
      setAttribute: (k, v) => { if (k === 'data-theme') docEl._theme = String(v); },
      classList: {
        add: (c) => htmlClasses.add(c),
        remove: (c) => htmlClasses.delete(c),
        contains: (c) => htmlClasses.has(c)
      },
      animate: (keyframes, opts) => {
        animateCalls.push({ keyframes, opts });
        return { finished: Promise.resolve() };
      }
    };

    const makeDeferred = () => {
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      return { promise, resolve, reject };
    };

    global.document = {
      documentElement: docEl,
      body: {
        dataset: {},
        classList: {
          add: (c) => bodyClasses.add(c),
          remove: (c) => bodyClasses.delete(c),
          contains: (c) => bodyClasses.has(c)
        }
      },
      get hidden() { return hiddenFlag; },
      startViewTransition: (cb) => {
        const readyDef = makeDeferred();
        const finishedDef = makeDeferred();
        let skipped = false;
        cb();
        const t = {
          ready: readyDef.promise,
          finished: finishedDef.promise,
          _readyDef: readyDef,
          _finishedDef: finishedDef,
          skipTransition: () => {
            skipped = true;
            const err = new Error('Skipped');
            err.name = 'AbortError';
            readyDef.reject(err);
            finishedDef.reject(err);
          },
          get skipped() { return skipped; }
        };
        transitions.push(t);
        return t;
      }
    };

    global.window = {
      innerWidth: 1000,
      innerHeight: 800,
      matchMedia: () => ({ matches: reducedMotionFlag }),
      AsciiBg: {
        setTransitionPaused: (p) => asciiPausedCalls.push(p),
        start() {},
        stop() {}
      }
    };

    const vtApp = Object.create(App);
    vtApp._themeReqSeq = 0;

    // 3. Origin resolution: pointer, keyboard (0,0 -> rect center), explicit {x,y}, and viewport fallback
    assert.deepStrictEqual(
      vtApp.resolveThemeTransitionOrigin({ clientX: 120, clientY: 80 }),
      { x: 120, y: 80 },
      '[D3-VT-3] Pointer click resolves (clientX, clientY)'
    );
    assert.deepStrictEqual(
      vtApp.resolveThemeTransitionOrigin({
        clientX: 0,
        clientY: 0,
        currentTarget: { getBoundingClientRect: () => ({ left: 100, top: 40, width: 80, height: 40 }) }
      }),
      { x: 140, y: 60 },
      '[D3-VT-4] Keyboard activation (0,0) resolves trigger button center'
    );
    assert.deepStrictEqual(
      vtApp.resolveThemeTransitionOrigin({ x: 300, y: 200 }),
      { x: 300, y: 200 },
      '[D3-VT-5] Explicit {x, y} origin preserved'
    );
    assert.deepStrictEqual(
      vtApp.resolveThemeTransitionOrigin(null),
      { x: 500, y: 400 },
      '[D3-VT-6] Missing origin falls back to viewport center'
    );

    // 4. Fallback guards: same theme, perf-lite, reduced-motion, document.hidden, missing API
    assert.strictEqual(vtApp.shouldUseThemeViewTransition('violet-rose', 'violet-rose'), false, '[D3-VT-7] Skips when theme unchanged');
    assert.strictEqual(vtApp.shouldUseThemeViewTransition('violet-rose', 'ascii'), true, '[D3-VT-8] Enables View Transition on theme change');
    bodyClasses.add('perf-lite');
    assert.strictEqual(vtApp.shouldUseThemeViewTransition('violet-rose', 'ascii'), false, '[D3-VT-9] Skips View Transition in perf-lite');
    bodyClasses.delete('perf-lite');
    reducedMotionFlag = true;
    assert.strictEqual(vtApp.shouldUseThemeViewTransition('violet-rose', 'ascii'), false, '[D3-VT-10] Skips View Transition on prefers-reduced-motion');
    reducedMotionFlag = false;
    hiddenFlag = true;
    assert.strictEqual(vtApp.shouldUseThemeViewTransition('violet-rose', 'ascii'), false, '[D3-VT-11] Skips View Transition when document.hidden');
    hiddenFlag = false;
    const savedVT = global.document.startViewTransition;
    global.document.startViewTransition = undefined;
    assert.strictEqual(vtApp.shouldUseThemeViewTransition('violet-rose', 'ascii'), false, '[D3-VT-12] Skips View Transition when API unsupported');
    global.document.startViewTransition = savedVT;

    // 5. Circular reveal execution: pauses AsciiBg, adds theme-transitioning, animates clipPath, cleans up on finished
    let coreApplied = false;
    const t1 = vtApp.runThemeCircularReveal('violet-rose', 'ascii', () => { coreApplied = true; }, { x: 100, y: 100 }, 1);
    assert(coreApplied && htmlClasses.has('theme-transitioning'), '[D3-VT-13] Adds theme-transitioning and runs applyCore callback');
    assert.deepStrictEqual(asciiPausedCalls, [true], '[D3-VT-14] Pauses AsciiBg loop during reveal into ascii');
    t1._readyDef.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert.strictEqual(animateCalls.length, 1, '[D3-VT-15] Animates ::view-transition-new(root) on transition.ready');
    const expectedR = Math.hypot(900, 700);
    assert.deepStrictEqual(
      animateCalls[0].keyframes.clipPath,
      ['circle(0px at 100px 100px)', `circle(${expectedR}px at 100px 100px)`],
      '[D3-VT-16] Uses exact circle(0px -> endRadius) clipPath keyframes'
    );
    assert.deepStrictEqual(
      animateCalls[0].opts,
      { duration: 460, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' },
      '[D3-VT-17] Uses 460ms ease-out-expo curve on ::view-transition-new(root)'
    );
    t1._finishedDef.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert(!htmlClasses.has('theme-transitioning'), '[D3-VT-18] Removes theme-transitioning when transition.finished settles');
    assert.deepStrictEqual(asciiPausedCalls, [true, false], '[D3-VT-19] Resumes AsciiBg cleanly after transition finishes');

    // 6. Rapid overlapping click skips in-flight transition cleanly without unhandled AbortError or stale class
    const t2 = vtApp.runThemeCircularReveal('ascii', 'monochrome', () => {}, { x: 200, y: 200 }, 2);
    const t3 = vtApp.runThemeCircularReveal('monochrome', 'white-orange', () => {}, { x: 400, y: 300 }, 3);
    assert(t2.skipped && htmlClasses.has('theme-transitioning'), '[D3-VT-20] Overlapping reveal calls skipTransition on previous transition cleanly');
    await Promise.resolve();
    await Promise.resolve();
    assert(htmlClasses.has('theme-transitioning'), '[D3-VT-21] Aborted older transition does not strip theme-transitioning from newer transition');
    t3._finishedDef.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert(!htmlClasses.has('theme-transitioning'), '[D3-VT-22] Latest transition removes theme-transitioning cleanly on finish');
  } finally {
    global.document = savedDoc;
    global.window = savedWin;
  }
});

test('[Wave R3] worker.js _wRenderRichText mirrors KaTeX inline soft-break parity', () => {
  const { _wRenderRichText } = require(path.join(ROOT_DIR, 'js/worker.js'));
  const calls = [];
  const katexStub = {
    renderToString(code, opts) {
      calls.push({ code, displayMode: opts.displayMode });
      return `<span>${code}</span>`;
    }
  };
  _wRenderRichText('Inline $f(a, b) \\to \\min z, x = 1,2, y = 3$', katexStub);
  assert.strictEqual(calls.length, 1, '[R3-Worker-1] Renders inline KaTeX formula once');
  assert.strictEqual(calls[0].displayMode, false, '[R3-Worker-2] Inline formula sets displayMode=false');
  assert(calls[0].code.includes('\\to\\nobreak\\min'), '[R3-Worker-3] Inserts \\nobreak between \\to and \\min');
  assert(calls[0].code.includes('f(a, b)'), '[R3-Worker-4] Keeps comma inside parentheses intact');
  assert(calls[0].code.includes('x = 1,2,\\allowbreak y = 3'), '[R3-Worker-5] Preserves decimal 1,2 and inserts \\allowbreak after depth-0 comma');
});
