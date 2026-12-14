const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  loadLegacyGlobals,
  createAssertTracker
} = require('./helpers/test-env');

const { SRS } = loadLegacyGlobals();
const { minifyCss, minifyJs, validateJsSyntax, runBuild } = require(path.join(ROOT_DIR, 'scripts/build.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-g1a.test.js: ${tracker.getCount()}`);
});

test('[Wave G1a-1] esbuild minifyCss/minifyJs, @layer & ") :" preservation, dist bundle, package.json & jsconfig type-check', () => {
  // 1. CSS descendant selector `) :` and @layer preservation via esbuild
  const descendantCss = '@layer base, components; @layer base { .card:not(.disabled) :is(a, button):hover { color: #ff6b2b; } }';
  const minDescendant = minifyCss(descendantCss);
  assert(
    minDescendant.includes('.card:not(.disabled) :is(a,button):hover') ||
    minDescendant.includes('.card:not(.disabled) :is(a, button):hover'),
    '[G1a-1-1] esbuild minifyCss preserves descendant space in ") :"'
  );
  assert(
    minDescendant.startsWith('@layer base,components;'),
    '[G1a-1-2] esbuild minifyCss preserves @layer order declaration'
  );

  // 2. JS ESM syntax validation & minification
  const esmSample = 'import { x } from "./mod.js"; export const ratio = (x - 1) / 2; export const re = /foo\\/bar[a/b]/gi;';
  validateJsSyntax(esmSample, 'esm-sample.js');
  const minEsm = minifyJs(esmSample, 'esm-sample.js');
  assert(minEsm.includes('/foo\\/bar[a/b]/gi') && minEsm.includes('/2'), '[G1a-1-3] esbuild minifyJs preserves ESM, regex & division');

  let badThrown = false;
  try {
    validateJsSyntax('const broken = {;', 'broken.js');
  } catch (_) {
    badThrown = true;
  }
  assert(badThrown, '[G1a-1-4] validateJsSyntax rejects invalid JS syntax');

  // 3. Build output integrity (use existing dist/ if already built to avoid multi-process race, otherwise runBuild)
  const distBundlePath = path.join(ROOT_DIR, 'dist/js/app.bundle.js');
  const distIndexPath = path.join(ROOT_DIR, 'dist/index.html');
  const distSwPath = path.join(ROOT_DIR, 'dist/sw.js');
  if (!fs.existsSync(distBundlePath) || !fs.existsSync(distSwPath)) {
    runBuild();
  }

  assert(fs.existsSync(distBundlePath), '[G1a-1-5] dist/js/app.bundle.js exists');
  validateJsSyntax(fs.readFileSync(distBundlePath, 'utf8'), 'dist/js/app.bundle.js');

  const srcIndex = readProjectFile('index.html');
  const distIndex = fs.readFileSync(distIndexPath, 'utf8');
  assert(srcIndex.includes('./js/app.js') && !srcIndex.includes('./js/app.bundle.js'), '[G1a-1-6] Source index.html retains ./js/app.js for dev mode');
  assert(distIndex.includes('./js/app.bundle.js') && !distIndex.includes('./js/app.js'), '[G1a-1-7] dist/index.html rewrites module script to ./js/app.bundle.js');
  assert(!fs.existsSync(path.join(ROOT_DIR, 'dist/js/app.js')), '[G1a-1-8] Unbundled dist/js/app.js is excluded from dist/');
  assert(!fs.existsSync(path.join(ROOT_DIR, 'dist/js/modules')), '[G1a-1-9] Unbundled dist/js/modules/ is excluded from dist/');

  const distSwCode = fs.readFileSync(distSwPath, 'utf8');
  const swSandbox = { module: { exports: {} } };
  swSandbox.exports = swSandbox.module.exports;
  vm.runInNewContext(distSwCode, swSandbox, { filename: distSwPath });
  const distAssets = swSandbox.module.exports.STATIC_ASSETS;
  assert(
    Array.isArray(distAssets) &&
    distAssets.includes('./js/app.bundle.js') &&
    !distAssets.includes('./js/app.js') &&
    !distAssets.includes('./quotes.js') &&
    distAssets.every((u) => !u.startsWith('./js/modules/')),
    '[G1a-1-10] dist/sw.js STATIC_ASSETS replaces app.js + modules + quotes.js with ./js/app.bundle.js'
  );

  // 4. package.json & jsconfig.json + @ts-check headers
  const pkg = JSON.parse(readProjectFile('package.json'));
  assert(!pkg.dependencies, '[G1a-1-11] package.json has zero runtime dependencies');
  assert(Boolean(pkg.devDependencies?.esbuild), '[G1a-1-12] package.json lists esbuild in devDependencies');
  assert.strictEqual(pkg.engines?.node, '>=18.18.0', '[G1a-1-13] package.json engines.node >=18.18.0');

  const jsconfig = JSON.parse(readProjectFile('jsconfig.json'));
  assert.strictEqual(jsconfig.compilerOptions?.checkJs, false, '[G1a-1-14] jsconfig.json sets checkJs: false for opt-in @ts-check');
  assert.strictEqual(jsconfig.compilerOptions?.moduleResolution, 'bundler', '[G1a-1-15] jsconfig.json uses bundler moduleResolution');
  for (const rel of ['js/srs.js', 'js/app.js', 'js/modules/worker-client.js']) {
    const content = readProjectFile(rel);
    assert(content.startsWith('// @ts-check'), `[G1a-1-16] ${rel} enables // @ts-check`);
  }
});

test('[Wave G1a-2] Single-source SRS: js/worker.js has no duplicated SM-2 formula and delegates to js/srs.js', () => {
  const workerSrc = readProjectFile('js/worker.js');
  const srsSrc = readProjectFile('js/srs.js');
  assert(!workerSrc.includes('sm2Quality'), '[G1a-2-1] js/worker.js removes duplicated sm2Quality SM-2 formula');
  assert(workerSrc.includes("importScripts('./srs.js')"), '[G1a-2-2] js/worker.js loads ./srs.js via importScripts in Worker runtime');
  assert(srsSrc.includes('globalThis') && srsSrc.includes('module.exports'), '[G1a-2-3] js/srs.js attaches globalThis.SRS and exports for CJS');

  // Simulate browser Web Worker global scope with importScripts('./srs.js')
  const posted = [];
  const workerCtx = {
    Date,
    Math,
    Number,
    Map,
    Set,
    Array,
    Object,
    String,
    Error,
    importScripts: (relPath) => {
      const target = path.resolve(ROOT_DIR, 'js', relPath);
      const code = fs.readFileSync(target, 'utf8');
      vm.runInContext(code, workerCtx, { filename: target });
    },
    postMessage: (msg) => posted.push(msg)
  };
  workerCtx.self = workerCtx;
  workerCtx.globalThis = workerCtx;
  vm.createContext(workerCtx);
  vm.runInContext(workerSrc, workerCtx, { filename: path.join(ROOT_DIR, 'js/worker.js') });

  assert(workerCtx.SRS && typeof workerCtx.SRS.calculateNext === 'function', '[G1a-2-4] Worker VM resolves SRS via importScripts');

  const fixedNow = new Date(2026, 11, 14, 15, 0, 0, 0).getTime();
  const sampleCards = [
    { repetition: 0, interval: 0, easeFactor: 2.5, state: 'new' },
    { repetition: 1, interval: 1, easeFactor: 2.5, state: 'review' },
    { repetition: 5, interval: 22, easeFactor: 2.4, state: 'mastered' }
  ];
  let reqId = 1;
  for (const card of sampleCards) {
    for (const rating of [1, 2, 3, 4]) {
      posted.length = 0;
      workerCtx.onmessage({
        data: {
          id: reqId++,
          action: 'CALCULATE_SRS',
          payload: { currentSrs: card, rating, options: { fuzz: false, now: fixedNow } }
        }
      });
      assert.strictEqual(posted.length, 1, '[G1a-2-5] Worker posts single CALCULATE_SRS response');
      assert.strictEqual(posted[0].success, true, '[G1a-2-6] Worker CALCULATE_SRS succeeds');
      const expected = SRS.calculateNext(card, rating, { fuzz: false, now: fixedNow });
      assert.strictEqual(
        JSON.stringify(posted[0].result),
        JSON.stringify(expected),
        `[G1a-2-7] Worker CALCULATE_SRS byte-identical to SRS.calculateNext (rep=${card.repetition}, r=${rating})`
      );
    }
  }
});

test('[Wave G1a-3] Lean sw.js precache excludes heavy non-default assets & runtime-caches them on first fetch', async () => {
  const swPath = path.join(ROOT_DIR, 'sw.js');
  delete require.cache[require.resolve(swPath)];
  const { CACHE_VERSION_PREFIX, STATIC_ASSETS } = require(swPath);

  assert(
    /^tinhminhlakey-v4\.(21\.[1-9][0-9]*|2[2-9]\.[0-9]+|[3-9][0-9]\.[0-9]+)$/.test(CACHE_VERSION_PREFIX),
    '[G1a-3-1] sw.js CACHE_VERSION_PREFIX is tinhminhlakey-v4.21.1 or newer'
  );
  assert(STATIC_ASSETS.includes('./backgrounds/bg-2.webp'), '[G1a-3-2] sw.js precaches default ./backgrounds/bg-2.webp');
  assert(!STATIC_ASSETS.includes('./js/ascii-bg.js'), '[G1a-3-3] sw.js excludes ./js/ascii-bg.js from initial precache');
  assert(!STATIC_ASSETS.includes('./backgrounds/bg-noir-mono.webp'), '[G1a-3-4] sw.js excludes ./backgrounds/bg-noir-mono.webp from initial precache');
  assert(!STATIC_ASSETS.includes('./backgrounds/bg-white-orange.webp'), '[G1a-3-5] sw.js excludes ./backgrounds/bg-white-orange.webp from initial precache');

  for (const asset of STATIC_ASSETS) {
    const rel = asset === './' || asset === '/' ? 'index.html' : asset.replace(/^\.\//, '');
    const full = path.join(ROOT_DIR, rel);
    assert(fs.existsSync(full) && fs.statSync(full).isFile(), `[G1a-3-6] STATIC_ASSETS entry exists on disk: ${asset}`);
  }

  // Runtime SW fetch handler verification for lazy-loaded ascii-bg.js and non-default wallpaper
  const listeners = {};
  const cacheStore = new Map();
  let networkCalls = 0;
  const swSandbox = {
    URL,
    Promise,
    Response: { error: () => ({ status: 0, ok: false, type: 'error' }) },
    self: {
      location: { origin: 'http://127.0.0.1' },
      navigator: { onLine: true },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      skipWaiting: () => {},
      clients: { claim: () => Promise.resolve() }
    },
    caches: {
      open: async () => ({
        addAll: async () => {},
        put: async (req, res) => { cacheStore.set(typeof req === 'string' ? req : req.url, res); }
      }),
      match: async (req) => cacheStore.get(typeof req === 'string' ? req : req.url),
      keys: async () => [],
      delete: async () => true
    },
    fetch: async (req) => {
      networkCalls++;
      if (!swSandbox.self.navigator.onLine) throw new Error('Offline');
      const u = typeof req === 'string' ? req : req.url;
      return { status: 200, ok: true, type: 'basic', body: `LIVE:${u}`, clone() { return { ...this }; } };
    }
  };
  vm.runInNewContext(readProjectFile('sw.js'), swSandbox, { filename: 'sw.js' });

  const dispatchFetch = async (url) => {
    let responsePromise = null;
    const waits = [];
    listeners.fetch({
      request: { method: 'GET', url, mode: 'no-cors', headers: { get: () => '*/*' } },
      respondWith: (p) => { responsePromise = p; },
      waitUntil: (p) => { waits.push(p); }
    });
    const res = await responsePromise;
    await Promise.all(waits);
    return res;
  };

  const asciiUrl = 'http://127.0.0.1/js/ascii-bg.js';
  const monoBgUrl = 'http://127.0.0.1/backgrounds/bg-noir-mono.webp';

  const r1 = await dispatchFetch(asciiUrl);
  const r2 = await dispatchFetch(monoBgUrl);
  assert.strictEqual(r1.body, `LIVE:${asciiUrl}`, '[G1a-3-7] First online fetch returns live ascii-bg.js');
  assert.strictEqual(r2.body, `LIVE:${monoBgUrl}`, '[G1a-3-8] First online fetch returns live bg-noir-mono.webp');
  assert(cacheStore.has(asciiUrl) && cacheStore.has(monoBgUrl), '[G1a-3-9] Runtime cache stores ascii-bg.js and bg-noir-mono.webp');

  swSandbox.self.navigator.onLine = false;
  const r1Off = await dispatchFetch(asciiUrl);
  const callsAfterAsciiOffline = networkCalls;
  const r2Off = await dispatchFetch(monoBgUrl);
  assert.strictEqual(r1Off.body, `LIVE:${asciiUrl}`, '[G1a-3-10] Offline fetch serves cached ascii-bg.js via Network-First fallback');
  assert.strictEqual(r2Off.body, `LIVE:${monoBgUrl}`, '[G1a-3-11] Offline fetch serves cached bg-noir-mono.webp via Cache-First');
  assert.strictEqual(networkCalls, callsAfterAsciiOffline, '[G1a-3-12] Cached non-default wallpaper triggers 0 offline network calls');
});

test('[Wave G1a-4] BroadcastChannel multi-tab sync broadcasts once, avoids echo loops, defers when hidden & protects study/exam', async () => {
  const { App } = require(path.join(ROOT_DIR, 'js/app.js'));

  const prevBroadcastChannel = global.BroadcastChannel;
  const prevWindow = global.window;
  const prevDocument = global.document;
  const prevDb = global.db;

  try {
    // 1. Graceful no-op when BroadcastChannel is undefined
    delete global.BroadcastChannel;
    const noBcTab = Object.assign(Object.create(App), { _viewRendered: {}, _renderedViewRevision: {} });
    noBcTab.initTabSync();
    noBcTab.markDbDirty();
    assert.strictEqual(noBcTab._syncChannel, null, '[G1a-4-1] initTabSync gracefully no-ops when BroadcastChannel is undefined');

    // 2. Shared BroadcastChannel bus between Tab A and Tab B
    const bus = new Map();
    const postedMessages = [];
    class MockBroadcastChannel {
      constructor(name) {
        this.name = name;
        this.onmessage = null;
        this.closed = false;
        if (!bus.has(name)) bus.set(name, new Set());
        bus.get(name).add(this);
      }
      postMessage(data) {
        if (this.closed) throw new Error('Channel closed');
        postedMessages.push({ channel: this, data });
        for (const peer of bus.get(this.name) || []) {
          if (peer !== this && !peer.closed && typeof peer.onmessage === 'function') {
            peer.onmessage({ data });
          }
        }
      }
      close() {
        this.closed = true;
        bus.get(this.name)?.delete(this);
      }
    }

    const docListeners = new Map();
    const winListeners = new Map();
    const mockDocument = {
      visibilityState: 'visible',
      addEventListener: (evt, fn) => {
        if (!docListeners.has(evt)) docListeners.set(evt, new Set());
        docListeners.get(evt).add(fn);
      },
      removeEventListener: (evt, fn) => docListeners.get(evt)?.delete(fn)
    };
    const mockWindow = {
      addEventListener: (evt, fn) => {
        if (!winListeners.has(evt)) winListeners.set(evt, new Set());
        winListeners.get(evt).add(fn);
      },
      removeEventListener: (evt, fn) => winListeners.get(evt)?.delete(fn)
    };

    let dbInvalidateCount = 0;
    global.BroadcastChannel = MockBroadcastChannel;
    global.document = mockDocument;
    global.window = mockWindow;
    global.db = { invalidateSubjectCache: () => { dbInvalidateCount++; } };

    let tabBDashboardRenders = 0;
    let tabBDecksRenders = 0;
    let tabBGlobalStatsCalls = 0;

    const tabA = Object.assign(Object.create(App), {
      currentView: 'decks',
      _viewRendered: { dashboard: true, decks: true, bank: true, stats: true },
      _renderedViewRevision: { dashboard: 1, decks: 1, bank: 1, stats: 1 }
    });
    const tabB = Object.assign(Object.create(App), {
      currentView: 'dashboard',
      _viewRendered: { dashboard: true, decks: true, bank: true, stats: true },
      _renderedViewRevision: { dashboard: 1, decks: 1, bank: 1, stats: 1 },
      renderDashboard: async () => { tabBDashboardRenders++; },
      renderDecks: async () => { tabBDecksRenders++; },
      updateGlobalStats: async () => { tabBGlobalStatsCalls++; }
    });

    tabA.initTabSync();
    tabB.initTabSync();
    assert.notStrictEqual(tabA._tabId, tabB._tabId, '[G1a-4-2] Sibling tabs receive distinct _tabId values');

    // Tab A mutates DB -> broadcasts once -> Tab B marks dirty without re-broadcasting and refreshes visible dashboard
    tabA.markDbDirty();
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(postedMessages.length, 1, '[G1a-4-3] markDbDirty broadcasts exactly once (no echo loop from Tab B)');
    assert.strictEqual(postedMessages[0].data.type, 'DB_DIRTY', '[G1a-4-4] Broadcast payload uses type DB_DIRTY');
    assert.strictEqual(postedMessages[0].data.senderId, tabA._tabId, '[G1a-4-5] Broadcast payload carries senderId');
    assert.strictEqual(tabB._viewRendered.dashboard, false, '[G1a-4-6] Tab B marks cached views dirty on remote DB_DIRTY');
    assert.strictEqual(tabBDashboardRenders, 1, '[G1a-4-7] Visible Tab B refreshes active dashboard view');
    assert.strictEqual(dbInvalidateCount, 2, '[G1a-4-8] Both Tab A and Tab B invalidate DB subject cache');

    // Hidden Tab B defers refresh until visibilitychange -> visible
    mockDocument.visibilityState = 'hidden';
    tabB.currentView = 'decks';
    tabA.markDbDirty();
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(tabBDecksRenders, 0, '[G1a-4-9] Hidden Tab B defers view refresh');
    assert.strictEqual(tabB._pendingRemoteSyncRefresh, true, '[G1a-4-10] Hidden Tab B records pending refresh');

    mockDocument.visibilityState = 'visible';
    for (const fn of docListeners.get('visibilitychange') || []) fn();
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(tabBDecksRenders, 1, '[G1a-4-11] Becoming visible flushes deferred read-only view refresh');
    assert.strictEqual(tabBGlobalStatsCalls, 1, '[G1a-4-12] Read-only decks refresh also updates global stats');

    // Active study or exam session MUST NOT be interrupted
    tabB.currentView = 'study';
    tabB._viewRendered.dashboard = true;
    tabA.markDbDirty();
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(tabB._viewRendered.dashboard, false, '[G1a-4-13] Active study tab still marks cache dirty for next navigation');
    assert.strictEqual(tabBDashboardRenders, 1, '[G1a-4-14] Active study session is not interrupted');

    tabB.currentView = 'exam';
    tabA.markDbDirty();
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(tabBDashboardRenders, 1, '[G1a-4-15] Active exam session is not interrupted');

    // Self-message guard
    tabB.currentView = 'dashboard';
    tabB._handleTabSyncMessage({ type: 'DB_DIRTY', senderId: tabB._tabId, timestamp: Date.now() });
    assert.strictEqual(tabBDashboardRenders, 1, '[G1a-4-16] Self-sent DB_DIRTY message is ignored');

    // beforeunload closes channel & detaches listeners
    for (const fn of [...(winListeners.get('beforeunload') || [])]) fn();
    assert.strictEqual(tabA._syncChannel, null, '[G1a-4-17] beforeunload closes Tab A BroadcastChannel');
    assert.strictEqual(tabB._syncChannel, null, '[G1a-4-18] beforeunload closes Tab B BroadcastChannel');
    assert.strictEqual((docListeners.get('visibilitychange')?.size || 0), 0, '[G1a-4-19] beforeunload detaches visibilitychange listeners');
  } finally {
    global.BroadcastChannel = prevBroadcastChannel;
    global.window = prevWindow;
    global.document = prevDocument;
    global.db = prevDb;
  }
});

test('[Wave G1a-5] sw.js navigate ?fbclid= hotfix unwraps redirected responses & boot.js strips tracking params', async () => {
  // 1. sw.js navigate handling with ?fbclid=... & redirected: true
  const listeners = {};
  const cacheStore = new Map();
  const fetchTargets = [];
  const cachePutKeys = [];

  class MockResponse {
    constructor(body, init = {}) {
      this.body = body;
      this.status = init.status ?? 200;
      this.statusText = init.statusText ?? 'OK';
      this.headers = init.headers ?? {};
      this.ok = this.status >= 200 && this.status < 300;
      this.type = 'default';
      this.redirected = false;
    }
    clone() {
      return new MockResponse(this.body, {
        status: this.status,
        statusText: this.statusText,
        headers: this.headers
      });
    }
  }
  MockResponse.error = () => ({ status: 0, ok: false, type: 'error' });

  const swSandbox = {
    URL,
    Promise,
    Response: MockResponse,
    self: {
      location: { origin: 'https://tinhminh.example', href: 'https://tinhminh.example/sw.js' },
      navigator: { onLine: true },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      skipWaiting: () => {},
      clients: { claim: () => Promise.resolve() }
    },
    caches: {
      open: async () => ({
        addAll: async () => {},
        put: async (req, res) => {
          const key = typeof req === 'string' ? req : req.url;
          cachePutKeys.push(key);
          cacheStore.set(key, res);
        }
      }),
      match: async (req) => cacheStore.get(typeof req === 'string' ? req : req.url),
      keys: async () => [],
      delete: async () => true
    },
    fetch: async (req) => {
      const target = typeof req === 'string' ? req : req.url;
      fetchTargets.push(target);
      if (!swSandbox.self.navigator.onLine) throw new Error('Offline');
      return {
        status: 200,
        statusText: 'OK',
        ok: true,
        type: 'basic',
        redirected: true,
        headers: { 'content-type': 'text/html' },
        body: '<!doctype html><html>app</html>',
        clone() { return { ...this }; }
      };
    }
  };
  vm.runInNewContext(readProjectFile('sw.js'), swSandbox, { filename: 'sw.js' });

  const dispatchNavigate = async (url) => {
    let responsePromise = null;
    const waits = [];
    listeners.fetch({
      request: { method: 'GET', url, mode: 'navigate', headers: { get: () => 'text/html' } },
      respondWith: (p) => { responsePromise = p; },
      waitUntil: (p) => { waits.push(p); }
    });
    const res = await responsePromise;
    await Promise.all(waits);
    return res;
  };

  const navRes = await dispatchNavigate('https://tinhminh.example/?fbclid=IwAR0xyz&utm_source=facebook');
  assert.strictEqual(fetchTargets.length, 1, '[G1a-5-1] Navigate triggers single fetch');
  assert.strictEqual(fetchTargets[0], 'https://tinhminh.example/index.html', '[G1a-5-2] Navigate fetches ./index.html without ?fbclid= or ?utm_*');
  assert(!fetchTargets[0].includes('fbclid'), '[G1a-5-3] Fetch target never includes fbclid');
  assert.strictEqual(navRes.redirected, false, '[G1a-5-4] Redirected navigate response is unwrapped to non-redirected Response');
  assert.strictEqual(navRes.status, 200, '[G1a-5-5] Unwrapped navigate response preserves 200 status');
  assert.deepStrictEqual(cachePutKeys, ['./index.html'], '[G1a-5-6] Clean navigate response is cached under ./index.html, never ?fbclid=');

  swSandbox.self.navigator.onLine = false;
  const offlineNavRes = await dispatchNavigate('https://tinhminh.example/?fbclid=IwAR0offline');
  assert.strictEqual(offlineNavRes.body, '<!doctype html><html>app</html>', '[G1a-5-7] Offline navigate fallback serves cached ./index.html');

  // 2. js/boot.js strips fbclid, gclid, utm_* without disturbing other params or hash
  const bootSrc = readProjectFile('js/boot.js');
  const runBootWithSearch = (search, hash) => {
    const replaceCalls = [];
    const rootEl = {
      classList: { add: () => {}, remove: () => {} },
      setAttribute: () => {},
      getAttribute: () => null,
      style: { setProperty: () => {}, removeProperty: () => {} }
    };
    const bootCtx = {
      URL,
      URLSearchParams,
      location: { hostname: 'tinhminh.example', href: `https://tinhminh.example/${search}${hash}` },
      window: {
        location: { pathname: '/', search, hash },
        history: { replaceState: (...args) => replaceCalls.push(args) }
      },
      document: {
        documentElement: rootEl,
        readyState: 'complete',
        querySelector: () => null,
        getElementById: () => null,
        addEventListener: () => {}
      },
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      navigator: {}
    };
    vm.runInNewContext(bootSrc, bootCtx, { filename: 'js/boot.js' });
    return replaceCalls;
  };

  const stripped = runBootWithSearch('?fbclid=IwAR123&deck=bio&utm_source=fb&utm_medium=social&gclid=999', '#study');
  assert.strictEqual(stripped.length, 1, '[G1a-5-8] boot.js calls history.replaceState once when tracking params exist');
  assert.deepStrictEqual(stripped[0], [null, '', '/?deck=bio#study'], '[G1a-5-9] boot.js strips fbclid/gclid/utm_* while preserving deck param and hash');

  const untouched = runBootWithSearch('?deck=bio', '#decks');
  assert.strictEqual(untouched.length, 0, '[G1a-5-10] boot.js does not call replaceState when no tracking params are present');
});
