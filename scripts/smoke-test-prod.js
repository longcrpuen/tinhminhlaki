/**
 * Comprehensive Smoke Test for TinhMinhLaKey Production Build (dist/)
 * Tests all required user flows against http://localhost:5178/ (serving dist/)
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const assert = require('assert');
const { spawn } = require('child_process');

console.log('🧪 Starting Smoke Test on Production Build (dist/)...\n');

const PROD_PORT = 5178;
const DEBUG_PORT = 9225;
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_INDEX = path.join(ROOT_DIR, 'dist', 'index.html');
const USER_DATA_DIR = path.join(ROOT_DIR, 'scratch', 'chrome-smoke-prod-profile');

let passedCount = 0;
let failedCount = 0;

function check(title, condition, extraInfo = '') {
  if (condition) {
    console.log(`  ✅ PASS: ${title}`);
    passedCount++;
  } else {
    console.error(`  ❌ FAIL: ${title} ${extraInfo}`);
    failedCount++;
  }
}

async function main() {
  if (!fs.existsSync(DIST_INDEX)) {
    console.error('❌ dist/index.html missing. Run `node scripts/build.js` before `node scripts/smoke-test-prod.js`.');
    process.exit(1);
  }
  const headersRaw = fs.readFileSync(path.join(ROOT_DIR, '_headers'), 'utf8');
  const cspMatch = headersRaw.match(/Content-Security-Policy:\s*(.+)/);
  assert(cspMatch && cspMatch[1], '_headers must define Content-Security-Policy');
  const enforcedCsp = cspMatch[1].trim();
  assert(!enforcedCsp.includes("'unsafe-inline'"), '_headers CSP must enforce strict style-src without unsafe-inline');

  try {
    fs.rmSync(USER_DATA_DIR, { recursive: true, force: true });
  } catch (_) {}

  // 1. Start backend static server serving dist/ and wrap with _headers CSP proxy on PROD_PORT
  const BACKEND_PORT = PROD_PORT + 1;
  console.log(`📡 Launching server on port ${PROD_PORT} (backend ${BACKEND_PORT}) serving dist/ with strict CSP...`);
  const serverProcess = spawn(process.execPath, ['server.js', 'dist', String(BACKEND_PORT)], {
    cwd: ROOT_DIR
  });

  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 3000);
    if (serverProcess.stdout) {
      serverProcess.stdout.on('data', (chunk) => {
        if (String(chunk).includes('Server running')) {
          clearTimeout(timer);
          resolve();
        }
      });
    }
  });

  const proxyServer = http.createServer((req, res) => {
    const proxyReq = http.request({
      hostname: '127.0.0.1',
      port: BACKEND_PORT,
      path: req.url,
      method: req.method,
      headers: req.headers
    }, (proxyRes) => {
      const headers = { ...proxyRes.headers, 'content-security-policy': enforcedCsp };
      res.writeHead(proxyRes.statusCode || 200, headers);
      proxyRes.pipe(res, { end: true });
    });
    proxyReq.on('error', (err) => {
      res.writeHead(502);
      res.end(String(err));
    });
    req.pipe(proxyReq, { end: true });
  });
  await new Promise((resolve) => proxyServer.listen(PROD_PORT, '127.0.0.1', resolve));

  // 2. Launch Chrome Headless on about:blank so CDP domains attach before document navigation starts
  console.log(`🌐 Launching Chrome Headless with remote debugging on port ${DEBUG_PORT}...`);
  const chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${USER_DATA_DIR}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--headless=new',
    '--window-size=1280,900',
    'about:blank'
  ]);

  if (chromeProcess.stderr) chromeProcess.stderr.on('data', () => {});
  if (chromeProcess.stdout) chromeProcess.stdout.on('data', () => {});

  try {
    const httpGet = (url) => new Promise((resolve, reject) => {
      http.get(url, res => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
        });
      }).on('error', reject);
    });

    let targets = null;
    for (let i = 0; i < 30; i++) {
      try {
        targets = await httpGet(`http://127.0.0.1:${DEBUG_PORT}/json`);
        if (Array.isArray(targets) && targets.some(t => t.type === 'page')) break;
      } catch (e) {
        await new Promise(r => setTimeout(r, 250));
      }
    }
    assert(targets, 'Chrome remote debugging endpoint must be reachable');
    const pageTarget = targets.find(t => t.type === 'page');
    assert(pageTarget, 'Page target must be available in Chrome');

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    });

    let id = 1;
    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const msgId = id++;
        const handler = (event) => {
          const msg = JSON.parse(event.data);
          if (msg.id === msgId) {
            ws.removeEventListener('message', handler);
            if (msg.error) reject(msg.error);
            else resolve(msg.result);
          }
        };
        ws.addEventListener('message', handler);
        ws.send(JSON.stringify({ id: msgId, method, params }));
      });
    }

    const consoleErrors = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.method === 'Runtime.exceptionThrown') {
        consoleErrors.push(msg.params.exceptionDetails.text || 'Unknown Exception');
      }
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        consoleErrors.push(msg.params.entry.text);
      }
    });

    function waitForLoadEvent(timeoutMs = 10000) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          ws.removeEventListener('message', onMsg);
          reject(new Error(`Timed out waiting for Page.loadEventFired after ${timeoutMs}ms`));
        }, timeoutMs);
        const onMsg = (event) => {
          const msg = JSON.parse(event.data);
          if (msg.method === 'Page.loadEventFired') {
            clearTimeout(timer);
            ws.removeEventListener('message', onMsg);
            resolve();
          }
        };
        ws.addEventListener('message', onMsg);
      });
    }

    async function waitForCondition(expression, timeoutMs = 10000) {
      const deadline = Date.now() + timeoutMs;
      let lastValue = null;
      while (Date.now() < deadline) {
        try {
          const res = await send('Runtime.evaluate', { expression, returnByValue: true });
          lastValue = res && res.result ? res.result.value : null;
          if (lastValue) return lastValue;
        } catch (err) {
          const msg = String(err && err.message ? err.message : err);
          if (!msg.includes('Execution context was destroyed') && !msg.includes('Cannot find context')) {
            throw err;
          }
        }
        await new Promise(r => setTimeout(r, 60));
      }
      return lastValue;
    }

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (e) => {
          window.__cspViolations.push({
            directive: e.violatedDirective || e.effectiveDirective || '',
            blockedURI: e.blockedURI || '',
            sample: e.sample || ''
          });
        });
      `
    });

    // Navigate after CDP listeners are active and wait for load + Dashboard boot
    const initialLoad = waitForLoadEvent(10000);
    await send('Page.navigate', { url: `http://127.0.0.1:${PROD_PORT}/` });
    await initialLoad;
    const bootReady = await waitForCondition(
      `Boolean(typeof window.App !== 'undefined' && window.App._viewRendered && window.App._viewRendered.dashboard)`,
      10000
    );
    assert(bootReady, 'Dashboard must finish booting before running smoke tests');

    console.log('\n--- Test 0 (Wave G3): Strict CSP, Lazy Modals & KaTeX DOM Hydration ---');
    const g3Result = await send('Runtime.evaluate', {
      expression: `(async () => {
        const lazyIds = [
          'modal-exam-setup', 'modal-topic-picker', 'modal-sprint-setup', 'modal-session-complete',
          'modal-free-setup', 'modal-blind-setup', 'modal-edit-card', 'modal-create-subject',
          'modal-manage-subject', 'modal-bulk-reassign-decks', 'modal-confirm-delete-deck',
          'modal-suggest-merge-subjects', 'modal-duplicate-scanner'
        ];
        const initiallyUnmounted = lazyIds.every(id => !document.getElementById(id) && Boolean(document.getElementById('tpl-' + id)));
        const liveModalsMounted = Boolean(document.getElementById('modal-confirm-dialog')) && Boolean(document.getElementById('modal-lightbox'));
        const inlineStyleTagsInitial = document.querySelectorAll('style').length;

        // Mount and open several lazy modals under strict CSP
        await App.openExamModal();
        const examMounted = Boolean(document.getElementById('modal-exam-setup'));
        App.closeAllModals();

        await App.openSprintModal();
        const sprintMounted = Boolean(document.getElementById('modal-sprint-setup'));
        App.closeAllModals();

        App.openCreateSubjectModal();
        const createSubjMounted = Boolean(document.getElementById('modal-create-subject'));
        App.closeAllModals();

        await App.openDuplicateScannerModal();
        const dedupMounted = Boolean(document.getElementById('modal-duplicate-scanner'));
        App.closeAllModals();

        // Test KaTeX math rendering through setSafeHtml under strict style-src 'self'
        const mathHost = document.createElement('div');
        mathHost.id = 'g3-katex-smoke-host';
        document.body.appendChild(mathHost);
        App.setSafeHtml(mathHost, App.formatRichText('Công thức: $x^2 + \\\\frac{1}{2}$'));
        const hasKatex = Boolean(mathHost.querySelector('.katex'));
        const leftoverCspAttr = mathHost.querySelectorAll('[data-csp-style]').length;
        mathHost.remove();

        return {
          initiallyUnmounted,
          liveModalsMounted,
          inlineStyleTagsInitial,
          lazyOpened: examMounted && sprintMounted && createSubjMounted && dedupMounted,
          hasKatex,
          leftoverCspAttr,
          cspViolations: (window.__cspViolations || []).slice()
        };
      })()`,
      returnByValue: true,
      awaitPromise: true
    });
    const g3Val = g3Result.result.value || {};
    check('All 13 secondary modals are unmounted in <template> on boot; live modals present', g3Val.initiallyUnmounted && g3Val.liveModalsMounted);
    check('Zero inline <style> tags on initial page boot', g3Val.inlineStyleTagsInitial === 0, `(count: ${g3Val.inlineStyleTagsInitial})`);
    check('Lazy modals mount on demand and KaTeX renders via CSSOM', g3Val.lazyOpened && g3Val.hasKatex && g3Val.leftoverCspAttr === 0);
    check('Zero CSP violations during Wave G3 modal/KaTeX check', Array.isArray(g3Val.cspViolations) && g3Val.cspViolations.length === 0,
      `(violations: ${JSON.stringify(g3Val.cspViolations || [])})`);

    console.log('\n--- Test 1: Navigation Tabs (7 Core Views) ---');
    const navResult = await send('Runtime.evaluate', {
      expression: `(async () => {
        const views = ['dashboard', 'decks', 'bank', 'import', 'import-lms', 'stats', 'settings'];
        const results = {};
        for (const v of views) {
          App.navigateTo(v);
          await new Promise(r => setTimeout(r, 150));
          const el = document.getElementById('view-' + v);
          results[v] = el && el.classList.contains('active');
        }
        return results;
      })()`,
      returnByValue: true,
      awaitPromise: true
    });

    const viewsState = navResult.result.value || {};
    for (const v of ['dashboard', 'decks', 'bank', 'import', 'import-lms', 'stats', 'settings']) {
      check(`Navigation tab '${v}' loads and becomes active`, viewsState[v] === true);
    }

    console.log('\n--- Test 2: Full Quiz Session Flow ---');
    const quizResult = await send('Runtime.evaluate', {
      expression: `(async () => {
        // Start a short quiz session with 3 questions
        await App.startSession(null, 'free');
        await new Promise(r => setTimeout(r, 400));

        let qCount = 0;
        const maxQuestions = App.activeSession ? App.activeSession.cards.length : 0;
        
        // Answer up to 5 questions or until complete
        while (App.activeSession && App.activeSession.currentIndex < maxQuestions && qCount < 5) {
          const curCard = App.activeSession.cards[App.activeSession.currentIndex];
          if (curCard.type === 'numeric') {
            const input = document.getElementById('quiz-numeric-input');
            if (input) input.value = String(curCard.correct_answer || '1');
            App.submitNumericAnswer();
          } else {
            const btn = document.querySelector('.quiz-option-btn');
            if (btn) btn.click();
          }
          await new Promise(r => setTimeout(r, 250));
          App.nextStudyQuestion();
          await new Promise(r => setTimeout(r, 250));
          qCount++;
        }

        const sessionActive = Boolean(App.activeSession);
        return { qCount, maxQuestions, sessionActive };
      })()`,
      returnByValue: true,
      awaitPromise: true
    });

    check('Quiz session answers questions and transitions cleanly', quizResult.result.value.qCount >= 1);

    console.log('\n--- Test 3: Flashcard Flipping, Rating & Progression Flow ---');
    const fcResult = await send('Runtime.evaluate', {
      expression: `(async () => {
        await App.startSession(null, 'flashcard');
        await new Promise(r => setTimeout(r, 400));

        const cardBeforeFlip = document.getElementById('active-flashcard');
        const isFlippedBefore = cardBeforeFlip ? cardBeforeFlip.classList.contains('flipped') : false;

        App.flipFlashcard();
        await new Promise(r => setTimeout(r, 300));

        const isFlippedAfter = cardBeforeFlip ? cardBeforeFlip.classList.contains('flipped') : false;
        const srsBar = document.getElementById('flashcard-srs-bar');
        const srsVisible = srsBar && window.getComputedStyle(srsBar).display === 'grid';

        // Rate card with rating 3 ("Nhớ tốt")
        const idxBefore = App.activeSession.currentIndex;
        await App.rateFlashcard(3);
        await new Promise(r => setTimeout(r, 300));
        const idxAfter = App.activeSession ? App.activeSession.currentIndex : -1;

        return {
          isFlippedBefore,
          isFlippedAfter,
          srsVisible,
          progressed: idxAfter > idxBefore || idxAfter === 0
        };
      })()`,
      returnByValue: true,
      awaitPromise: true
    });

    const fcVal = fcResult.result.value;
    check('Flashcard starts unflipped', fcVal.isFlippedBefore === false);
    check('Flashcard flips to back face with 2x2 SRS ratings bar', fcVal.isFlippedAfter === true && fcVal.srsVisible === true);
    check('Rating flashcard records SRS rating and progresses to next card', fcVal.progressed === true);

    console.log('\n--- Test 4: LMS Import Sample & Parse Flow ---');
    const lmsResult = await send('Runtime.evaluate', {
      expression: `(async () => {
        App.navigateTo('import-lms');
        await new Promise(r => setTimeout(r, 200));

        // Paste sample Moodle data
        App.pasteLmsSampleData();
        await new Promise(r => setTimeout(r, 100));

        const rawText = document.getElementById('lms-raw-input').value;
        const hasText = rawText.length > 50;

        // Parse questions
        App.parseLmsInput();
        await new Promise(r => setTimeout(r, 300));

        const parsedCount = (App._lmsParsedQuestions || []).length;
        const previewList = document.getElementById('lms-preview-list');
        const hasCardsInDom = previewList && previewList.children.length > 0;

        return { hasText, parsedCount, hasCardsInDom };
      })()`,
      returnByValue: true,
      awaitPromise: true
    });

    const lmsVal = lmsResult.result.value;
    check('LMS sample button pastes authentic raw Moodle text', lmsVal.hasText === true);
    check('LMS parser successfully parses questions into preview cards', lmsVal.parsedCount >= 1 && lmsVal.hasCardsInDom === true);

    console.log('\n--- Test 5: Wallpaper Change & Reload Persistence ---');
    const wpResult = await send('Runtime.evaluate', {
      expression: `(async () => {
        App.navigateTo('settings');
        await new Promise(r => setTimeout(r, 200));

        // Set background to starry garden
        await App.setBackground('./backgrounds/bg-starry-garden.webp');
        await new Promise(r => setTimeout(r, 300));

        const bgLayerBefore = document.getElementById('bg-layer');
        const styleBefore = bgLayerBefore ? bgLayerBefore.style.backgroundImage : '';
        return { styleBefore };
      })()`,
      returnByValue: true,
      awaitPromise: true
    });

    check('Background sets successfully in session', wpResult.result.value.styleBefore.includes('bg-starry-garden.webp'));

    // Reload page to verify IndexedDB persistence
    const reloadLoad = waitForLoadEvent(10000);
    await send('Page.reload');
    await reloadLoad;

    const reloadedBgStyle = await waitForCondition(`(() => {
      const bgLayer = document.getElementById('bg-layer');
      const bgStyle = bgLayer ? bgLayer.style.backgroundImage : '';
      return (typeof window.App !== 'undefined' && window.App._viewRendered?.dashboard && bgStyle) ? bgStyle : '';
    })()`, 10000);

    check('Background persists after page reload from IndexedDB', String(reloadedBgStyle || '').includes('bg-starry-garden.webp'));

    console.log('\n--- Test 6: Responsive Breakpoints (Desktop & Mobile) ---');
    // Desktop check
    const dtResult = await send('Runtime.evaluate', {
      expression: `(() => {
        const sidebar = document.querySelector('.app-sidebar');
        const bottomNav = document.querySelector('.bottom-nav');
        return {
          sidebarVisible: sidebar && window.getComputedStyle(sidebar).display !== 'none',
          bottomNavHidden: bottomNav && window.getComputedStyle(bottomNav).display === 'none'
        };
      })()`,
      returnByValue: true
    });

    check('Desktop (1280x900): Sidebar is visible, mobile bottom-nav is hidden', dtResult.result.value.sidebarVisible && dtResult.result.value.bottomNavHidden);

    // Mobile check at 375x667
    await send('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 667,
      deviceScaleFactor: 2,
      mobile: true
    });
    await new Promise(r => setTimeout(r, 400));

    const mbResult = await send('Runtime.evaluate', {
      expression: `(() => {
        const sidebar = document.querySelector('.app-sidebar');
        const bottomNav = document.querySelector('.bottom-nav');
        const visibleBottomItems = Array.from(document.querySelectorAll('.bottom-nav-item')).filter(
          item => window.getComputedStyle(item).display !== 'none'
        );
        return {
          sidebarHidden: sidebar && window.getComputedStyle(sidebar).display === 'none',
          bottomNavVisible: bottomNav && window.getComputedStyle(bottomNav).display !== 'none',
          visibleItemsCount: visibleBottomItems.length
        };
      })()`,
      returnByValue: true
    });

    const mbVal = mbResult.result.value;
    check('Mobile (375x667): Sidebar is hidden, bottom-nav is visible with exactly 5 items', mbVal.sidebarHidden && mbVal.bottomNavVisible && mbVal.visibleItemsCount === 5);

    console.log('\n--- Test 7: Zero Uncaught Console Errors & Zero CSP Violations Check ---');
    const finalCspRes = await send('Runtime.evaluate', {
      expression: 'window.__cspViolations || []',
      returnByValue: true
    });
    const finalViolations = (finalCspRes && finalCspRes.result && finalCspRes.result.value) || [];
    check('Zero CSP securitypolicyviolation events across entire smoke test', finalViolations.length === 0,
      `(violations: ${JSON.stringify(finalViolations)})`);
    check('Zero uncaught exceptions or error logs during entire smoke test', consoleErrors.length === 0, `(errors: ${consoleErrors.join(', ')})`);

    ws.close();
  } catch (err) {
    console.error('Smoke test error:', err);
    failedCount++;
  } finally {
    try { proxyServer.close(); } catch (_) {}
    try { chromeProcess.kill(); } catch (_) {}
    try { serverProcess.kill(); } catch (_) {}
  }

  console.log('\n==================================================');
  console.log(`SMOKE TEST SUMMARY: ${passedCount} passed, ${failedCount} failed.`);
  console.log('==================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
  console.log('🎉 ALL PRODUCTION SMOKE TESTS PASSED WITH ZERO ERRORS!');
}

main();
