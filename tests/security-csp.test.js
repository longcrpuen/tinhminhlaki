const fs = require('fs');
const path = require('path');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  readAppBundleSource,
  loadLegacyGlobals,
  createAssertTracker,
  createTransactionalIdb
} = require('./helpers/test-env');

const { SRS, AIParser, LMSParser } = loadLegacyGlobals();
const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] security-csp.test.js: ${tracker.getCount()}`);
});
test("[L6324] Audit Wave A — Service Worker, Server Containment, Build & Security Headers", async () => {
  const { execFileSync } = require('child_process');
  const rootDir = path.resolve(__dirname, '..');
  const swPath = path.join(rootDir, 'sw.js');
  const swContent = fs.readFileSync(swPath, 'utf8');
  const buildContent = fs.readFileSync(path.join(rootDir, 'scripts', 'build.js'), 'utf8');
  const headersContent = fs.readFileSync(path.join(rootDir, '_headers'), 'utf8');
  const wranglerConfig = JSON.parse(fs.readFileSync(path.join(rootDir, 'wrangler.jsonc'), 'utf8'));
  const { CACHE_VERSION_PREFIX, STATIC_ASSETS } = require(swPath);

  // (a) Every local path in sw.js STATIC_ASSETS exists on disk + precache hygiene + version single source of truth
  assert(Array.isArray(STATIC_ASSETS) && STATIC_ASSETS.length > 0, 'sw.js exports non-empty STATIC_ASSETS array');
  assert(STATIC_ASSETS.includes('./css/style.css') && !STATIC_ASSETS.includes('./css/styles.css'),
    'sw.js precaches ./css/style.css (not broken ./css/styles.css)');
  assert(STATIC_ASSETS.includes('./lib/katex/katex.min.css') && !STATIC_ASSETS.includes('./css/katex.min.css'),
    'sw.js precaches ./lib/katex/katex.min.css (not broken ./css/katex.min.css)');
  assert(STATIC_ASSETS.includes('./css/theme.css') && STATIC_ASSETS.includes('./css/fonts.css'),
    'sw.js precaches core ./css/theme.css and ./css/fonts.css');
  assert(STATIC_ASSETS.includes('./quotes.js') && !STATIC_ASSETS.includes('./js/quotes.js'),
    'sw.js precaches ./quotes.js loaded by index.html and omits unused ./js/quotes.js');
  assert(typeof CACHE_VERSION_PREFIX === 'string' && CACHE_VERSION_PREFIX.startsWith('tinhminhlakey-v'),
    'sw.js defines CACHE_VERSION_PREFIX single source of truth');
  assert(buildContent.includes('CACHE_VERSION_PREFIX') && !buildContent.includes(CACHE_VERSION_PREFIX),
    'scripts/build.js imports CACHE_VERSION_PREFIX from sw.js without duplicating hardcoded version string');

  const missingAssets = [];
  for (const asset of STATIC_ASSETS) {
    const rel = asset === './' || asset === '/'
      ? 'index.html'
      : asset.replace(/^\.\//, '').replace(/^\//, '').split('?')[0];
    const full = path.resolve(rootDir, rel);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      missingAssets.push(asset);
    }
  }
  assert(missingAssets.length === 0,
    `Every local path in sw.js STATIC_ASSETS (${STATIC_ASSETS.length} entries) exists on disk` +
    (missingAssets.length ? ` (missing: ${missingAssets.join(', ')})` : ''));

  // Security headers & Cloudflare static assets config checks
  assert(
    headersContent.includes('/sw.js') &&
    headersContent.includes('Cache-Control: no-cache') &&
    headersContent.includes('X-Content-Type-Options: nosniff') &&
    headersContent.includes('X-Frame-Options: DENY') &&
    headersContent.includes('Referrer-Policy: strict-origin-when-cross-origin') &&
    headersContent.includes('Permissions-Policy: camera=(), microphone=(), geolocation=()') &&
    headersContent.includes('Content-Security-Policy:'),
    '_headers preserves /sw.js no-cache and defines required global security headers + CSP'
  );
  assert(
    wranglerConfig.name === 'tinhminhlakey' &&
    wranglerConfig.assets?.directory === './dist' &&
    Boolean(wranglerConfig.assets?.html_handling) &&
    Boolean(wranglerConfig.assets?.not_found_handling),
    'wrangler.jsonc configures tinhminhlakey ./dist with html_handling and not_found_handling'
  );

  // (b) sw.js fetch handler checks networkResponse.ok before returning core assets (static + runtime VM check)
  assert(swContent.includes('networkResponse && networkResponse.ok'),
    'sw.js fetch handler checks networkResponse && networkResponse.ok before caching/returning core assets');

  // (b + c) Runtime verification of sw.js fetch fallback AND server.js path traversal & bind scope
  const infraProbe = `
    const assert = require('assert');
    const fs = require('fs');
    const path = require('path');
    const http = require('http');
    const vm = require('vm');

    const rootDir = ${JSON.stringify(rootDir)};
    const swCode = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');

    (async () => {
      // 1. Runtime test sw.js fetch handler (200 OK vs 404/500 vs offline)
      const listeners = {};
      const cacheStore = new Map([
        ['http://127.0.0.1/js/app.js', { status: 200, ok: true, body: 'CACHED_APP_JS' }],
        ['./index.html', { status: 200, ok: true, body: 'CACHED_INDEX_HTML' }]
      ]);
      let nextNetworkBehavior = null;

      const sandbox = {
        URL,
        Promise,
        Response: { error: () => ({ status: 0, ok: false, type: 'error' }) },
        self: {
          location: { origin: 'http://127.0.0.1' },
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
        fetch: async () => nextNetworkBehavior()
      };
      vm.runInNewContext(swCode, sandbox, { filename: 'sw.js' });
      assert(typeof listeners.fetch === 'function', 'sw.js registered fetch listener');

      const dispatchFetch = async (url, mode = 'cors', accept = '*/*') => {
        let responded = null;
        const pending = [];
        listeners.fetch({
          request: {
            method: 'GET',
            url,
            mode,
            headers: { get: (h) => (h.toLowerCase() === 'accept' ? accept : null) }
          },
          respondWith: (p) => { responded = p; },
          waitUntil: (p) => { pending.push(p); }
        });
        const res = await responded;
        await Promise.all(pending);
        return res;
      };

      // HTTP 500 on core JS asset -> must fall back to cached 200 response and NOT overwrite cache
      nextNetworkBehavior = async () => ({ status: 500, ok: false, type: 'basic', body: 'ERR_500', clone() { return this; } });
      const res500 = await dispatchFetch('http://127.0.0.1/js/app.js');
      assert.strictEqual(res500.body, 'CACHED_APP_JS', '500 response fell back to cached core asset');

      // HTTP 404 on core JS asset -> must fall back to cached 200 response
      nextNetworkBehavior = async () => ({ status: 404, ok: false, type: 'basic', body: 'ERR_404', clone() { return this; } });
      const res404 = await dispatchFetch('http://127.0.0.1/js/app.js');
      assert.strictEqual(res404.body, 'CACHED_APP_JS', '404 response fell back to cached core asset');

      // Network offline failure -> must fall back to cached 200 response
      nextNetworkBehavior = async () => { throw new Error('Network down'); };
      const resOffline = await dispatchFetch('http://127.0.0.1/js/app.js');
      assert.strictEqual(resOffline.body, 'CACHED_APP_JS', 'Offline error fell back to cached core asset');

      // HTTP 200 OK -> returns fresh response and updates cache
      nextNetworkBehavior = async () => ({ status: 200, ok: true, type: 'basic', body: 'FRESH_APP_JS', clone() { return { ...this }; } });
      const res200 = await dispatchFetch('http://127.0.0.1/js/app.js');
      assert.strictEqual(res200.body, 'FRESH_APP_JS', '200 OK returns fresh core asset');
      assert.strictEqual(cacheStore.get('http://127.0.0.1/js/app.js').body, 'FRESH_APP_JS', '200 OK updated cache');

      // 2. Runtime test server.js serving subdir css/ (so ../package.json physically exists above ROOT_DIR)
      process.argv = [process.execPath, path.join(rootDir, 'server.js'), 'css'];
      delete process.env.HOST;
      const srvMod = require(path.join(rootDir, 'server.js'));
      assert.strictEqual(srvMod.HOST, '127.0.0.1', 'Default HOST is 127.0.0.1');

      await new Promise((resolve, reject) => {
        srvMod.server.listen(0, srvMod.HOST, (err) => (err ? reject(err) : resolve()));
      });
      const addr = srvMod.server.address();
      assert.strictEqual(addr.address, '127.0.0.1', 'Server bound to 127.0.0.1');

      const rawGet = (rawPath) => new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: addr.port, method: 'GET', path: rawPath }, (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => { body += chunk; });
          res.on('end', () => resolve({ status: res.statusCode, body }));
        });
        req.on('error', reject);
        req.end();
      });

      try {
        const t1 = await rawGet('/../package.json');
        assert(t1.status === 403 || t1.status === 400, 'Expected 403/400 for /../package.json, got ' + t1.status);
        const t2 = await rawGet('/%2e%2e/package.json');
        assert(t2.status === 403 || t2.status === 400, 'Expected 403/400 for /%2e%2e/package.json, got ' + t2.status);
        const t3 = await rawGet('/..%2Fpackage.json');
        assert(t3.status === 403 || t3.status === 400, 'Expected 403/400 for /..%2Fpackage.json, got ' + t3.status);
        const tBadUri = await rawGet('/%E0%A4%A');
        assert.strictEqual(tBadUri.status, 400, 'Expected 400 for malformed URI');
        const tOk = await rawGet('/style.css');
        assert.strictEqual(tOk.status, 200, 'Expected 200 for valid /style.css');
        assert(tOk.body.length > 100, 'Served non-empty valid CSS content');
      } finally {
        await new Promise((resolve) => srvMod.server.close(resolve));
      }

      console.log('AUDIT_WAVE_A_PROBE_OK');
    })().catch((err) => {
      console.error(err);
      process.exit(1);
    });
  `;
  const probeOut = execFileSync(process.execPath, ['-e', infraProbe], { cwd: rootDir, encoding: 'utf8' });
  assert(probeOut.includes('AUDIT_WAVE_A_PROBE_OK'),
    'Runtime check: sw.js falls back cleanly on 404/500/offline and server.js blocks traversal with 403/400 while serving valid files with 200');
});

test("[L6520] Audit Wave B1 — Security & XSS Lockdown", async () => {
  const vm = require('vm');
  const { execFileSync } = require('child_process');
  const rootDir = path.resolve(__dirname, '..');
  const { App, sanitizeImageUrl, isAllowedImageUrl } = require('../js/app.js');
  const { LofiMusicPlayer } = require('../js/lofi-music.js');

  const decodeHtmlAttr = (attrVal) => String(attrVal)
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

  // (a) formatRichText nonce placeholder map, KaTeX DoS caps, _renderTableCell $&/$' safety, renderLatexText "'" escaping
  const spoofPayload = '@@@MS_<img src=x onerror=alert(1)>@@@';
  const spoofOut = App.formatRichText(spoofPayload);
  assert(
    !spoofOut.includes('<img') && spoofOut.includes('&lt;img src=x onerror=alert(1)&gt;'),
    'formatRichText escapes @@@MS_<img src=x onerror=alert(1)>@@@ and never injects raw HTML'
  );

  const spoofInternalTokens = '@@@MS_CODE_BLOCK_0@@@ @@@MS_INLINE_CODE_0@@@ `<script>`';
  const spoofInternalOut = App.formatRichText(spoofInternalTokens);
  assert(
    spoofInternalOut.includes('@@@MS_CODE_BLOCK_0@@@') &&
    spoofInternalOut.includes('@@@MS_INLINE_CODE_0@@@') &&
    spoofInternalOut.includes('<code class="inline-code">&lt;script&gt;</code>') &&
    !spoofInternalOut.includes('<script>'),
    'formatRichText per-call nonce prevents spoofing legacy @@@MS_*_0@@@ token names'
  );

  const tableDollarCell = App._renderTableCell("prefix `$& $' $$` suffix");
  assert(
    tableDollarCell.includes('<code class="inline-code">$&amp; $&#039; $$</code>') &&
    !tableDollarCell.includes('prefix prefix'),
    "_renderTableCell callback replacement preserves $& / $' / $$ without corrupting surrounding HTML"
  );

  const latexQuoteOut = App.renderLatexText("O'Reilly & 'single' $x^2$");
  assert(
    latexQuoteOut.includes('O&#039;Reilly') && latexQuoteOut.includes('&#039;single&#039;'),
    "renderLatexText unifies escaping with _escapeHtml and escapes single quotes (' -> &#039;)"
  );

  {
    const prevKatex = global.katex;
    const prevCache = globalThis._msKatexCache;
    let capturedOpts = null;
    globalThis._msKatexCache = new Map();
    global.katex = {
      renderToString: (code, opts) => {
        capturedOpts = opts;
        return `<span class="katex-mock">${code}</span>`;
      }
    };
    try {
      App._renderMathCode('\\rule{9999em}{9999em}', false);
      assert(
        capturedOpts &&
        capturedOpts.maxSize === 50 &&
        capturedOpts.maxExpand === 100 &&
        capturedOpts.trust === false,
        'KaTeX renderToString enforces maxSize: 50, maxExpand: 100, and trust: false against layout DoS'
      );
    } finally {
      global.katex = prevKatex;
      globalThis._msKatexCache = prevCache;
    }
  }

  // (b) _escapeJsAttr prevents quote/tag/newline breakout after HTML attribute entity decoding
  const trickyInput = "a'\\b\"<script>\n\r'); global.XSS_PWNED = true; //";
  const jsAttrEscaped = App._escapeJsAttr(trickyInput);
  assert(
    !/["'<>\r\n]/.test(jsAttrEscaped),
    '_escapeJsAttr leaves zero raw quotes, angle brackets, or newlines inside HTML attribute context'
  );
  {
    let capturedArg = null;
    const sandbox = {
      XSS_PWNED: false,
      capture: (v) => { capturedArg = v; }
    };
    const decodedHandler = decodeHtmlAttr(`capture('${jsAttrEscaped}')`);
    vm.runInNewContext(decodedHandler, sandbox);
    assert(
      sandbox.XSS_PWNED === false && capturedArg === trickyInput,
      '_escapeJsAttr round-trips "a\'\\b\\"<script>..." cleanly after HTML attribute decoding without JS quote breakout'
    );
  }

  // Verify renderMissingImageBadgeHtml uses data-action + escaped data-card-id with zero onclick=
  {
    const badgeHtml = App.renderMissingImageBadgeHtml({
      id: "c1'); global.BADGE_XSS = 1; //",
      question: '[Cần hình minh họa]'
    });
    const hasInlineOnclick = /\son[a-z]+\s*=/i.test(badgeHtml);
    const idAttrMatch = badgeHtml.match(/data-card-id="([^"]*)"/);
    const decodedId = idAttrMatch ? decodeHtmlAttr(idAttrMatch[1]) : '';
    assert(
      !hasInlineOnclick &&
      badgeHtml.includes('data-action="dismiss-missing-image"') &&
      decodedId === "c1'); global.BADGE_XSS = 1; //",
      'renderMissingImageBadgeHtml delegates dismiss action via escaped data-card-id without inline onclick'
    );
  }

  // (c) Verify topName, e.id, card.correct_answer, s.icon, card.difficulty, and lofi-music.js t.title sinks
  const waveB1DomProbe = `
    const assert = require('assert');
    const path = require('path');
    const vm = require('vm');
    const rootDir = ${JSON.stringify(rootDir)};
    const decodeHtmlAttr = (s) => String(s || '')
      .replace(/&quot;/g, '"')
      .replace(/&#0?39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');

    const els = {};
    const makeEl = (id = '') => ({
      id,
      value: '',
      innerHTML: '',
      textContent: '',
      disabled: false,
      className: '',
      dataset: {},
      children: [],
      style: { display: '', setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {},
      removeAttribute() {},
      appendChild(child) { this.children.push(child); return child; },
      insertBefore(child) { this.children.push(child); return child; },
      querySelector: () => null,
      querySelectorAll: () => [],
      focus() {}
    });
    const getEl = (id) => {
      if (!els[id]) els[id] = makeEl(id);
      return els[id];
    };

    global.window = global;
    global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    global.document = {
      hidden: false,
      activeElement: null,
      body: makeEl('body'),
      getElementById: (id) => getEl(id),
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: (tag) => makeEl(tag),
      createDocumentFragment: () => makeEl('frag'),
      addEventListener() {}
    };

    const { AIParser } = require(path.join(rootDir, 'js/parser.js'));
    global.AIParser = AIParser;
    global.SRS = { getIntervalPreview: () => '1 ngày', calculateNext: (s) => s || {} };
    global.sounds = new Proxy({}, { get: () => () => {} });
    const { App } = require(path.join(rootDir, 'js/app.js'));
    const { LofiMusicPlayer } = require(path.join(rootDir, 'js/lofi-music.js'));

    const maliciousSubj = {
      id: "subj' onclick=alert(1)",
      name: "Subj 'Name' <img src=x onerror=alert(1)>",
      icon: '<img src=x onerror=alert(1)>'
    };
    const maliciousDeck = {
      id: "deck' onclick=alert(2)",
      subjectId: maliciousSubj.id,
      name: "Deck 'Name' <svg onload=alert(2)>"
    };
    const maliciousCard = {
      id: "card' onclick=alert(3)",
      deckId: maliciousDeck.id,
      subjectId: maliciousSubj.id,
      topic: "<img src=x onerror=alert(1)>'\\"Topic",
      difficulty: 'hard"><img src=x onerror=alert(1)>',
      type: 'numeric',
      question: 'Tính giá trị biểu thức:',
      correct_answer: '<img src=x onerror=alert(9)>',
      options: ['A. 1', 'B. 2'],
      answerIndex: 0
    };

    global.db = {
      getAllSubjects: async () => [maliciousSubj],
      getSubject: async () => maliciousSubj,
      getDecksBySubject: async () => [maliciousDeck],
      getAllDecks: async () => [maliciousDeck],
      getDeck: async () => maliciousDeck,
      getCardsBySubject: async () => [maliciousCard],
      getAllCards: async () => [maliciousCard],
      setMeta: async () => {},
      getMeta: async () => null
    };

    (async () => {
      // 1. s.icon & onclick sinks across setupImportView, setupImportLmsView, openAddCardModal, renderQuestionBank
      await App.setupImportView({ subjectId: maliciousSubj.id, deckId: maliciousDeck.id });
      assert(!getEl('import-subject-select').innerHTML.includes('<img'), 'setupImportView <option> escapes s.icon');
      assert(getEl('import-subject-select').innerHTML.includes('&lt;img'), 'setupImportView <option> encodes <img in s.icon');
      assert(!getEl('import-subject-dropdown-menu').innerHTML.includes('<img'), 'setupImportView dropdown escapes s.name');

      await App.setupImportLmsView({ subjectId: maliciousSubj.id, deckId: maliciousDeck.id });
      assert(!getEl('lms-subject-select').innerHTML.includes('<img'), 'setupImportLmsView <option> escapes s.icon');

      await App.openAddCardModal(maliciousDeck.id);
      assert(!getEl('edit-card-subject-select').innerHTML.includes('<img'), 'openAddCardModal <option> escapes s.icon');

      // 2. topName & s.icon in Question Bank
      App.currentBankSubjectId = '__all__';
      App.observeUnrevealedItems = () => {};
      await App.renderQuestionBank();
      const chipsHtml = getEl('bank-topic-chips').innerHTML;
      const topicMenuHtml = getEl('bank-topic-dropdown-menu').innerHTML;
      const bankSubjHtml = getEl('bank-subject-filter').innerHTML;
      assert(!chipsHtml.includes('<img') && chipsHtml.includes('&lt;img'), 'bank-topic-chips escapes topName HTML');
      assert(!topicMenuHtml.includes('<img') && topicMenuHtml.includes('&lt;img'), 'bank-topic-dropdown-menu escapes topName');
      assert(!bankSubjHtml.includes('<img') && bankSubjHtml.includes('&lt;img'), 'bank-subject-filter <option> escapes s.icon');

      // Verify bank-topic-chips uses zero inline onclick and escapes data-topic safely
      assert(!/\son[a-z]+\s*=/i.test(chipsHtml), 'bank-topic-chips contains zero inline on*= handlers');
      const topicVals = [...chipsHtml.matchAll(/data-topic="([^"]*)"/g)].map(m => decodeHtmlAttr(m[1]));
      assert(topicVals.includes(maliciousCard.topic), 'data-topic preserves exact escaped topic string');

      // 3. card.difficulty strict allowlist & card.correct_answer in Quiz + Flashcard
      App.activeSession = {
        currentIndex: 0,
        cards: [maliciousCard],
        userAnswers: [{ userVal: '42', isCorrect: false }]
      };
      App._renderQuizContent(maliciousCard);
      assert(
        getEl('quiz-card-tag').innerHTML.includes('class="difficulty-badge difficulty-medium"') &&
        !getEl('quiz-card-tag').innerHTML.includes('<img'),
        '_renderQuizContent enforces difficulty allowlist (defaults invalid difficulty to medium)'
      );
      assert(
        !getEl('quiz-numeric-feedback').innerHTML.includes('<img') &&
        getEl('quiz-numeric-feedback').innerHTML.includes('&lt;img src=x onerror=alert(9)&gt;'),
        '_renderQuizContent escapes card.correct_answer in incorrect numeric feedback'
      );

      App.activeSession.userAnswers = [{ userVal: '<img src=x onerror=alert(9)>', isCorrect: true }];
      App._renderQuizContent(maliciousCard);
      assert(
        !getEl('quiz-numeric-feedback').innerHTML.includes('<img') &&
        getEl('quiz-numeric-feedback').innerHTML.includes('&lt;img src=x onerror=alert(9)&gt;'),
        '_renderQuizContent escapes card.correct_answer in correct numeric feedback'
      );

      // Zero numeric answer edge case
      const zeroCard = { ...maliciousCard, difficulty: 'easy', correct_answer: 0 };
      App.activeSession.userAnswers = [{ userVal: '0', isCorrect: true }];
      App._renderQuizContent(zeroCard);
      assert(
        getEl('quiz-numeric-feedback').innerHTML.includes('<b>0</b>'),
        '_renderQuizContent renders numeric 0 correct_answer without dropping falsy 0'
      );

      App._renderFlashcardContent(maliciousCard);
      assert(
        getEl('flashcard-tag-front').innerHTML.includes('class="difficulty-badge difficulty-medium"') &&
        !getEl('flashcard-tag-front').innerHTML.includes('<img'),
        '_renderFlashcardContent enforces difficulty allowlist (defaults invalid difficulty to medium)'
      );

      // Also verify submitNumericAnswer escapes card.correct_answer in both branches
      maliciousCard.stats = { reviewsCount: 0, correctCount: 0, incorrectCount: 0 };
      App.activeSession = {
        currentIndex: 0,
        cards: [maliciousCard],
        userAnswers: {},
        answeredList: [],
        mode: 'quiz'
      };
      global.db.saveCard = async (c) => c;
      global.db.logReview = async () => {};
      App.saveActiveSessionState = () => {};
      getEl('quiz-numeric-input').value = '999';
      await App.submitNumericAnswer();
      assert(
        !getEl('quiz-numeric-feedback').innerHTML.includes('<img') &&
        getEl('quiz-numeric-feedback').innerHTML.includes('&lt;img src=x onerror=alert(9)&gt;'),
        'submitNumericAnswer escapes card.correct_answer'
      );

      // Verify setBackground CSS url(...) sanitization & image allowlist
      await App.setBackground('./backgrounds/bg-2.webp', true);
      assert(
        getEl('bg-layer').style.backgroundImage === 'url("./backgrounds/bg-2.webp")',
        'setBackground applies valid ./backgrounds/bg-2.webp URL'
      );
      await App.setBackground('https://evil.com/bg.png"); background: url("javascript:alert(1)', true);
      assert(
        getEl('bg-layer').style.backgroundImage === '',
        'setBackground rejects disallowed external/CSS-injection background URL and resets to empty'
      );

      // 4. e.id in AI JSON import validation alert
      getEl('import-raw-input').value = JSON.stringify({
        quiz_title: 'Bad Import',
        questions: [
          { id: '<img src=x onerror=alert(7)>', question: '', options: ['A', 'B'], correct_option_id: 'a' }
        ]
      });
      App.showToast = () => {};
      await App.processImport();
      const alertHtml = getEl('import-validation-alert').innerHTML;
      assert(
        !alertHtml.includes('<img') && alertHtml.includes('&lt;img src=x onerror=alert(7)&gt;'),
        'processImport validation alert escapes malicious e.id'
      );

      // 5. Stored XSS in LofiMusicPlayer t.title
      const lofi = new LofiMusicPlayer();
      lofi.customTracks = [{
        id: 'lofi_xss',
        title: '<img src=x onerror=alert(8)> "Chill"',
        type: 'uploaded',
        url: 'blob:http://127.0.0.1/track1'
      }];
      lofi.updateUI();
      const setTrackHtml = getEl('setting-lofi-track').innerHTML;
      const ddMenuHtml = getEl('lofi-track-dropdown-menu').innerHTML;
      assert(
        !setTrackHtml.includes('<img') && setTrackHtml.includes('&lt;img src=x onerror=alert(8)&gt;'),
        'LofiMusicPlayer escapes t.title in #setting-lofi-track innerHTML'
      );
      assert(
        !ddMenuHtml.includes('<img') && ddMenuHtml.includes('&lt;img src=x onerror=alert(8)&gt;'),
        'LofiMusicPlayer escapes t.title in #lofi-track-dropdown-menu innerHTML'
      );

      console.log('WAVE_B1_SINKS_OK');
    })().catch((err) => {
      console.error(err);
      process.exit(1);
    });
  `;
  const sinksProbeOut = execFileSync(process.execPath, ['-e', waveB1DomProbe], { cwd: rootDir, encoding: 'utf8' });
  assert(
    sinksProbeOut.includes('WAVE_B1_SINKS_OK'),
    'Runtime check: topName, e.id, card.correct_answer, s.icon, card.difficulty, and Lofi t.title sinks are escaped/allowlisted'
  );

  // (d) db.importAll remaps malicious entity IDs deterministically while preserving subjectId/deckId foreign keys
  const dbRemapProbe = `
    const assert = require('assert');
    const fs = require('fs');
    const path = require('path');
    const rootDir = ${JSON.stringify(rootDir)};

    global.window = {};
    global.indexedDB = { open: () => ({}) };
    const { QuizDatabase, isValidEntityId } = require(path.join(rootDir, 'js/db.js'));

    const makeMockDb = () => {
      const inst = new QuizDatabase();
      inst.db = { objectStoreNames: { contains: (n) => Boolean(stores[n]) } };
      inst.init = async () => inst.db;
      const stores = {
        cards: new Map(),
        decks: new Map(),
        subjects: new Map(),
        logs: new Map(),
        meta: new Map()
      };
      inst._tx = (names) => {
        const txObj = {
          oncomplete: null,
          onerror: null,
          objectStoreNames: { contains: (n) => Boolean(stores[n]) },
          objectStore: (name) => {
            const map = stores[name] || stores.meta;
            return {
              get: (k) => map.get(k),
              getAll: () => Array.from(map.values()),
              put: (v) => { map.set(v.id !== undefined ? v.id : v.key, v); return v; },
              delete: (k) => { map.delete(k); return true; },
              clear: () => map.clear(),
              index: (field) => ({
                getAll: (val) => Array.from(map.values()).filter(item => item[field] === val)
              })
            };
          }
        };
        setImmediate(() => { if (typeof txObj.oncomplete === 'function') txObj.oncomplete(); });
        return txObj;
      };
      inst._promisify = async (x) => x;
      inst.saveCardsBatch = async (cards) => {
        for (const c of cards) {
          inst._syncCardImages(c);
          stores.cards.set(c.id, c);
        }
        return cards;
      };
      inst.ensureDataIntegrity = async () => {};
      return { inst, stores };
    };

    (async () => {
      const maliciousBackup = {
        subjects: [
          { id: 'subj"><img src=x onerror=1>', name: 'Linear Algebra', icon: 'math' }
        ],
        decks: [
          { id: "deck' onclick='alert(1)'", subjectId: 'subj"><img src=x onerror=1>', name: 'Eigenvalues' }
        ],
        cards: [
          {
            id: '../card<script>alert(1)</script>',
            deckId: "deck' onclick='alert(1)'",
            subjectId: 'subj"><img src=x onerror=1>',
            question: 'Det(A)?',
            image: 'https://evil.com/track.png',
            images: ['https://evil.com/track.png', './assets/valid.png', 'data:image/svg+xml;base64,PHN2Zz4='],
            options: ['A. 0', 'B. 1'],
            rawOptions: [
              { id: 'a', text: '0', image: 'javascript:alert(1)' },
              { id: 'b', text: '1', image: 'data:image/png;base64,iVBORw0KGgo=' }
            ],
            answerIndex: 1
          }
        ]
      };

      const run1 = makeMockDb();
      await run1.inst.importAll(maliciousBackup, 'replace');
      const subjs1 = Array.from(run1.stores.subjects.values());
      const decks1 = Array.from(run1.stores.decks.values());
      const cards1 = Array.from(run1.stores.cards.values());

      const remappedSubj = subjs1.find(s => s.name === 'Linear Algebra');
      const remappedDeck = decks1[0];
      const remappedCard = cards1[0];

      assert(remappedSubj && isValidEntityId(remappedSubj.id), 'Subject ID remapped to valid /^[a-zA-Z0-9_-]{1,128}$/');
      assert(remappedDeck && isValidEntityId(remappedDeck.id), 'Deck ID remapped to valid /^[a-zA-Z0-9_-]{1,128}$/');
      assert(remappedCard && isValidEntityId(remappedCard.id), 'Card ID remapped to valid /^[a-zA-Z0-9_-]{1,128}$/');
      assert.strictEqual(remappedDeck.subjectId, remappedSubj.id, 'deck.subjectId rewritten to remapped subject.id');
      assert.strictEqual(remappedCard.deckId, remappedDeck.id, 'card.deckId rewritten to remapped deck.id');
      assert.strictEqual(remappedCard.subjectId, remappedSubj.id, 'card.subjectId rewritten to remapped subject.id');

      // Verify image allowlist enforced during db.importAll
      assert.deepStrictEqual(remappedCard.images, ['./assets/valid.png'], 'db.importAll strips disallowed URLs from card.images');
      assert.strictEqual(remappedCard.image, './assets/valid.png', 'db.importAll syncs card.image to sanitized image');
      assert.strictEqual(remappedCard.rawOptions[0].image, undefined, 'db.importAll strips javascript: from rawOptions[].image');
      assert.strictEqual(remappedCard.rawOptions[1].image, 'data:image/png;base64,iVBORw0KGgo=', 'db.importAll preserves valid base64 PNG option image');

      // Determinism check across second independent import
      const run2 = makeMockDb();
      await run2.inst.importAll(maliciousBackup, 'replace');
      const remappedSubj2 = Array.from(run2.stores.subjects.values()).find(s => s.name === 'Linear Algebra');
      const remappedDeck2 = Array.from(run2.stores.decks.values())[0];
      const remappedCard2 = Array.from(run2.stores.cards.values())[0];
      assert.strictEqual(remappedSubj.id, remappedSubj2.id, 'Subject ID remapping is deterministic');
      assert.strictEqual(remappedDeck.id, remappedDeck2.id, 'Deck ID remapping is deterministic');
      assert.strictEqual(remappedCard.id, remappedCard2.id, 'Card ID remapping is deterministic');

      console.log('DB_REMAP_OK');
    })().catch((err) => {
      console.error(err);
      process.exit(1);
    });
  `;
  const dbRemapOut = execFileSync(process.execPath, ['-e', dbRemapProbe], { cwd: rootDir, encoding: 'utf8' });
  assert(
    dbRemapOut.includes('DB_REMAP_OK'),
    'db.importAll deterministically remaps malicious subject/deck/card IDs while preserving foreign-key links and sanitizing images'
  );

  // (e) Centralized Image URL allowlist across validator, AIParser, DB, and App UI
  const validPngData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const validWebpData = 'data:image/webp;base64,UklGRkAAAABXRUJQVlA4IDQAAADwAQCdASoBAAEAAkA4JaQAA3AA/vuUAAA=';
  const validRelPath = './assets/foo.png';
  const validBlobUrl = 'blob:http://127.0.0.1:8080/550e8400-e29b-41d4-a716-446655440000';

  assert(isAllowedImageUrl(validPngData) === true, 'Image allowlist accepts valid data:image/png;base64,...');
  assert(isAllowedImageUrl(validWebpData) === true, 'Image allowlist accepts valid data:image/webp;base64,...');
  assert(isAllowedImageUrl(validRelPath) === true, 'Image allowlist accepts valid ./assets/foo.png');
  assert(isAllowedImageUrl(validBlobUrl, { allowBlob: true }) === true, 'Image allowlist accepts blob: URL for runtime preview');
  assert(isAllowedImageUrl(validBlobUrl, { allowBlob: false }) === false, 'Image allowlist rejects blob: URL for persistent DB/parser storage');

  const rejectedUrls = [
    'https://evil.com/x.png',
    'http://evil.com/x.png',
    '//evil.com/x.png',
    'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
    'data:image/svg+xml,<svg onload=alert(1)>',
    'javascript:alert(1)',
    'vbscript:msgbox(1)',
    './../secret.png',
    './assets/../../secret.png',
    './%2e%2e/secret.png',
    'evil.com/x.png',
    'malformed:scheme/x.png'
  ];
  for (const badUrl of rejectedUrls) {
    assert(
      isAllowedImageUrl(badUrl) === false && sanitizeImageUrl(badUrl) === '',
      `Image allowlist rejects unsafe URL: ${badUrl}`
    );
  }

  // Verify AIParser rejects disallowed image URLs while keeping allowed ones
  const parsedImgCheck = AIParser.parse(JSON.stringify({
    quiz_title: 'Parser URL Allowlist',
    questions: [
      {
        id: 'q_url_1',
        question: 'Check image allowlist',
        images: [
          'https://evil.com/x.png',
          'data:image/svg+xml;base64,PHN2Zz4=',
          'javascript:alert(1)',
          validBlobUrl,
          validPngData,
          validRelPath
        ],
        options: [
          { id: 'a', text: 'Opt A', image: 'https://evil.com/opt.png' },
          { id: 'b', text: 'Opt B', image: validRelPath }
        ],
        correct_option_id: 'b'
      }
    ]
  }));
  assert(
    parsedImgCheck.cards.length === 1 &&
    JSON.stringify(parsedImgCheck.cards[0].images) === JSON.stringify([validPngData, validRelPath]) &&
    parsedImgCheck.cards[0].image === validPngData &&
    parsedImgCheck.cards[0].rawOptions[0].image === undefined &&
    parsedImgCheck.cards[0].rawOptions[1].image === validRelPath,
    'AIParser enforces centralized image URL allowlist on question images and option images'
  );

  // Verify App.renderCardImageHtml & App.renderCardImagesHtml reject unsafe URLs and render valid ones
  assert(App.renderCardImageHtml('https://evil.com/x.png') === '', 'App.renderCardImageHtml rejects https://evil.com/x.png');
  assert(App.renderCardImageHtml('data:image/svg+xml;base64,PHN2Zz4=') === '', 'App.renderCardImageHtml rejects data:image/svg+xml');
  assert(App.renderCardImageHtml('javascript:alert(1)') === '', 'App.renderCardImageHtml rejects javascript:alert(1)');
  assert(App.renderCardImageHtml(validRelPath).includes(`src="${validRelPath}"`), 'App.renderCardImageHtml renders ./assets/foo.png');
  assert(App.renderCardImageHtml(validBlobUrl).includes(`src="${validBlobUrl}"`), 'App.renderCardImageHtml renders runtime blob: preview URL');
});

test("[L8120] Shared Browser Global Scope — Classic <script> Load Order & ES Module Shell", async () => {
  const vm = require('vm');
  const { execFileSync } = require('child_process');
  const rootDir = path.resolve(__dirname, '..');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. Parse <script src="./js/..."> tags (classic + ES module entry) from index.html in exact DOM order
  const scriptTagRe = /<script\b([^>]*)>\s*<\/script>/gi;
  const classicJsScripts = [];
  const moduleJsScripts = [];
  let tagMatch;
  while ((tagMatch = scriptTagRe.exec(indexHtml)) !== null) {
    const attrs = tagMatch[1] || '';
    const srcMatch = attrs.match(/\bsrc\s*=\s*['"](\.\/js\/[^'"]+)['"]/i);
    if (!srcMatch) continue;
    if (/\btype\s*=\s*['"]module['"]/i.test(attrs)) {
      moduleJsScripts.push(srcMatch[1]);
    } else {
      classicJsScripts.push(srcMatch[1]);
    }
  }

  assert(
    classicJsScripts.length >= 9 &&
      classicJsScripts[0] === './js/boot.js' &&
      classicJsScripts.indexOf('./js/db.js') !== -1 &&
      classicJsScripts.indexOf('./js/parser.js') > classicJsScripts.indexOf('./js/db.js') &&
      !classicJsScripts.includes('./js/ascii-bg.js') &&
      moduleJsScripts.includes('./js/app.js'),
    `Parsed ${classicJsScripts.length} classic <script> + ${moduleJsScripts.length} module <script> from index.html in exact DOM order (${classicJsScripts.join(' -> ')} | module: ${moduleJsScripts.join(', ')})`
  );

  const makeBrowserGlobal = () => {
    const storageMap = new Map();
    const mockLocalStorage = {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
      clear: () => storageMap.clear()
    };
    const makeClassList = () => {
      const set = new Set();
      return {
        add: (...cs) => cs.forEach((c) => set.add(c)),
        remove: (...cs) => cs.forEach((c) => set.delete(c)),
        contains: (c) => set.has(c),
        toggle: (c, force) => {
          const shouldAdd = force !== undefined ? Boolean(force) : !set.has(c);
          if (shouldAdd) set.add(c);
          else set.delete(c);
          return shouldAdd;
        }
      };
    };
    const mockDocument = {
      compatMode: 'CSS1Compat',
      hidden: false,
      documentElement: {
        setAttribute: () => {},
        getAttribute: () => 'violet-rose',
        classList: makeClassList()
      },
      body: {
        dataset: {},
        classList: makeClassList(),
        appendChild: () => {}
      },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({
        style: {},
        dataset: {},
        classList: makeClassList(),
        setAttribute: () => {},
        appendChild: () => {},
        getContext: () => ({
          setTransform: () => {},
          clearRect: () => {},
          save: () => {},
          restore: () => {},
          translate: () => {},
          rotate: () => {},
          fillRect: () => {}
        })
      }),
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    const g = {
      console: { log: () => {}, warn: () => {}, error: () => {} },
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 1,
      clearInterval: () => {},
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      localStorage: mockLocalStorage,
      navigator: { hardwareConcurrency: 8, deviceMemory: 8 },
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
      indexedDB: { open: () => ({}) },
      location: { href: 'http://localhost:8080/' },
      document: mockDocument,
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    g.window = g;
    g.self = g;
    g.globalThis = g;
    return g;
  };

  // 2. Scan every classic ./js/... script individually for colliding top-level const/let/class/function declarations
  const lexicalOwners = new Map();
  const functionOwners = new Map();
  for (const relSrc of classicJsScripts) {
    const absPath = path.join(rootDir, relSrc.replace(/^\.\//, ''));
    const code = fs.readFileSync(absPath, 'utf8');
    const singleGlobal = makeBrowserGlobal();
    const beforeProps = new Set(Object.getOwnPropertyNames(singleGlobal));
    const singleCtx = vm.createContext(singleGlobal);
    vm.runInContext(code, singleCtx, { filename: relSrc });
    const addedProps = new Set(Object.getOwnPropertyNames(singleGlobal).filter((k) => !beforeProps.has(k)));

    const candidateNames = new Set();
    const declScanRe = /(?:^|\n)\s*(?:const|let|var|class|async\s+function|function)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
    let dm;
    while ((dm = declScanRe.exec(code)) !== null) {
      candidateNames.add(dm[1]);
    }
    for (const ident of candidateNames) {
      try {
        vm.runInContext(`var ${ident};`, singleCtx);
      } catch (err) {
        if (err && err.name === 'SyntaxError') {
          if (!lexicalOwners.has(ident)) lexicalOwners.set(ident, []);
          lexicalOwners.get(ident).push(relSrc);
        }
      }
    }
    const topFuncRe = /(?:^|\n)function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g;
    while ((dm = topFuncRe.exec(code)) !== null) {
      if (addedProps.has(dm[1])) {
        if (!functionOwners.has(dm[1])) functionOwners.set(dm[1], []);
        functionOwners.get(dm[1]).push(relSrc);
      }
    }
  }

  const collidingDecls = [];
  const allTopNames = new Set([...lexicalOwners.keys(), ...functionOwners.keys()]);
  for (const ident of allTopNames) {
    const lexFiles = lexicalOwners.get(ident) || [];
    const fnFiles = functionOwners.get(ident) || [];
    const distinctFiles = Array.from(new Set([...lexFiles, ...fnFiles]));
    if (distinctFiles.length > 1) {
      collidingDecls.push(`${ident} (${distinctFiles.join(', ')})`);
    }
  }
  assert(
    collidingDecls.length === 0,
    `Zero cross-file top-level const/let/class/function identifier collisions across index.html scripts${collidingDecls.length ? ' [COLLISIONS: ' + collidingDecls.join('; ') + ']' : ''}`
  );

  // 3. Execute ALL classic <script src="./js/..."> sequentially inside ONE shared vm.createContext
  const sharedGlobal = makeBrowserGlobal();
  const sharedCtx = vm.createContext(sharedGlobal);
  const loadErrors = [];
  for (const relSrc of classicJsScripts) {
    const absPath = path.join(rootDir, relSrc.replace(/^\.\//, ''));
    const code = fs.readFileSync(absPath, 'utf8');
    try {
      vm.runInContext(code, sharedCtx, { filename: relSrc });
    } catch (err) {
      loadErrors.push(`${relSrc}: ${err && err.name ? err.name : 'Error'}: ${err && err.message ? err.message : String(err)}`);
    }
  }

  assert(
    loadErrors.length === 0,
    `All ${classicJsScripts.length} classic <script> files execute sequentially in one shared window scope with zero SyntaxError/ReferenceError${loadErrors.length ? ' [' + loadErrors.join(' | ') + ']' : ''}`
  );

  // Compose ES Module App into sharedCtx via require('../js/app.js') and lazy-load ascii-bg.js on demand
  const { App: ModApp } = require('../js/app.js');
  sharedGlobal.App = ModApp;
  const asciiCode = fs.readFileSync(path.join(rootDir, 'js/ascii-bg.js'), 'utf8');
  vm.runInContext(asciiCode, sharedCtx, { filename: './js/ascii-bg.js' });

  // 4. Assert required browser globals are all defined and functional in shared global scope
  const requiredGlobals = [
    'AIParser',
    'LMSParser',
    'QuizDatabase',
    'SRS',
    'App',
    'PERF_CONFIG',
    'LofiPlayer',
    'SoundEffects',
    'Confetti',
    'AsciiBg'
  ];
  for (const sym of requiredGlobals) {
    let isDefined = false;
    try {
      isDefined = vm.runInContext(`typeof ${sym} !== 'undefined' && ${sym} !== null`, sharedCtx);
    } catch (_) {
      isDefined = false;
    }
    assert(isDefined, `Shared browser global '${sym}' is defined after loading all index.html scripts`);
  }

  // 5. Verify sample-deck seeding normalization & AI/LMS parsing work inside shared browser context
  const sampleDeckRaw = fs.readFileSync(path.join(rootDir, 'data/sample-deck.json'), 'utf8');
  sharedGlobal.__sampleDeckRaw = sampleDeckRaw;
  let runtimeFlowOk = false;
  try {
    runtimeFlowOk = vm.runInContext(`
      (function () {
        const sampleParsed = AIParser._normalizeJsonData(JSON.parse(__sampleDeckRaw));
        const lmsParsed = LMSParser.parse('Select one:\\n1 + 1 = ?\\na. 1\\nb. 2');
        const safeImg = App.sanitizeImageUrl('./assets/cat-knight.jpg', { allowBlob: false });
        const unsafeImg = App.sanitizeImageUrl('javascript:alert(1)', { allowBlob: true });
        return Array.isArray(sampleParsed.cards) &&
          sampleParsed.cards.length >= 7 &&
          Array.isArray(lmsParsed) &&
          lmsParsed.length === 1 &&
          safeImg === './assets/cat-knight.jpg' &&
          unsafeImg === '';
      })()
    `, sharedCtx);
  } catch (_) {
    runtimeFlowOk = false;
  }
  assert(
    runtimeFlowOk,
    'Shared browser global scope executes AIParser._normalizeJsonData(sampleDeck), LMSParser.parse(), and App.sanitizeImageUrl() without ReferenceError'
  );
});

test('[Wave C3] TinhMinhSecurity media:<id> strict allowlist and CSP headers', async () => {
  const dbMod = require('../js/db.js');
  const { App } = require('../js/app.js');
  const headersRaw = readProjectFile('_headers');

  const validMediaRefs = [
    'media:med_abc123',
    'media:med_0192837465_XYZ-9',
    '  media:a  '
  ];
  for (const ref of validMediaRefs) {
    assert(dbMod.isMediaRef(ref) === true, `[Wave C3-Sec-1] isMediaRef accepts ${ref.trim()}`);
    assert(dbMod.sanitizeImageUrl(ref, { allowBlob: false }) === ref.trim(),
      `[Wave C3-Sec-2] db.sanitizeImageUrl accepts ${ref.trim()} with allowBlob: false`);
    assert(App.sanitizeImageUrl(ref, { allowBlob: false }) === ref.trim(),
      `[Wave C3-Sec-3] App.sanitizeImageUrl accepts ${ref.trim()} with allowBlob: false`);
  }
  assert.strictEqual(dbMod.extractMediaId('media:med_42-ok'), 'med_42-ok',
    '[Wave C3-Sec-4] extractMediaId extracts safe entity ID');

  const unsafeMediaPayloads = [
    'MEDIA:med_123',
    'media:',
    'media:../secret',
    'media:dir/file',
    'media:javascript:alert(1)',
    'media:id"onerror=1',
    'media:<svg>',
    'media:abc def',
    `media:${'a'.repeat(129)}`
  ];
  for (const bad of unsafeMediaPayloads) {
    assert.strictEqual(dbMod.isMediaRef(bad), false, `[Wave C3-Sec-5] isMediaRef rejects ${bad}`);
    assert.strictEqual(dbMod.sanitizeImageUrl(bad, { allowBlob: true }), '',
      `[Wave C3-Sec-6] db.sanitizeImageUrl rejects unsafe ${bad}`);
    assert.strictEqual(App.sanitizeImageUrl(bad, { allowBlob: true }), '',
      `[Wave C3-Sec-7] App.sanitizeImageUrl rejects unsafe ${bad}`);
  }

  assert(
    headersRaw.includes("script-src 'self'") &&
    headersRaw.includes("style-src 'self'") &&
    !headersRaw.includes("'unsafe-inline'") &&
    headersRaw.includes("font-src 'self' data:") &&
    headersRaw.includes("img-src 'self' data: blob:"),
    '[Wave C3-Sec-8] _headers maintains strict CSP without unsafe-inline'
  );
});

test('[Pre-Release Hardening] decks.js s.id escaping, sw.js Response.error & runtime .webp caching, server.js .txt MIME, package.json engines', async () => {
  const vm = require('vm');
  const http = require('http');
  const rootDir = path.resolve(__dirname, '..');

  // 1. decks.js escapes s.id with _escapeHtml(s.id) in subject group & action attributes (and renders safely)
  const decksSrc = readProjectFile('js/modules/decks.js');
  assert(
    decksSrc.includes('data-subject-id="${this._escapeHtml(s.id)}"') &&
    decksSrc.includes('aria-controls="subject-body-${this._escapeHtml(s.id)}"') &&
    decksSrc.includes('id="subject-body-${this._escapeHtml(s.id)}"') &&
    decksSrc.includes('data-subject-grid="${this._escapeHtml(s.id)}"'),
    'decks.js escapes s.id via this._escapeHtml(s.id) in all subject group HTML attributes'
  );

  // Runtime renderDecks() check with XSS payload in subject id
  const { App } = require(path.join(rootDir, 'js/app.js'));
  const savedDoc = global.document;
  const savedDb = global.db;
  try {
    const els = new Map();
    const makeNode = (id = '') => ({
      id,
      innerHTML: '',
      style: { display: '' },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      querySelector: () => null,
      querySelectorAll: () => [],
      appendChild() {},
      remove() {}
    });
    const container = makeNode('decks-list-container');
    const quickbar = makeNode('decks-subject-quickbar');
    els.set('decks-list-container', container);
    els.set('decks-subject-quickbar', quickbar);

    global.document = {
      activeElement: null,
      getElementById: (id) => els.get(id) || null,
      querySelectorAll: () => [],
      createElement: () => makeNode('div'),
      createDocumentFragment: () => makeNode('frag')
    };
    const maliciousSubj = {
      id: 'subj" onclick="alert(1)',
      name: 'Toán',
      icon: 'book',
      decks: [],
      decksCount: 0,
      totalCards: 3,
      dueCards: 1
    };
    const secondSubj = {
      id: 'subj_2',
      name: 'Anh',
      icon: 'book',
      decks: [],
      decksCount: 0,
      totalCards: 0,
      dueCards: 0
    };
    global.db = {
      revision: 1,
      getSubjectSummaries: async () => [maliciousSubj, secondSubj]
    };
    const testApp = Object.create(App);
    testApp.collapsedSubjectIds = new Set();
    testApp._selectedDecksSubjectId = 'all';
    testApp._decksSearchQuery = '';
    testApp._viewRendered = { decks: false };
    testApp._renderedViewRevision = { decks: 0 };
    testApp.observeUnrevealedItems = () => {};
    testApp.observeArriveGroups = () => {};
    await testApp.renderDecks();
    assert(
      !container.innerHTML.includes('" onclick="alert(1)') &&
      !quickbar.innerHTML.includes('" onclick="alert(1)') &&
      container.innerHTML.includes('data-subject-id="subj&quot; onclick=&quot;alert(1)"') &&
      container.innerHTML.includes('aria-controls="subject-body-subj&quot; onclick=&quot;alert(1)"'),
      'renderDecks() escapes malicious quotes inside s.id attributes without attribute breakout'
    );
  } finally {
    global.document = savedDoc;
    global.db = savedDb;
  }

  // 2. sw.js returns Response.error() on non-HTML offline cache miss & caches non-default .webp on-demand (Cache-First)
  const swCode = readProjectFile('sw.js');
  assert(swCode.includes('return Response.error();'), 'sw.js non-core .catch() returns Response.error()');

  const listeners = {};
  const cacheStore = new Map();
  let fetchCalls = 0;
  let nextFetch = async () => ({ status: 200, ok: true, type: 'basic', body: 'WEBP_BYTES', clone() { return { ...this }; } });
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
    fetch: async () => { fetchCalls++; return nextFetch(); }
  };
  vm.runInNewContext(swCode, swSandbox, { filename: 'sw.js' });

  const dispatchSwFetch = async (url, accept = '*/*') => {
    let responded = null;
    const pending = [];
    listeners.fetch({
      request: {
        method: 'GET',
        url,
        mode: 'no-cors',
        headers: { get: (h) => (h.toLowerCase() === 'accept' ? accept : null) }
      },
      respondWith: (p) => { responded = p; },
      waitUntil: (p) => { pending.push(p); }
    });
    const res = await responded;
    await Promise.all(pending);
    return res;
  };

  // First request to non-default wallpaper caches it on-demand
  const bgUrl = 'http://127.0.0.1/backgrounds/bg-pixel-meadow.webp';
  const bgOnlineRes = await dispatchSwFetch(bgUrl);
  assert.strictEqual(bgOnlineRes.body, 'WEBP_BYTES', 'sw.js fetches non-default .webp on first request');
  assert.strictEqual(fetchCalls, 1, 'sw.js made 1 network fetch for uncached .webp');
  assert(cacheStore.has(bgUrl), 'sw.js cached non-default .webp on-demand');

  // Subsequent offline request serves Cache-First with zero network calls
  swSandbox.self.navigator.onLine = false;
  nextFetch = async () => { throw new Error('Offline'); };
  const bgOfflineRes = await dispatchSwFetch(bgUrl);
  assert.strictEqual(bgOfflineRes.body, 'WEBP_BYTES', 'sw.js serves cached .webp Cache-First offline');
  assert.strictEqual(fetchCalls, 1, 'sw.js triggered zero network fetches for cached .webp');

  // Uncached non-HTML offline request returns Response.error() (never undefined)
  const uncachedErrRes = await dispatchSwFetch('http://127.0.0.1/backgrounds/bg-sunset.webp');
  assert(
    uncachedErrRes && uncachedErrRes.type === 'error' && uncachedErrRes.status === 0,
    'sw.js non-core offline cache miss returns Response.error() instead of undefined'
  );

  // 3. server.js serves .txt files with text/plain; charset=utf-8
  const serverSrc = readProjectFile('server.js');
  assert(
    serverSrc.includes("'.txt': 'text/plain; charset=utf-8'"),
    "server.js MIME_TYPES maps '.txt' to 'text/plain; charset=utf-8'"
  );
  delete require.cache[require.resolve(path.join(rootDir, 'server.js'))];
  const savedArgv = process.argv;
  process.argv = [process.execPath, path.join(rootDir, 'server.js')];
  const { server: rootSrv } = require(path.join(rootDir, 'server.js'));
  process.argv = savedArgv;
  await new Promise((resolve, reject) => rootSrv.listen(0, '127.0.0.1', (err) => (err ? reject(err) : resolve())));
  try {
    const port = rootSrv.address().port;
    const txtRes = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method: 'GET', path: '/robots.txt' }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => resolve({ status: res.statusCode, contentType: res.headers['content-type'], body }));
      });
      req.on('error', reject);
      req.end();
    });
    assert.strictEqual(txtRes.status, 200, 'server.js serves /robots.txt with 200');
    assert.strictEqual(txtRes.contentType, 'text/plain; charset=utf-8', 'server.js serves /robots.txt with text/plain; charset=utf-8');
  } finally {
    await new Promise((resolve) => rootSrv.close(resolve));
  }

  // 4. package.json locks Node runtime engines >= 22.12.0 & omits unused katex dependency
  const pkg = JSON.parse(readProjectFile('package.json'));
  const pkgLock = JSON.parse(readProjectFile('package-lock.json'));
  assert.strictEqual(pkg.engines?.node, '>=18.18.0', 'package.json declares engines.node >=18.18.0');
  assert(!pkg.dependencies?.katex && !pkg.dependencies, 'package.json removes unused katex dependency');
  assert(!pkgLock.packages?.['node_modules/katex'], 'package-lock.json removes obsolete katex entry');
});

test('[Micro-Audit] decks.js CSS attribute selector escaping & sw.js Case A skipWaiting reconciliation', async () => {
  const vm = require('vm');
  const rootDir = path.resolve(__dirname, '..');
  const { App } = require(path.join(rootDir, 'js/app.js'));

  // 1. decks.js escapes special-character sid and deckId in attribute selectors without DOMException
  const assertSafeCssAttrSelector = (sel) => {
    // Extract quoted value inside [attr="..."] and reject unescaped quotes
    const m = sel.match(/\[[a-z-]+="(.*)"\]$/);
    assert(m, `Expected attribute selector, got: ${sel}`);
    const inner = m[1];
    for (let i = 0; i < inner.length; i++) {
      if (inner[i] === '\\') {
        i++;
        continue;
      }
      if (inner[i] === '"') {
        const err = new Error(`Invalid selector: ${sel}`);
        err.name = 'DOMException';
        throw err;
      }
    }
  };

  const trickySid = 'subj" [data-x="1"]\\';
  const trickyDeckId = 'deck" [data-y="2"]\\';
  const savedDoc = global.document;
  const savedDb = global.db;
  const savedCss = global.CSS;
  try {
    const queriedSelectors = [];
    const makeNode = (id = '') => ({
      id,
      innerHTML: '',
      children: [],
      style: { display: '', setProperty() {} },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      querySelector: (sel) => {
        queriedSelectors.push(sel);
        assertSafeCssAttrSelector(sel);
        return sel.includes('data-subject-grid') ? makeNode('grid') : null;
      },
      querySelectorAll: () => [],
      appendChild(c) { this.children.push(c); return c; },
      remove() {}
    });
    const container = makeNode('decks-list-container');
    const quickbar = makeNode('decks-subject-quickbar');

    global.document = {
      activeElement: null,
      getElementById: (id) => (id === 'decks-list-container' ? container : id === 'decks-subject-quickbar' ? quickbar : null),
      querySelectorAll: (sel) => {
        queriedSelectors.push(sel);
        assertSafeCssAttrSelector(sel);
        return [];
      },
      createElement: () => makeNode('div'),
      createDocumentFragment: () => makeNode('frag')
    };
    global.db = {
      revision: 1,
      invalidateSubjectCache() {},
      deleteDeck: async () => {},
      getSubjectSummaries: async () => [{
        id: trickySid,
        name: 'Toán',
        icon: 'book',
        decks: [{ deck: { id: trickyDeckId, name: 'D1' }, count: 1, due: 0 }],
        decksCount: 1,
        totalCards: 1,
        dueCards: 0
      }]
    };

    const runChecks = async (modeLabel) => {
      const app = Object.create(App);
      app.collapsedSubjectIds = new Set();
      app._selectedDecksSubjectId = 'all';
      app._decksSearchQuery = '';
      app._viewRendered = { decks: false };
      app._renderedViewRevision = { decks: 0 };
      app.observeUnrevealedItems = () => {};
      app.observeArriveGroups = () => {};
      app._createDeckCardHtml = () => '<div class="deck-card"></div>';
      app.renderDashboard = async () => {};
      app.updateGlobalStats = async () => {};
      app.showToast = () => {};

      await app.renderDecks();
      await app.executeDeleteDeck(trickyDeckId, 'D1');
      assert(
        queriedSelectors.some(s => s.includes('data-subject-grid="')) &&
        queriedSelectors.some(s => s.includes('data-deck-id="')),
        `[${modeLabel}] decks.js safely queried escaped [data-subject-grid] and [data-deck-id] without DOMException`
      );
    };

    // Case 1: Node environment without global CSS
    delete global.CSS;
    await runChecks('no-CSS');

    // Case 2: Browser-like environment with CSS.escape
    queriedSelectors.length = 0;
    global.CSS = { escape: (v) => String(v).replace(/(["\\[\]=])/g, '\\$1') };
    await runChecks('with-CSS.escape');
  } finally {
    global.document = savedDoc;
    global.db = savedDb;
    if (savedCss === undefined) delete global.CSS;
    else global.CSS = savedCss;
  }

  // 2. sw.js Case A: install does not unconditionally call self.skipWaiting(); message SKIP_WAITING does
  const swCode = readProjectFile('sw.js');
  const listeners = {};
  let skipWaitingCalls = 0;
  const swSandbox = {
    URL,
    Promise,
    Response: { error: () => ({ status: 0, ok: false, type: 'error' }) },
    self: {
      location: { origin: 'http://127.0.0.1' },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      skipWaiting: () => { skipWaitingCalls++; },
      clients: { claim: () => Promise.resolve() }
    },
    caches: {
      open: async () => ({ addAll: async () => {} }),
      keys: async () => [],
      delete: async () => true
    }
  };
  vm.runInNewContext(swCode, swSandbox, { filename: 'sw.js' });

  let installPromise = null;
  listeners.install({ waitUntil: (p) => { installPromise = p; } });
  await installPromise;
  assert.strictEqual(skipWaitingCalls, 0, 'sw.js install waits cleanly without unconditional self.skipWaiting()');

  listeners.message({ data: { type: 'SKIP_WAITING' } });
  assert.strictEqual(skipWaitingCalls, 1, 'sw.js message SKIP_WAITING triggers self.skipWaiting()');
});

test('[Wave G3 CSP] index.html and js/**/*.js contain zero inline style= attributes or setAttribute("style")', () => {
  const indexHtml = readProjectFile('index.html');
  assert(!/\sstyle\s*=/i.test(indexHtml), 'index.html must contain zero inline style= attributes');

  const jsRoot = path.join(path.resolve(__dirname, '..'), 'js');
  const walk = (dir) => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (entry.name.endsWith('.js')) out.push(full);
    }
    return out;
  };

  for (const file of walk(jsRoot)) {
    const src = fs.readFileSync(file, 'utf8');
    const stripped = src.replace(/data-csp-style=/g, '');
    assert(!/\sstyle\s*=\s*["'`]/i.test(stripped), `${path.relative(jsRoot, file)} must contain zero inline HTML style= attributes`);
    assert(!/\.setAttribute\s*\(\s*['"]style['"]/i.test(src), `${path.relative(jsRoot, file)} must contain zero setAttribute("style", ...) calls`);
  }
});

