const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  createAssertTracker,
  createTransactionalIdb
} = require('./helpers/test-env');

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] brand-migration.test.js: ${tracker.getCount()}`);
});

function createBootSandbox(storageMap) {
  const attrs = {};
  const props = {};
  const classes = new Set();
  const docEl = {
    classList: {
      add(...xs) { xs.forEach((x) => classes.add(x)); },
      remove(...xs) { xs.forEach((x) => classes.delete(x)); },
      contains(x) { return classes.has(x); }
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] || null; },
    style: {
      setProperty(k, v) { props[k] = String(v); },
      removeProperty(k) { delete props[k]; }
    }
  };
  return {
    attrs,
    props,
    classes,
    sandbox: {
      location: { hostname: 'localhost' },
      navigator: {},
      localStorage: {
        getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
        setItem(k, v) { storageMap.set(k, String(v)); },
        removeItem(k) { storageMap.delete(k); }
      },
      document: {
        readyState: 'complete',
        documentElement: docEl,
        body: { classList: { add() {}, contains: () => false } },
        querySelector: () => null,
        getElementById: () => null,
        addEventListener() {}
      }
    }
  };
}

test('[Brand-1] boot.js synchronously migrates all 7 legacy localStorage keys without overwriting existing tinhminh_*', () => {
  const bootJs = readProjectFile('js/boot.js');

  // Case A: All 7 legacy keys present, no new keys -> migrate all & delete old keys
  const storeA = new Map([
    ['mindsparks_theme', 'monochrome'],
    ['mindsparks_sidebar_collapsed', '1'],
    ['mindsparks_bg_src', './backgrounds/bg-noir-mono.webp'],
    ['mindsparks_anim_speed', '2x'],
    ['mindsparks_lofi_volume', '0.42'],
    ['mindsparks_lofi_track_index', '3'],
    ['mindsparks_last_quote_idx', '7']
  ]);
  const envA = createBootSandbox(storeA);
  vm.runInNewContext(bootJs, envA.sandbox);

  assert.strictEqual(storeA.get('tinhminh_theme'), 'monochrome', 'Migrates theme');
  assert.strictEqual(storeA.get('tinhminh_sidebar_collapsed'), '1', 'Migrates sidebar collapsed');
  assert.strictEqual(storeA.get('tinhminh_bg_src'), './backgrounds/bg-noir-mono.webp', 'Migrates bg src');
  assert.strictEqual(storeA.get('tinhminh_anim_speed'), '2x', 'Migrates anim speed');
  assert.strictEqual(storeA.get('tinhminh_lofi_volume'), '0.42', 'Migrates lofi volume');
  assert.strictEqual(storeA.get('tinhminh_lofi_track_index'), '3', 'Migrates lofi track index');
  assert.strictEqual(storeA.get('tinhminh_last_quote_idx'), '7', 'Migrates last quote idx');

  for (const oldKey of [
    'mindsparks_theme',
    'mindsparks_sidebar_collapsed',
    'mindsparks_bg_src',
    'mindsparks_anim_speed',
    'mindsparks_lofi_volume',
    'mindsparks_lofi_track_index',
    'mindsparks_last_quote_idx'
  ]) {
    assert.strictEqual(storeA.has(oldKey), false, `Removes old key ${oldKey}`);
  }
  assert.strictEqual(envA.attrs['data-theme'], 'monochrome', 'Applies migrated theme immediately during boot');
  assert.strictEqual(envA.attrs['data-anim'], '2x', 'Applies migrated anim speed immediately during boot');
  assert.strictEqual(envA.classes.has('sidebar-collapsed'), true, 'Applies migrated sidebar-collapsed class during boot');

  // Case B: Existing tinhminh_* key must NOT be overwritten by legacy key
  const storeB = new Map([
    ['tinhminh_theme', 'white-orange'],
    ['mindsparks_theme', 'monochrome'],
    ['mindsparks_lofi_volume', '0.25']
  ]);
  const envB = createBootSandbox(storeB);
  vm.runInNewContext(bootJs, envB.sandbox);

  assert.strictEqual(storeB.get('tinhminh_theme'), 'white-orange', 'Does NOT overwrite existing tinhminh_theme');
  assert.strictEqual(storeB.get('mindsparks_theme'), 'monochrome', 'Leaves untouched legacy key when new key already exists');
  assert.strictEqual(storeB.get('tinhminh_lofi_volume'), '0.25', 'Still migrates other missing keys');
  assert.strictEqual(storeB.has('mindsparks_lofi_volume'), false, 'Removes migrated legacy key');
});

test('[Brand-2] db.js _migrateLegacyQuizDBIfNeeded copies all stores atomically, is idempotent, skips non-empty, and never deletes legacy DB', async () => {
  const savedIndexedDB = global.indexedDB;
  try {
    // Helper to build a mock indexedDB around an existing legacy transactional DB
    const buildMockIndexedDB = ({ legacyDbConn, hasLegacy, withDatabasesApi = true }) => {
      let deleteCalls = 0;
      let openCalls = 0;
      let upgradeAborted = false;
      const mockIdb = {
        deleteDatabase() {
          deleteCalls++;
          throw new Error('deleteDatabase must NEVER be called on legacy DB');
        },
        open(name) {
          openCalls++;
          const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
          queueMicrotask(() => {
            if (name === 'MindSparksQuizDB' && hasLegacy && legacyDbConn) {
              req.result = legacyDbConn;
              if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
              return;
            }
            // Simulate non-existent DB triggering onupgradeneeded
            const upgradeTx = {
              abort() { upgradeAborted = true; }
            };
            req.transaction = upgradeTx;
            if (typeof req.onupgradeneeded === 'function') {
              req.onupgradeneeded({ target: req });
            }
            if (upgradeAborted) {
              req.error = Object.assign(new Error('AbortError'), { name: 'AbortError' });
              if (typeof req.onerror === 'function') req.onerror({ target: req });
            } else {
              req.result = { close() {} };
              if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
            }
          });
          return req;
        }
      };
      if (withDatabasesApi) {
        mockIdb.databases = async () => (hasLegacy ? [{ name: 'MindSparksQuizDB', version: 3 }] : []);
      }
      return {
        mockIdb,
        getDeleteCalls: () => deleteCalls,
        getOpenCalls: () => openCalls,
        wasUpgradeAborted: () => upgradeAborted
      };
    };

    // Scenario 1: Empty newDb + populated legacyDb -> copies all 6 stores, preserves Blob & keys, writes sentinel
    const legacyEnv = createTransactionalIdb({ includeMedia: true });
    let legacyClosed = false;
    legacyEnv.inst.db.close = () => { legacyClosed = true; };
    const sampleBlob = new Blob(['img-bytes'], { type: 'image/webp' });
    legacyEnv.committed.subjects.set('subj_1', { id: 'subj_1', name: 'Toán', order: 0 });
    legacyEnv.committed.decks.set('deck_1', { id: 'deck_1', name: 'Giải tích', subjectId: 'subj_1' });
    legacyEnv.committed.cards.set('card_1', { id: 'card_1', deckId: 'deck_1', question: '1+1?', image: 'media:med_1' });
    legacyEnv.committed.logs.set(1, { id: 1, cardId: 'card_1', timestamp: 1700000000000 });
    legacyEnv.committed.meta.set('streak', { key: 'streak', value: { count: 5 } });
    legacyEnv.committed.media.set('med_1', { id: 'med_1', blob: sampleBlob, mimeType: 'image/webp' });

    const newEnv = createTransactionalIdb({ includeMedia: true });
    const idb1 = buildMockIndexedDB({ legacyDbConn: legacyEnv.inst.db, hasLegacy: true, withDatabasesApi: true });
    global.indexedDB = idb1.mockIdb;

    const res1 = await newEnv.inst._migrateLegacyQuizDBIfNeeded(newEnv.inst.db);
    assert.strictEqual(res1.status, 'migrated', 'Reports status migrated');
    assert.strictEqual(newEnv.committed.subjects.size, 1, 'Migrates subjects');
    assert.strictEqual(newEnv.committed.decks.size, 1, 'Migrates decks');
    assert.strictEqual(newEnv.committed.cards.size, 1, 'Migrates cards');
    assert.strictEqual(newEnv.committed.logs.size, 1, 'Migrates logs');
    assert.strictEqual(newEnv.committed.media.size, 1, 'Migrates media');
    assert.strictEqual(newEnv.committed.media.get('med_1').blob instanceof Blob, true, 'Preserves Blob instance');
    assert.strictEqual(newEnv.committed.meta.get('streak').value.count, 5, 'Preserves legacy meta');
    assert.strictEqual(newEnv.committed.meta.get('legacy_db_migrated_v1').value.status, 'migrated', 'Writes migration sentinel');
    assert.strictEqual(legacyClosed, true, 'Closes legacy DB cleanly');
    assert.strictEqual(idb1.getDeleteCalls(), 0, 'Never calls deleteDatabase');

    // Idempotency: second call returns sentinel without opening legacy DB again
    const opensBefore = idb1.getOpenCalls();
    const res1Again = await newEnv.inst._migrateLegacyQuizDBIfNeeded(newEnv.inst.db);
    assert.strictEqual(res1Again.status, 'migrated', 'Second call returns existing sentinel');
    assert.strictEqual(idb1.getOpenCalls(), opensBefore, 'Second call does not re-open legacy DB');

    // Scenario 2: Non-empty newDb -> skips migration & writes skipped_non_empty sentinel
    const nonEmptyEnv = createTransactionalIdb({ includeMedia: true });
    nonEmptyEnv.committed.cards.set('existing_card', { id: 'existing_card', question: 'Already here' });
    const idb2 = buildMockIndexedDB({ legacyDbConn: legacyEnv.inst.db, hasLegacy: true, withDatabasesApi: true });
    global.indexedDB = idb2.mockIdb;

    const res2 = await nonEmptyEnv.inst._migrateLegacyQuizDBIfNeeded(nonEmptyEnv.inst.db);
    assert.strictEqual(res2.status, 'skipped_non_empty', 'Skips when newDb already has data');
    assert.strictEqual(nonEmptyEnv.committed.meta.get('legacy_db_migrated_v1').value.status, 'skipped_non_empty', 'Writes skipped_non_empty sentinel');
    assert.strictEqual(idb2.getOpenCalls(), 0, 'Does not open legacy DB when newDb is non-empty');
    assert.strictEqual(idb2.getDeleteCalls(), 0, 'Never calls deleteDatabase');

    // Scenario 3: Fresh install without indexedDB.databases() -> aborts upgrade transaction & records no_legacy_db
    const freshEnv = createTransactionalIdb({ includeMedia: true });
    const idb3 = buildMockIndexedDB({ legacyDbConn: null, hasLegacy: false, withDatabasesApi: false });
    global.indexedDB = idb3.mockIdb;

    const res3 = await freshEnv.inst._migrateLegacyQuizDBIfNeeded(freshEnv.inst.db);
    assert.strictEqual(res3.status, 'no_legacy_db', 'Fallback detects absent legacy DB');
    assert.strictEqual(idb3.wasUpgradeAborted(), true, 'Aborts upgrade transaction to avoid creating empty legacy DB');
    assert.strictEqual(freshEnv.committed.meta.get('legacy_db_migrated_v1').value.status, 'no_legacy_db', 'Writes no_legacy_db sentinel');
  } finally {
    global.indexedDB = savedIndexedDB;
  }
});

test('[Brand-3] Static hygiene check: zero stray MindSparks/mindsparks identifiers outside explicit legacy migration constants & docs', () => {
  const allowedLinePatternsByFile = {
    'js/db.js': [
      /^const LEGACY_DB_NAME = 'MindSparksQuizDB';$/,
      /^const LEGACY_QUIZ_LOFI_DB_NAME = 'MindSparksLofiDB';$/
    ],
    'js/lofi-music.js': [/^const LEGACY_LOFI_DB_NAME = 'MindSparksLofiDB';$/],
    'js/boot.js': [/^\['mindsparks_[a-z_]+',\s*'tinhminh_[a-z_]+'\],?$/],
    'DESIGN.md': [/auto-migration from legacy `MindSparksQuizDB`/],
    'PRODUCT.md': [/từ `MindSparksQuizDB`/]
  };

  const scanDirs = ['js', 'scripts', 'css'];
  const scanFiles = [
    'sw.js',
    'index.html',
    'manifest.json',
    'README.md',
    'ARCHITECTURE_GRAPH.md',
    'DESIGN.md',
    'PRODUCT.md'
  ];

  const collectFiles = (dirRel) => {
    const out = [];
    const absDir = path.join(ROOT_DIR, dirRel);
    if (!fs.existsSync(absDir)) return out;
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      const rel = path.join(dirRel, entry.name).replace(/\\/g, '/');
      if (entry.isDirectory()) out.push(...collectFiles(rel));
      else if (/\.(?:js|css|html|json|md)$/i.test(entry.name)) out.push(rel);
    }
    return out;
  };

  const allFiles = [...scanFiles, ...scanDirs.flatMap(collectFiles)];
  const strayMatches = [];

  for (const rel of allFiles) {
    const abs = path.join(ROOT_DIR, rel);
    if (!fs.existsSync(abs)) continue;
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    const allowedPatterns = allowedLinePatternsByFile[rel] || [];
    lines.forEach((line, idx) => {
      if (!/mindsparks/i.test(line)) return;
      const trimmed = line.trim();
      const isAllowed = allowedPatterns.some((re) => re.test(trimmed));
      if (!isAllowed) {
        strayMatches.push(`${rel}:${idx + 1}: ${trimmed}`);
      }
    });
  }

  assert.strictEqual(
    strayMatches.length,
    0,
    `No stray mindsparks references remain:\n${strayMatches.join('\n')}`
  );
});

test('[Brand-4] lofi-music.js _migrateLegacyLofiDBIfNeeded copies tracks, sets flag, and never deletes legacy DB', async () => {
  const lofiSrc = readProjectFile('js/lofi-music.js');
  const lsMap = new Map();
  let deleteCalls = 0;

  const makeTracksDb = (initialTracks) => {
    const map = new Map(initialTracks.map((t) => [t.id, t]));
    let closed = false;
    return {
      map,
      wasClosed: () => closed,
      conn: {
        objectStoreNames: { contains: (n) => n === 'tracks' },
        close() { closed = true; },
        transaction(storeName, mode) {
          const tx = { oncomplete: null, onerror: null, onabort: null };
          let pending = 0;
          const finishIfDone = () => {
            if (pending === 0) queueMicrotask(() => { if (typeof tx.oncomplete === 'function') tx.oncomplete(); });
          };
          const makeReq = (fn) => {
            pending++;
            const req = { result: undefined, onsuccess: null, onerror: null };
            queueMicrotask(() => {
              req.result = fn();
              if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
              pending--;
              finishIfDone();
            });
            return req;
          };
          return Object.assign(tx, {
            objectStore() {
              return {
                count: () => makeReq(() => map.size),
                getAll: () => makeReq(() => Array.from(map.values())),
                put: (rec) => makeReq(() => { map.set(rec.id, rec); return rec.id; })
              };
            }
          });
        }
      }
    };
  };

  const legacyTracks = makeTracksDb([
    { id: 'lofi_1', title: 'Rain', blob: new Blob(['audio'], { type: 'audio/mpeg' }) }
  ]);
  const newTracks = makeTracksDb([]);

  const sandbox = {
    window: {},
    console,
    Blob,
    localStorage: {
      getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
      setItem: (k, v) => lsMap.set(k, String(v))
    },
    indexedDB: {
      databases: async () => [{ name: 'MindSparksLofiDB', version: 1 }],
      deleteDatabase() { deleteCalls++; throw new Error('Must not delete legacy Lofi DB'); },
      open(name) {
        const req = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
          if (name === 'MindSparksLofiDB') {
            req.result = legacyTracks.conn;
            if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
          }
        });
        return req;
      }
    }
  };
  vm.runInNewContext(`${lofiSrc}\nwindow.__LofiClass = LofiMusicPlayer;`, sandbox);
  await sandbox.window.__LofiClass.prototype._migrateLegacyLofiDBIfNeeded.call({}, newTracks.conn);

  assert.strictEqual(newTracks.map.size, 1, 'Copies legacy lofi track to TinhMinhLaKeyLofiDB');
  assert.strictEqual(newTracks.map.get('lofi_1').blob instanceof Blob, true, 'Preserves track Blob');
  assert.strictEqual(lsMap.get('tinhminh_lofi_db_migrated'), 'migrated', 'Sets tinhminh_lofi_db_migrated flag');
  assert.strictEqual(legacyTracks.wasClosed(), true, 'Closes legacy Lofi DB');
  assert.strictEqual(deleteCalls, 0, 'Never calls deleteDatabase on MindSparksLofiDB');
});
