const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  readDbBundleSource,
  createAssertTracker,
  createTransactionalIdb
} = require('./helpers/test-env');

const { validateJsSyntax, runBuild } = require(path.join(ROOT_DIR, 'scripts/build.js'));
const { QuizDatabase } = require(path.join(ROOT_DIR, 'js/db.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-g1b.test.js: ${tracker.getCount()}`);
});

const SUBMODULES = [
  'js/db/db-migration.js',
  'js/db/db-media.js',
  'js/db/db-entities.js',
  'js/db/db-queries.js',
  'js/db/db-backup.js'
];

const EXPECTED_METHODS = [
  // Core
  'constructor', '_bumpRevision', 'init', '_isQuotaExceededError', '_tx', '_promisify',
  // Migration
  '_migrateLegacyQuizDBIfNeeded', '_probeDbExistsWithoutCreating', 'checkLegacyDbExists',
  'deleteLegacyDatabases', '_loadSampleData', '_checkAndSeedDefaultData',
  'createPreMigrationBackup', '_migrateIfNeeded',
  // Media
  '_hasMediaStore', 'generateMediaId', '_normalizeMediaId', '_notifyMediaRevoke',
  '_dataUrlToBlob', '_blobToDataUrl', '_transformCardImageSlots', '_cardHasInlineDataImage',
  '_cloneCardForMutation', '_commitMediaAndCardsTx', 'putMediaBlob', 'getMediaRecord',
  'getMediaBlob', 'getAllMediaKeys', 'deleteMediaBlobs', '_collectRetainedMediaIds',
  'gcOrphanedMedia', 'migrateInlineCardImagesToMedia',
  // Entities
  'ensureDefaultSubject', 'getAllSubjects', 'getSubject', 'findSubjectByName',
  'saveSubject', 'deleteSubject', 'mergeSubjects', 'reassignDecksSubject',
  'getDecksBySubject', 'getCardsBySubject', 'invalidateSubjectCache', 'invalidateAllCaches',
  'updateCardSRS', 'logStudySession', '_cloneSubjectSummaries', 'getSubjectSummaries',
  'getAllDecks', 'getDeck', 'saveDeck', 'deleteDeck', 'getAllCards', 'getCard',
  'getCardsByDeck', 'generateUniqueCardId', '_isGenericCardId', '_attachCardImageGetter',
  '_syncCardImages', 'addCard', 'saveCard', 'saveCardsBatch', 'deleteCard',
  'toggleBookmark', 'toggleFlag', 'updateCardContent', 'syncOptionsFromRaw', 'resetDeckProgress',
  // Queries
  'getDueCards', 'getMistakeCards', 'getAllTopics', 'getCardsByTopics', 'getSprintCards',
  'getWeakCards', '_formatLocalDateKey', 'getContributionHeatmapData', 'getTopicPerformance',
  'logReview', 'deleteLog', 'getLogsSince', 'getAllLogStats', 'getRecentLogs',
  'getMeta', 'setMeta', 'updateStreak',
  // Backup
  'importDeckWithCards', 'createSnapshot', 'getSnapshots', 'restoreSnapshot',
  'recoverOrphanedCards', 'findDuplicateSubjectGroups', 'mergeDuplicateSubjectGroups',
  '_cleanCitationText', 'healCorruptedCardOptions', 'ensureDataIntegrity',
  'exportSelective', 'exportAll', 'importAll'
];

test('[Wave G1b-1] Modular split line counts, 97+ QuizDatabase methods, DB_VERSION=3 & SW v4.22.0', () => {
  const dbCoreLines = readProjectFile('js/db.js').split(/\r?\n/).length;
  assert(dbCoreLines <= 450, `[G1b-1-1] js/db.js is ${dbCoreLines} lines (<= 450)`);

  for (const rel of SUBMODULES) {
    const abs = path.join(ROOT_DIR, rel);
    assert(fs.existsSync(abs), `[G1b-1-2] ${rel} exists`);
    const lines = readProjectFile(rel).split(/\r?\n/).length;
    assert(lines <= 1100, `[G1b-1-3] ${rel} is ${lines} lines (<= 1100)`);
  }

  const protoProps = Object.getOwnPropertyNames(QuizDatabase.prototype);
  const protoMethods = protoProps.filter((name) => {
    const desc = Object.getOwnPropertyDescriptor(QuizDatabase.prototype, name);
    return typeof desc?.value === 'function';
  });
  assert(protoMethods.length >= 97, `[G1b-1-4] QuizDatabase.prototype exposes ${protoMethods.length} methods (>= 97)`);

  for (const methodName of EXPECTED_METHODS) {
    assert(
      typeof QuizDatabase.prototype[methodName] === 'function',
      `[G1b-1-5] QuizDatabase.prototype.${methodName} is present`
    );
  }

  const dbBundle = readDbBundleSource();
  assert(dbBundle.includes('const DB_VERSION = 3;'), '[G1b-1-6] DB_VERSION remains 3');

  const swPath = path.join(ROOT_DIR, 'sw.js');
  delete require.cache[require.resolve(swPath)];
  const { CACHE_VERSION_PREFIX, STATIC_ASSETS } = require(swPath);
  assert(
    /^tinhminhlakey-v4\.(2[2-9]|[3-9][0-9])\.[0-9]+$/.test(CACHE_VERSION_PREFIX),
    '[G1b-1-7] sw.js CACHE_VERSION_PREFIX is tinhminhlakey-v4.22.0 or newer'
  );
  assert(
    STATIC_ASSETS.includes('./js/db.js') && STATIC_ASSETS.every((u) => !u.startsWith('./js/db/')),
    '[G1b-1-8] sw.js STATIC_ASSETS keeps ./js/db.js and excludes dev js/db/ submodules'
  );
});

test('[Wave G1b-2] O(1) lifetime_log_stats: baseline scan, zero-cursor hits, logReview/deleteLog accuracy, concurrency & invalidation', async () => {
  const attachCursorSpy = (env) => {
    let cursorCalls = 0;
    const origTx = env.inst._tx.bind(env.inst);
    const wrappedTx = (storeNames, mode = 'readonly') => {
      const tx = origTx(storeNames, mode);
      const origObjectStore = tx.objectStore.bind(tx);
      tx.objectStore = (name) => {
        const store = origObjectStore(name);
        if (name === 'logs' && typeof store.openCursor === 'function') {
          const origOpenCursor = store.openCursor.bind(store);
          store.openCursor = (...args) => {
            cursorCalls++;
            return origOpenCursor(...args);
          };
        }
        return store;
      };
      return tx;
    };
    env.inst._tx = wrappedTx;
    env.inst.db.transaction = wrappedTx;
    return () => cursorCalls;
  };

  // 1. Pre-existing logs -> first getAllLogStats() scans once & persists meta['lifetime_log_stats']
  const env = createTransactionalIdb({ includeMedia: true });
  const getCursorCalls = attachCursorSpy(env);
  env.committed.subjects.set('subj_unassigned', { id: 'subj_unassigned', name: 'Chưa phân loại', isDefault: true, order: 0 });
  env.committed.decks.set('d_1', { id: 'd_1', name: 'Deck 1', subjectId: 'subj_unassigned' });
  env.committed.cards.set('c_1', { id: 'c_1', deckId: 'd_1', subjectId: 'subj_unassigned', question: 'Q1', options: ['A. 1', 'B. 2'], answerIndex: 0 });

  for (let i = 1; i <= 5; i++) {
    env.committed.logs.set(i, {
      id: i,
      cardId: 'c_1',
      deckId: 'd_1',
      isCorrect: i <= 3,
      timestamp: 1700000000000 + i
    });
  }

  const initialStats = await env.inst.getAllLogStats();
  assert.deepStrictEqual(initialStats, { totalReviews: 5, correctReviews: 3 }, '[G1b-2-1] Initial getAllLogStats computes exact baseline from logs');
  assert.strictEqual(getCursorCalls(), 1, '[G1b-2-2] Initial getAllLogStats performs exactly 1 cursor scan');
  const cachedMeta = env.committed.meta.get('lifetime_log_stats')?.value;
  assert.deepStrictEqual(cachedMeta, { totalReviews: 5, correctReviews: 3, version: 1 }, '[G1b-2-3] Baseline written to meta["lifetime_log_stats"] with version: 1');

  // 2. Subsequent getAllLogStats() hits O(1) cache with 0 openCursor calls
  const secondStats = await env.inst.getAllLogStats();
  assert.deepStrictEqual(secondStats, { totalReviews: 5, correctReviews: 3 }, '[G1b-2-4] Cached getAllLogStats returns exact totals');
  assert.strictEqual(getCursorCalls(), 1, '[G1b-2-5] Subsequent getAllLogStats does NOT invoke logs.openCursor()');

  // 3. logReview() increments both totalReviews and correctReviews accurately
  const logCorrect = await env.inst.logReview({ cardId: 'c_1', deckId: 'd_1', isCorrect: true, rating: 3 });
  const logWrong = await env.inst.logReview({ cardId: 'c_1', deckId: 'd_1', isCorrect: false, rating: 1 });
  const afterLogs = await env.inst.getAllLogStats();
  assert.deepStrictEqual(afterLogs, { totalReviews: 7, correctReviews: 4 }, '[G1b-2-6] logReview increments totalReviews & correctReviews in O(1)');
  assert.strictEqual(getCursorCalls(), 1, '[G1b-2-7] getAllLogStats after logReview still uses 0 cursor scans');

  // 4. Concurrent burst of logReview() calls preserves every increment
  await Promise.all(
    Array.from({ length: 10 }, (_, idx) =>
      env.inst.logReview({ cardId: 'c_1', deckId: 'd_1', isCorrect: idx % 2 === 0, rating: idx % 2 === 0 ? 3 : 1 })
    )
  );
  const afterBurst = await env.inst.getAllLogStats();
  assert.deepStrictEqual(afterBurst, { totalReviews: 17, correctReviews: 9 }, '[G1b-2-8] Concurrent logReview burst drops zero increments');
  assert.strictEqual(getCursorCalls(), 1, '[G1b-2-9] Still 0 additional cursor scans after concurrent burst');

  // 5. deleteLog() decrements accurately and ignores non-existent / already-deleted IDs
  await env.inst.deleteLog(logCorrect.id);
  assert.deepStrictEqual(await env.inst.getAllLogStats(), { totalReviews: 16, correctReviews: 8 }, '[G1b-2-10] deleteLog(correct) decrements both totalReviews and correctReviews');
  await env.inst.deleteLog(logWrong.id);
  assert.deepStrictEqual(await env.inst.getAllLogStats(), { totalReviews: 15, correctReviews: 8 }, '[G1b-2-11] deleteLog(wrong) decrements only totalReviews');
  await env.inst.deleteLog(logCorrect.id);
  await env.inst.deleteLog(999999);
  assert.deepStrictEqual(await env.inst.getAllLogStats(), { totalReviews: 15, correctReviews: 8 }, '[G1b-2-12] deleteLog on missing/already-deleted logId does NOT double-decrement');
  assert.strictEqual(getCursorCalls(), 1, '[G1b-2-13] deleteLog path keeps getAllLogStats at 0 additional cursor scans');

  // 6. Uninitialized meta stays uninitialized during logReview() until first getAllLogStats()
  const freshEnv = createTransactionalIdb({ includeMedia: true });
  const getFreshCursors = attachCursorSpy(freshEnv);
  await freshEnv.inst.logReview({ cardId: 'c_1', deckId: 'd_1', isCorrect: true, rating: 3 });
  assert.strictEqual(freshEnv.committed.meta.get('lifetime_log_stats'), undefined, '[G1b-2-14] logReview leaves uninitialized meta["lifetime_log_stats"] uninitialized');
  assert.deepStrictEqual(await freshEnv.inst.getAllLogStats(), { totalReviews: 1, correctReviews: 1 }, '[G1b-2-15] First getAllLogStats computes baseline including prior logReview');
  assert.strictEqual(getFreshCursors(), 1, '[G1b-2-16] First getAllLogStats scans once');
  assert.deepStrictEqual(await freshEnv.inst.getAllLogStats(), { totalReviews: 1, correctReviews: 1 }, '[G1b-2-17] Second getAllLogStats uses cached counter');
  assert.strictEqual(getFreshCursors(), 1, '[G1b-2-18] Second getAllLogStats uses 0 cursor scans');

  // 7. restoreSnapshot() & importAll('replace') invalidate lifetime_log_stats cleanly
  await env.inst.createSnapshot('pre-clear');
  await env.inst.importAll({
    subjects: [{ id: 'subj_unassigned', name: 'Chưa phân loại', isDefault: true, order: 0 }],
    decks: [{ id: 'd_1', name: 'Deck 1', subjectId: 'subj_unassigned' }],
    cards: [{ id: 'c_1', deckId: 'd_1', subjectId: 'subj_unassigned', question: 'Q1', options: ['A. 1', 'B. 2'], answerIndex: 0 }]
  }, 'replace');
  assert.strictEqual(env.committed.meta.get('lifetime_log_stats')?.value, null, '[G1b-2-19] importAll("replace") sets meta["lifetime_log_stats"] to null');
  assert.deepStrictEqual(await env.inst.getAllLogStats(), { totalReviews: 0, correctReviews: 0 }, '[G1b-2-20] getAllLogStats recomputes {0, 0} after replace import');
  assert.strictEqual(getCursorCalls(), 2, '[G1b-2-21] Recompute after replace runs 1 cursor scan');

  await env.inst.logReview({ cardId: 'c_1', deckId: 'd_1', isCorrect: true, rating: 3 });
  assert.deepStrictEqual(await env.inst.getAllLogStats(), { totalReviews: 1, correctReviews: 1 }, '[G1b-2-22] Counter tracks new review before restoreSnapshot');
  await env.inst.restoreSnapshot(0);
  assert.strictEqual(env.committed.meta.get('lifetime_log_stats')?.value, null, '[G1b-2-23] restoreSnapshot invalidates meta["lifetime_log_stats"] to null');
  assert.deepStrictEqual(await env.inst.getAllLogStats(), { totalReviews: 0, correctReviews: 0 }, '[G1b-2-24] getAllLogStats self-heals after restoreSnapshot');
  assert.strictEqual(getCursorCalls(), 3, '[G1b-2-25] Recompute after restoreSnapshot runs 1 cursor scan');

  // 8. _migrateLegacyQuizDBIfNeeded invalidates any stale legacy lifetime_log_stats counter
  const legacyEnv = createTransactionalIdb({ includeMedia: true });
  legacyEnv.inst.db.close = () => {};
  legacyEnv.committed.logs.set(1, { id: 1, cardId: 'c1', isCorrect: true, timestamp: 1700000000000 });
  legacyEnv.committed.logs.set(2, { id: 2, cardId: 'c1', isCorrect: false, timestamp: 1700000000001 });
  legacyEnv.committed.meta.set('lifetime_log_stats', { key: 'lifetime_log_stats', value: { totalReviews: 99, correctReviews: 99, version: 1 } });

  const migEnv = createTransactionalIdb({ includeMedia: true });
  const getMigCursors = attachCursorSpy(migEnv);
  const savedIndexedDB = global.indexedDB;
  try {
    global.indexedDB = {
      databases: async () => [{ name: 'MindSparksQuizDB', version: 3 }],
      open: () => {
        const req = { result: null, error: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
          req.result = legacyEnv.inst.db;
          if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
        });
        return req;
      }
    };
    const migRes = await migEnv.inst._migrateLegacyQuizDBIfNeeded(migEnv.inst.db);
    assert.strictEqual(migRes.status, 'migrated', '[G1b-2-26] Legacy DB migration succeeds');
    assert.strictEqual(migEnv.committed.meta.get('lifetime_log_stats')?.value, null, '[G1b-2-27] _migrateLegacyQuizDBIfNeeded invalidates stale legacy lifetime_log_stats');
    assert.deepStrictEqual(await migEnv.inst.getAllLogStats(), { totalReviews: 2, correctReviews: 1 }, '[G1b-2-28] getAllLogStats recomputes exact migrated totals');
    assert.strictEqual(getMigCursors(), 1, '[G1b-2-29] Recompute after legacy migration runs 1 cursor scan');
  } finally {
    global.indexedDB = savedIndexedDB;
  }
});

test('[Wave G1b-3] Production build bundles 6 DB files into dist/js/db.js, strips dev script tags, and removes dist/js/db/', () => {
  const distDbPath = path.join(ROOT_DIR, 'dist/js/db.js');
  const distIndexPath = path.join(ROOT_DIR, 'dist/index.html');
  if (!fs.existsSync(distDbPath) || !fs.existsSync(distIndexPath)) {
    runBuild();
  }

  assert(fs.existsSync(distDbPath), '[G1b-3-1] dist/js/db.js exists');
  assert(!fs.existsSync(path.join(ROOT_DIR, 'dist/js/db')), '[G1b-3-2] dist/js/db/ directory does not exist in production build');

  const distDbCode = fs.readFileSync(distDbPath, 'utf8');
  validateJsSyntax(distDbCode, 'dist/js/db.js');

  const distIndex = fs.readFileSync(distIndexPath, 'utf8');
  assert(distIndex.includes('./js/db.js'), '[G1b-3-3] dist/index.html retains ./js/db.js');
  assert(!/\.\/js\/db\/db-[a-z-]+\.js/i.test(distIndex), '[G1b-3-4] dist/index.html strips all dev ./js/db/db-*.js script tags');

  const srcIndex = readProjectFile('index.html');
  for (const rel of SUBMODULES) {
    assert(srcIndex.includes(`./${rel}`), `[G1b-3-5] Dev index.html loads ./${rel}`);
  }
  const lastSubmodulePos = srcIndex.indexOf('./js/db/db-backup.js');
  const dbFacadePos = srcIndex.indexOf('./js/db.js');
  assert(lastSubmodulePos !== -1 && dbFacadePos > lastSubmodulePos, '[G1b-3-6] Dev index.html loads js/db.js after all 5 submodules');

  // Execute minified dist/js/db.js in a clean browser-like VM scope
  const vmGlobal = {
    indexedDB: { open: () => ({}) },
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    Promise,
    Error,
    RegExp,
    JSON,
    URL,
    Blob: typeof Blob !== 'undefined' ? Blob : undefined,
    setTimeout,
    clearTimeout
  };
  vmGlobal.window = vmGlobal;
  vmGlobal.self = vmGlobal;
  vmGlobal.globalThis = vmGlobal;
  vm.createContext(vmGlobal);
  vm.runInContext(distDbCode, vmGlobal, { filename: 'dist/js/db.js' });

  assert(typeof vmGlobal.QuizDatabase === 'function', '[G1b-3-7] dist/js/db.js defines window.QuizDatabase');
  assert(vmGlobal.db instanceof vmGlobal.QuizDatabase, '[G1b-3-8] dist/js/db.js defines window.db instance');
  for (const methodName of EXPECTED_METHODS) {
    assert(
      typeof vmGlobal.QuizDatabase.prototype[methodName] === 'function',
      `[G1b-3-9] dist/js/db.js QuizDatabase.prototype.${methodName} exists`
    );
  }
});
