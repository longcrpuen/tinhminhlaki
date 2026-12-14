const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  readAppBundleSource,
  readStudyBundleSource,
  readDbBundleSource,
  createAssertTracker
} = require('./helpers/test-env');

const { validateJsSyntax, runBuild } = require(path.join(ROOT_DIR, 'scripts/build.js'));
const { studyModule } = require(path.join(ROOT_DIR, 'js/modules/study.js'));
const { studyUndoModule } = require(path.join(ROOT_DIR, 'js/modules/study/study-undo.js'));
const { studySessionModule } = require(path.join(ROOT_DIR, 'js/modules/study/study-session.js'));
const { studyQuizModule } = require(path.join(ROOT_DIR, 'js/modules/study/study-quiz.js'));
const { studyFlashcardModule } = require(path.join(ROOT_DIR, 'js/modules/study/study-flashcard.js'));
const { studyTopicPickerModule } = require(path.join(ROOT_DIR, 'js/modules/study/study-topic-picker.js'));
const { studyModalsModule } = require(path.join(ROOT_DIR, 'js/modules/study/study-modals.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-g1c.test.js: ${tracker.getCount()}`);
});

const STUDY_SUBMODULES = [
  { file: 'js/modules/study/study-undo.js', exportObj: studyUndoModule, marker: 'undoLastStudyAction' },
  { file: 'js/modules/study/study-session.js', exportObj: studySessionModule, marker: 'startSession' },
  { file: 'js/modules/study/study-quiz.js', exportObj: studyQuizModule, marker: '_renderQuizContent' },
  { file: 'js/modules/study/study-flashcard.js', exportObj: studyFlashcardModule, marker: 'flipFlashcard' },
  { file: 'js/modules/study/study-topic-picker.js', exportObj: studyTopicPickerModule, marker: 'openTopicPickerModal' },
  { file: 'js/modules/study/study-modals.js', exportObj: studyModalsModule, marker: 'openFreeModal' }
];

const EXPECTED_STUDY_PROPS = [
  'cramModeEnabled',
  '_isCompletingSession',
  '_batteryCountTimer',
  '_batterySegTimer',
  '_batteryAnimToken',
  'perQuestionTimerTimeout',
  '_perQTimerRafId',
  '_perQTimerToken',
  '_saveSessionTimer',
  '_unseenBatchSizes'
];

const EXPECTED_STUDY_METHODS = [
  // study-undo.js (13)
  '_clonePlain', 'isCardUnseen', '_applyUnseenBatchFilter', 'setUnseenBatchSize',
  'syncUnseenBatchControlsUI', '_createStudyActionSnapshot', '_syncStudyUndoButtonUI',
  '_syncQuizGuessOverrideUI', 'undoLastStudyAction', 'overrideQuizAnswerRating',
  '_requeueSessionCard', '_requeueCramCard', '_applyStudyAnswerPersistence',
  // study-session.js (25)
  'exitStudySession', 'startSubjectSession', 'startSession', 'renderActiveStudyCard',
  'completeSession', 'animateCompletionBattery', 'toggleGlobalCramMode',
  '_initCramSessionMeta', '_syncCramBadgeUI', 'updateStudyCardActionsUI',
  'toggleCurrentCardBookmark', 'toggleCurrentCardFlag', 'toggleFocusMode',
  'startPerQuestionTimer', 'clearPerQuestionTimer', 'saveActiveSessionState',
  'clearActiveSessionState', 'resumeSavedSession', 'dismissSavedSession',
  'normalizeDifficulty', 'shuffleArray', '_shuffleArray',
  '_getSessionAIExportItems', 'syncSessionCompleteAIExportAction', 'exportSessionForAI',
  // study-quiz.js (18)
  '_renderQuizContent', 'getCorrectOptionIndex', 'cleanOptionText', 'getCardRawOptionAt',
  'adaptOptionsLayout', '_renderOptionsBlock', 'revealBlindOptions', 'toggleBlindMode',
  'submitNumericAnswer', 'handleQuizAnswer', 'nextStudyQuestion', 'prevStudyQuestion',
  '_setOptionStatusIcon', '_parseStrictDecimal', '_parseStrictNumericValue',
  'compareNumericAnswer', 'isStudyBlindVeilActive', 'selectStudyQuizOptionByIndex',
  // study-flashcard.js (5)
  'nextFlashcardReview', '_renderFlashcardContent', 'toggleFlashcardExplanation',
  'flipFlashcard', 'rateFlashcard',
  // study-topic-picker.js (13)
  'openTopicPickerModal', 'renderTopicPickerModalContent', 'toggleAllTopicsInPicker',
  'startTopicReview', 'startTopicSession', '_filterCardsBySubject',
  '_buildSubjectCardCounts', '_reconcileDeckSelectionFromDom', '_getDecksForSubject',
  '_resolveScopedCards', '_syncScopeToggleButtons', '_renderModalDeckChips',
  '_syncStartButtonState',
  // study-modals.js (33)
  '_getFreeModalFilteredCards', '_renderFreeSubjectDropdown', '_renderFreeDeckDropdown',
  '_syncFreeAvailableCountUI', 'toggleFreeSubjectDropdown', 'selectFreeSubject',
  'toggleFreeDeckDropdown', 'selectFreeDeck', 'openFreeModal', 'startFreeFromModal',
  '_getBlindAvailableCards', '_syncBlindCountUI', 'openBlindModal',
  'toggleBlindSubjectDropdown', 'selectBlindSubject', 'setBlindScope',
  'toggleBlindDeck', 'toggleAllBlindDecks', 'toggleBlindCountDropdown',
  'selectBlindCardCount', 'startBlindMode',
  '_getSprintAvailableCards', '_getSprintAvailableCount', '_syncSprintCountUI',
  'openSprintModal', 'toggleSprintSubjectDropdown', 'selectSprintSubject',
  'setSprintScope', 'toggleSprintDeck', 'toggleAllSprintDecks',
  'toggleSprintCountDropdown', 'selectSprintCardCount', 'startSprintReview'
];

test('[Wave G1c-1] Thin barrel <= 40 lines, 6 submodules <= 1,150 lines, zero circular imports & SW v4.23.0', () => {
  const barrelSrc = readProjectFile('js/modules/study.js');
  const barrelLines = barrelSrc.split(/\r?\n/).filter((_, idx, arr) => idx < arr.length - 1 || arr[idx] !== '').length;
  assert(barrelLines <= 40, `[G1c-1-1] js/modules/study.js barrel is ${barrelLines} lines (<= 40)`);

  const importMatches = [...barrelSrc.matchAll(/from\s+['"](\.\/study\/[^'"]+)['"]/g)].map((m) => m[1]);
  assert.strictEqual(importMatches.length, 6, '[G1c-1-2] Barrel imports all 6 ./study/*.js modules');
  for (const relImport of importMatches) {
    const targetPath = path.resolve(ROOT_DIR, 'js/modules', relImport);
    assert(fs.existsSync(targetPath), `[G1c-1-3] Barrel ESM import resolves on disk: ${relImport}`);
  }

  for (const { file } of STUDY_SUBMODULES) {
    const abs = path.join(ROOT_DIR, file);
    assert(fs.existsSync(abs), `[G1c-1-4] ${file} exists`);
    const src = readProjectFile(file);
    validateJsSyntax(src, file);
    const lines = src.split(/\r?\n/).filter((_, idx, arr) => idx < arr.length - 1 || arr[idx] !== '').length;
    assert(lines <= 1150, `[G1c-1-5] ${file} is ${lines} lines (<= 1150)`);
    assert(!/^\s*import\s+/m.test(src), `[G1c-1-6] ${file} has zero circular/cross-module imports`);
  }

  const swPath = path.join(ROOT_DIR, 'sw.js');
  delete require.cache[require.resolve(swPath)];
  const { CACHE_VERSION_PREFIX } = require(swPath);
  assert(
    /^tinhminhlakey-v4\.(2[3-9]|[3-9][0-9])\.[0-9]+$/.test(CACHE_VERSION_PREFIX),
    '[G1c-1-7] sw.js CACHE_VERSION_PREFIX is tinhminhlakey-v4.23.0 or newer'
  );

  const pkg = JSON.parse(readProjectFile('package.json'));
  assert(!pkg.dependencies, '[G1c-1-8] package.json retains zero runtime dependencies');
  assert(readDbBundleSource().includes('const DB_VERSION = 3;'), '[G1c-1-9] DB_VERSION remains 3');
});

test('[Wave G1c-2] Zero duplicate keys across 6 submodules & all 107 methods (105+) assembled cleanly', () => {
  const seenKeys = new Map();
  let totalSubKeys = 0;

  for (const { file, exportObj } of STUDY_SUBMODULES) {
    const keys = Object.keys(exportObj);
    totalSubKeys += keys.length;
    for (const k of keys) {
      assert(!seenKeys.has(k), `[G1c-2-1] Duplicate key "${k}" found in ${file} and ${seenKeys.get(k)}`);
      seenKeys.set(k, file);
    }
  }

  const assembledKeys = Object.keys(studyModule);
  assert.strictEqual(
    totalSubKeys,
    assembledKeys.length,
    `[G1c-2-2] Sum of submodule keys (${totalSubKeys}) matches assembled studyModule keys (${assembledKeys.length})`
  );
  assert(EXPECTED_STUDY_METHODS.length >= 105, `[G1c-2-3] Expected method list covers ${EXPECTED_STUDY_METHODS.length} (>= 105) methods`);

  for (const prop of EXPECTED_STUDY_PROPS) {
    assert(prop in studyModule, `[G1c-2-4] studyModule.${prop} state property is present`);
  }
  for (const methodName of EXPECTED_STUDY_METHODS) {
    assert(typeof studyModule[methodName] === 'function', `[G1c-2-5] studyModule.${methodName} is a function`);
  }

  const studyBundleSrc = readStudyBundleSource();
  const appBundleSrc = readAppBundleSource();
  for (const { file, marker } of STUDY_SUBMODULES) {
    assert(studyBundleSrc.includes(marker), `[G1c-2-6] readStudyBundleSource() includes ${file} (${marker})`);
    assert(appBundleSrc.includes(marker), `[G1c-2-7] readAppBundleSource() includes ${file} (${marker})`);
  }
});

test('[Wave G1c-3] Production dist/js/app.bundle.js bundles study submodules, removes dist/js/modules/, and dev server serves ESM imports', async () => {
  const distBundlePath = path.join(ROOT_DIR, 'dist/js/app.bundle.js');
  if (!fs.existsSync(distBundlePath)) {
    runBuild();
  }

  assert(fs.existsSync(distBundlePath), '[G1c-3-1] dist/js/app.bundle.js exists');
  assert(!fs.existsSync(path.join(ROOT_DIR, 'dist/js/modules')), '[G1c-3-2] dist/js/modules/ does not exist in production build');

  const bundleCode = fs.readFileSync(distBundlePath, 'utf8');
  validateJsSyntax(bundleCode, 'dist/js/app.bundle.js');
  for (const marker of [
    'undoLastStudyAction',
    'startSession',
    '_renderQuizContent',
    'flipFlashcard',
    'openTopicPickerModal',
    'openFreeModal',
    'openBlindModal',
    'openSprintModal'
  ]) {
    assert(bundleCode.includes(marker), `[G1c-3-3] dist/js/app.bundle.js includes ${marker}`);
  }

  // Verify dev server (`node server.js <port>`) serves js/modules/study.js and all 6 ./study/*.js ESM files
  const freePort = await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

  const serverProc = spawn(process.execPath, ['server.js', String(freePort)], { cwd: ROOT_DIR });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Dev server startup timed out')), 5000);
      serverProc.stdout.on('data', (chunk) => {
        if (String(chunk).includes('Server running')) {
          clearTimeout(timer);
          resolve();
        }
      });
      serverProc.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    const fetchStatus = (urlPath) => new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${freePort}${urlPath}`, (res) => {
        res.resume();
        resolve({ status: res.statusCode, contentType: res.headers['content-type'] || '' });
      }).on('error', reject);
    });

    const urls = ['/js/modules/study.js', ...STUDY_SUBMODULES.map((m) => `/${m.file}`)];
    for (const u of urls) {
      const res = await fetchStatus(u);
      assert.strictEqual(res.status, 200, `[G1c-3-4] Dev server returns HTTP 200 for ${u}`);
      assert(res.contentType.includes('javascript'), `[G1c-3-5] Dev server returns JS MIME type for ${u}`);
    }
  } finally {
    try { serverProc.kill(); } catch (_) {}
  }
});
