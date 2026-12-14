const fs = require('fs');
const path = require('path');
const strictAssert = require('node:assert/strict');

const ROOT_DIR = path.resolve(__dirname, '../..');

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

const STUDY_SUBMODULE_ORDER = [
  'study-undo.js',
  'study-session.js',
  'study-quiz.js',
  'study-flashcard.js',
  'study-topic-picker.js',
  'study-modals.js'
];

function collectJsRecursive(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectJsRecursive(full));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  const sortKey = (fullPath) => {
    const base = path.basename(fullPath);
    const idx = STUDY_SUBMODULE_ORDER.indexOf(base);
    return idx === -1 ? fullPath : path.join(path.dirname(fullPath), `${String(idx).padStart(2, '0')}_${base}`);
  };
  return out.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
}

function readAppBundleSource() {
  const modDir = path.join(ROOT_DIR, 'js', 'modules');
  const modFiles = collectJsRecursive(modDir);
  return [
    path.join(ROOT_DIR, 'js', 'boot.js'),
    path.join(ROOT_DIR, 'js', 'app.js'),
    ...modFiles
  ]
    .filter((p) => fs.existsSync(p))
    .map((p) => fs.readFileSync(p, 'utf8'))
    .join('\n');
}

function readStudyBundleSource() {
  const studyDir = path.join(ROOT_DIR, 'js', 'modules', 'study');
  const subFiles = collectJsRecursive(studyDir);
  return [
    ...subFiles,
    path.join(ROOT_DIR, 'js', 'modules', 'study.js')
  ]
    .filter((p) => fs.existsSync(p))
    .map((p) => fs.readFileSync(p, 'utf8'))
    .join('\n');
}

function readDbBundleSource() {
  const dbFiles = [
    path.join(ROOT_DIR, 'js', 'db', 'db-migration.js'),
    path.join(ROOT_DIR, 'js', 'db', 'db-media.js'),
    path.join(ROOT_DIR, 'js', 'db', 'db-entities.js'),
    path.join(ROOT_DIR, 'js', 'db', 'db-queries.js'),
    path.join(ROOT_DIR, 'js', 'db', 'db-backup.js'),
    path.join(ROOT_DIR, 'js', 'db.js')
  ];
  return dbFiles
    .filter((p) => fs.existsSync(p))
    .map((p) => fs.readFileSync(p, 'utf8'))
    .join('\n');
}

let _legacyLoaded = false;
function loadLegacyGlobals() {
  if (typeof global.window === 'undefined') {
    global.window = {};
  }
  if (_legacyLoaded && global.SRS && global.AIParser && global.LMSParser) {
    return { SRS: global.SRS, AIParser: global.AIParser, LMSParser: global.LMSParser };
  }
  const srsContent = fs.readFileSync(path.join(ROOT_DIR, 'js/srs.js'), 'utf8');
  const parserContent = fs.readFileSync(path.join(ROOT_DIR, 'js/parser.js'), 'utf8');
  // eslint-disable-next-line no-eval
  (0, eval)(srsContent.replace('const SRS =', 'global.SRS ='));
  // eslint-disable-next-line no-eval
  (0, eval)(
    parserContent
      .replace('const AIParser =', 'global.AIParser =')
      .replace('const LMSParser =', 'global.LMSParser =')
  );
  _legacyLoaded = true;
  return { SRS: global.SRS, AIParser: global.AIParser, LMSParser: global.LMSParser };
}

function createAssertTracker() {
  let count = 0;
  function assert(condition, message) {
    count++;
    strictAssert.ok(Boolean(condition), message || `Assertion #${count} failed`);
  }
  for (const [key, val] of Object.entries(strictAssert)) {
    if (typeof val === 'function') {
      assert[key] = (...args) => {
        count++;
        return val.apply(strictAssert, args);
      };
    } else {
      assert[key] = val;
    }
  }
  return {
    assert,
    getCount: () => count
  };
}

function createTransactionalIdb({ includeMedia = true } = {}) {
  const { QuizDatabase } = require(path.join(ROOT_DIR, 'js/db.js'));
  const committed = {
    subjects: new Map(),
    decks: new Map(),
    cards: new Map(),
    logs: new Map(),
    meta: new Map()
  };
  if (includeMedia) {
    committed.media = new Map();
  }

  let failCardPutAt = -1;
  let failMediaPutAt = -1;

  const cloneVal = (v) => {
    if (v === null || v === undefined || typeof v !== 'object') return v;
    if (typeof structuredClone === 'function') return structuredClone(v);
    return JSON.parse(JSON.stringify(v));
  };

  const makeTx = (storeNames, mode = 'readonly') => {
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    const staged = new Map();
    for (const n of names) {
      const base = committed[n] || new Map();
      const copy = new Map();
      for (const [k, v] of base.entries()) {
        copy.set(k, cloneVal(v));
      }
      staged.set(n, copy);
    }

    let pending = 0;
    let finished = false;
    let aborted = false;
    let cardPutCounter = 0;
    let mediaPutCounter = 0;

    const tx = {
      mode,
      error: null,
      oncomplete: null,
      onerror: null,
      onabort: null,
      objectStoreNames: { contains: (n) => Boolean(committed[n]) },
      abort() {
        if (finished || aborted) return;
        aborted = true;
        finished = true;
        if (!tx.error) {
          const abortErr = new Error('AbortError');
          abortErr.name = 'AbortError';
          tx.error = abortErr;
        }
        queueMicrotask(() => {
          if (typeof tx.onabort === 'function') tx.onabort({ target: tx });
        });
      },
      objectStore(name) {
        if (finished || aborted) {
          const inactive = new Error('TransactionInactiveError');
          inactive.name = 'TransactionInactiveError';
          throw inactive;
        }
        const map = staged.get(name);
        if (!map) {
          throw new Error(`Object store "${name}" not included in transaction`);
        }

        const scheduleReq = (computeFn) => {
          pending++;
          const req = { result: undefined, error: null, onsuccess: null, onerror: null };
          queueMicrotask(() => {
            if (aborted) return;
            try {
              req.result = computeFn();
              if (typeof req.onsuccess === 'function') {
                req.onsuccess({ target: req });
              }
            } catch (err) {
              req.error = err;
              tx.error = err;
              if (typeof req.onerror === 'function') {
                req.onerror({ target: req });
              }
              if (!aborted) {
                aborted = true;
                finished = true;
                if (typeof tx.onerror === 'function') tx.onerror({ target: tx });
                if (typeof tx.onabort === 'function') tx.onabort({ target: tx });
              }
              return;
            }
            pending--;
            if (pending === 0 && !aborted && !finished) {
              queueMicrotask(() => {
                if (pending === 0 && !aborted && !finished) {
                  finished = true;
                  if (mode === 'readwrite') {
                    for (const [sName, sMap] of staged.entries()) {
                      committed[sName] = sMap;
                    }
                  }
                  if (typeof tx.oncomplete === 'function') {
                    tx.oncomplete({ target: tx });
                  }
                }
              });
            }
          });
          return req;
        };

        return {
          indexNames: {
            contains: (idxName) =>
              (name === 'decks' && idxName === 'subjectId') ||
              (name === 'cards' && (idxName === 'deckId' || idxName === 'subjectId')) ||
              (name === 'logs' && idxName === 'timestamp')
          },
          get: (k) => scheduleReq(() => {
            const v = map.get(k);
            return v !== undefined ? cloneVal(v) : undefined;
          }),
          getAll: () => scheduleReq(() => Array.from(map.values()).map(cloneVal)),
          getAllKeys: () => scheduleReq(() => Array.from(map.keys())),
          put: (v) => scheduleReq(() => {
            if (name === 'cards') {
              cardPutCounter++;
              if (failCardPutAt > 0 && cardPutCounter === failCardPutAt) {
                const qErr = new Error('Storage quota exceeded');
                qErr.name = 'QuotaExceededError';
                qErr.code = 22;
                throw qErr;
              }
            }
            if (name === 'media') {
              mediaPutCounter++;
              if (failMediaPutAt > 0 && mediaPutCounter === failMediaPutAt) {
                const mErr = new Error('Simulated media write failure');
                mErr.name = 'QuotaExceededError';
                mErr.code = 22;
                throw mErr;
              }
            }
            const key = name === 'meta' ? v.key : (v.id !== undefined ? v.id : ('auto_' + map.size));
            map.set(key, cloneVal(v));
            return key;
          }),
          add: (v) => scheduleReq(() => {
            const key = v.id !== undefined ? v.id : ('log_' + (map.size + 1));
            map.set(key, cloneVal(v));
            return key;
          }),
          delete: (k) => scheduleReq(() => {
            map.delete(k);
            return undefined;
          }),
          clear: () => scheduleReq(() => {
            map.clear();
            return undefined;
          }),
          openCursor: () => {
            pending++;
            const req = { result: null, error: null, onsuccess: null, onerror: null };
            const rows = Array.from(map.values()).map(cloneVal);
            let idx = 0;
            const step = () => {
              queueMicrotask(() => {
                if (aborted) return;
                if (idx < rows.length) {
                  const value = rows[idx++];
                  req.result = { value, continue: () => step() };
                  if (typeof req.onsuccess === 'function') {
                    req.onsuccess({ target: req });
                  }
                } else {
                  req.result = null;
                  if (typeof req.onsuccess === 'function') {
                    req.onsuccess({ target: req });
                  }
                  pending--;
                  if (pending === 0 && !aborted && !finished) {
                    queueMicrotask(() => {
                      if (pending === 0 && !aborted && !finished) {
                        finished = true;
                        if (mode === 'readwrite') {
                          for (const [sName, sMap] of staged.entries()) {
                            committed[sName] = sMap;
                          }
                        }
                        if (typeof tx.oncomplete === 'function') {
                          tx.oncomplete({ target: tx });
                        }
                      }
                    });
                  }
                }
              });
            };
            step();
            return req;
          },
          index: (field) => ({
            getAll: (val) => scheduleReq(() =>
              Array.from(map.values())
                .filter((item) => item && item[field] !== null && item[field] !== undefined && item[field] === val)
                .map(cloneVal)
            ),
            getAllKeys: (val) => scheduleReq(() =>
              Array.from(map.entries())
                .filter(([, item]) => item && item[field] !== null && item[field] !== undefined && item[field] === val)
                .map(([k]) => k)
            )
          })
        };
      }
    };

    queueMicrotask(() => {
      if (pending === 0 && !aborted && !finished) {
        finished = true;
        if (typeof tx.oncomplete === 'function') tx.oncomplete({ target: tx });
      }
    });
    return tx;
  };

  const inst = new QuizDatabase();
  inst.db = {
    objectStoreNames: { contains: (n) => Boolean(committed[n]) },
    transaction: makeTx
  };
  inst.init = async () => inst.db;
  inst._tx = makeTx;

  return {
    inst,
    committed,
    setFailCardPutAt: (n) => { failCardPutAt = n; },
    setFailMediaPutAt: (n) => { failMediaPutAt = n; }
  };
}

module.exports = {
  ROOT_DIR,
  readProjectFile,
  readAppBundleSource,
  readStudyBundleSource,
  readDbBundleSource,
  loadLegacyGlobals,
  createAssertTracker,
  createTransactionalIdb
};
