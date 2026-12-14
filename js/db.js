/**
 * Database Module for TinhMinhLaKey
 * Uses IndexedDB for offline-first, virtually unlimited storage.
 */
const DB_NAME = 'TinhMinhLaKeyDB';
const LEGACY_DB_NAME = 'MindSparksQuizDB';
const LEGACY_QUIZ_LOFI_DB_NAME = 'MindSparksLofiDB';
const DB_VERSION = 3;

(function (root) {
  const existing = (root && root.TinhMinhSecurity) || {};
  const SAFE_ENTITY_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
  const SAFE_MEDIA_REF_RE = /^media:[a-zA-Z0-9_-]{1,128}$/;

  const isValidEntityId = existing.isValidEntityId || function isValidEntityId(id) {
    return typeof id === 'string' && SAFE_ENTITY_ID_RE.test(id);
  };

  const isMediaRef = existing.isMediaRef || function isMediaRef(val) {
    return typeof val === 'string' && SAFE_MEDIA_REF_RE.test(val.trim());
  };

  const extractMediaId = existing.extractMediaId || function extractMediaId(val) {
    return isMediaRef(val) ? val.trim().slice(6) : '';
  };

  const deterministicSafeEntityId = existing.deterministicSafeEntityId || function deterministicSafeEntityId(prefix, rawKey, usedSet) {
    const str = String(rawKey ?? '');
    let h1 = 0x811c9dc5;
    let h2 = 0xdeadbeef;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ ch, 2654435761) >>> 0;
    }
    const base = `${prefix}_remap_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
    let candidate = base;
    let seq = 1;
    while (usedSet && usedSet.has(candidate)) {
      candidate = `${base}_${seq++}`;
    }
    if (usedSet) usedSet.add(candidate);
    return candidate;
  };

  const sanitizeImageUrl = existing.sanitizeImageUrl || function sanitizeImageUrl(rawUrl, options = {}) {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    if (/[\x00-\x20\x7f]/.test(trimmed)) return '';

    if (/^data:/i.test(trimmed)) {
      return /^data:image\/(?:webp|png|jpeg|jpg|gif);base64,[A-Za-z0-9+/=_-]+$/i.test(trimmed)
        ? trimmed
        : '';
    }

    if (/^media:/i.test(trimmed)) {
      return SAFE_MEDIA_REF_RE.test(trimmed) ? trimmed : '';
    }

    const allowBlob = !options || options.allowBlob !== false;
    if (/^blob:/i.test(trimmed)) {
      if (!allowBlob) return '';
      if (trimmed.includes('..') || /["'<>()\\`;]/.test(trimmed)) return '';
      const blobRest = trimmed.slice(5);
      if (!blobRest || /^(?:javascript|data|vbscript):/i.test(blobRest)) return '';
      return /^blob:[A-Za-z0-9._:/-]+$/.test(trimmed) ? trimmed : '';
    }

    if (trimmed.includes(':') || trimmed.startsWith('/') || trimmed.includes('\\') || /["'<>()`;]/.test(trimmed)) {
      return '';
    }
    if (!trimmed.startsWith('./') && trimmed.includes('/')) {
      return '';
    }

    let decoded = trimmed;
    try {
      decoded = decodeURIComponent(trimmed);
    } catch (_) {
      return '';
    }
    if (
      decoded.includes(':') ||
      decoded.startsWith('/') ||
      decoded.includes('\\') ||
      /[\x00-\x1f\x7f"'<>()`;]/.test(decoded)
    ) {
      return '';
    }
    if (!decoded.startsWith('./') && decoded.includes('/')) {
      return '';
    }
    const cleanPath = decoded.split(/[?#]/)[0];
    if (!cleanPath) return '';
    const segments = cleanPath.split('/');
    const startIdx = segments[0] === '.' ? 1 : 0;
    if (segments.length <= startIdx) return '';
    for (let i = startIdx; i < segments.length; i++) {
      const seg = segments[i];
      if (!seg || seg === '.' || seg === '..') return '';
    }
    return trimmed;
  };

  const isAllowedImageUrl = existing.isAllowedImageUrl || function isAllowedImageUrl(rawUrl, options = {}) {
    return Boolean(sanitizeImageUrl(rawUrl, options));
  };

  const getCardImages = existing.getCardImages || function getCardImages(card, options = {}) {
    if (!card || typeof card !== 'object') return [];
    const allowBlob = Boolean(options && options.allowBlob);
    if (Array.isArray(card.images)) {
      const valid = card.images
        .map((src) => sanitizeImageUrl(src, { allowBlob }))
        .filter(Boolean);
      if (valid.length > 0) return valid;
    }
    const single = sanitizeImageUrl(card.image, { allowBlob });
    return single ? [single] : [];
  };

  const securityApi = Object.assign(existing, {
    isValidEntityId,
    isMediaRef,
    extractMediaId,
    deterministicSafeEntityId,
    sanitizeImageUrl,
    isAllowedImageUrl,
    getCardImages
  });

  if (root) {
    root.TinhMinhSecurity = securityApi;
    root.sanitizeImageUrl = sanitizeImageUrl;
    root.isAllowedImageUrl = isAllowedImageUrl;
    root.isValidEntityId = isValidEntityId;
  }
  if (typeof window !== 'undefined' && window !== root) {
    window.TinhMinhSecurity = securityApi;
    window.sanitizeImageUrl = sanitizeImageUrl;
    window.isAllowedImageUrl = isAllowedImageUrl;
    window.isValidEntityId = isValidEntityId;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this)));

class QuizDatabase {
  constructor() {
    this.db = null;
    this.initPromise = null;
    this._subjectCache = null;
    this.revision = 1;
    this._integrityVersion = 2;
    this.onMediaRevoke = null;
    this._mediaMigrationPromise = null;
    this._memCache = {
      revision: 1,
      cards: null,
      decks: null,
      subjects: null
    };
  }

  get _cardsCache() {
    return (this._memCache && this._memCache.revision === this.revision) ? this._memCache.cards : null;
  }
  set _cardsCache(val) {
    if (!this._memCache) this._memCache = { revision: this.revision, cards: null, decks: null, subjects: null };
    this._memCache.cards = val;
  }

  get _decksCache() {
    return (this._memCache && this._memCache.revision === this.revision) ? this._memCache.decks : null;
  }
  set _decksCache(val) {
    if (!this._memCache) this._memCache = { revision: this.revision, cards: null, decks: null, subjects: null };
    this._memCache.decks = val;
  }

  get _subjectsCache() {
    return (this._memCache && this._memCache.revision === this.revision) ? this._memCache.subjects : null;
  }
  set _subjectsCache(val) {
    if (!this._memCache) this._memCache = { revision: this.revision, cards: null, decks: null, subjects: null };
    this._memCache.subjects = val;
  }

  _bumpRevision() {
    this.invalidateSubjectCache();
  }

  async init() {
    if (this.db) return this.db;
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        const txn = event.target.transaction;

        // Subjects store (v2)
        if (!db.objectStoreNames.contains('subjects')) {
          const subjectStore = db.createObjectStore('subjects', { keyPath: 'id' });
          subjectStore.createIndex('name', 'name', { unique: false });
          subjectStore.createIndex('order', 'order', { unique: false });
        }

        // Decks store
        let deckStore;
        if (!db.objectStoreNames.contains('decks')) {
          deckStore = db.createObjectStore('decks', { keyPath: 'id' });
          deckStore.createIndex('name', 'name', { unique: false });
          deckStore.createIndex('updatedAt', 'updatedAt', { unique: false });
          deckStore.createIndex('subjectId', 'subjectId', { unique: false });
        } else if (txn) {
          deckStore = txn.objectStore('decks');
          if (!deckStore.indexNames.contains('subjectId')) {
            deckStore.createIndex('subjectId', 'subjectId', { unique: false });
          }
        }

        // Cards store
        let cardStore;
        if (!db.objectStoreNames.contains('cards')) {
          cardStore = db.createObjectStore('cards', { keyPath: 'id' });
          cardStore.createIndex('deckId', 'deckId', { unique: false });
          cardStore.createIndex('subjectId', 'subjectId', { unique: false });
          cardStore.createIndex('dueDate', 'srs.dueDate', { unique: false });
          cardStore.createIndex('state', 'srs.state', { unique: false });
        } else if (txn) {
          cardStore = txn.objectStore('cards');
          if (!cardStore.indexNames.contains('subjectId')) {
            cardStore.createIndex('subjectId', 'subjectId', { unique: false });
          }
        }

        // Study Logs store
        if (!db.objectStoreNames.contains('logs')) {
          const logStore = db.createObjectStore('logs', { keyPath: 'id', autoIncrement: true });
          logStore.createIndex('timestamp', 'timestamp', { unique: false });
          logStore.createIndex('cardId', 'cardId', { unique: false });
        }

        // Meta / Settings store
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }

        // Media Blob store (v3)
        if (!db.objectStoreNames.contains('media')) {
          db.createObjectStore('media', { keyPath: 'id' });
        }
      };

      request.onblocked = () => {
        console.warn('[DB] IndexedDB open blocked by another connection.');
      };

      request.onsuccess = async (event) => {
        const dbConn = event.target.result;
        this.db = dbConn;

        if (dbConn) {
          dbConn.onversionchange = () => {
            try { dbConn.close(); } catch (_) {}
            if (this.db === dbConn) {
              this.db = null;
              this.initPromise = null;
            }
          };
          dbConn.onclose = () => {
            if (this.db === dbConn) {
              this.db = null;
              this.initPromise = null;
            }
          };
        }

        try {
          await this._migrateLegacyQuizDBIfNeeded(dbConn);
          await this._migrateIfNeeded();
          await this._checkAndSeedDefaultData();
          if (this._hasMediaStore()) {
            await this.migrateInlineCardImagesToMedia();
          }
          resolve(dbConn);
        } catch (err) {
          try {
            if (dbConn && typeof dbConn.close === 'function') dbConn.close();
          } catch (_) {}
          this.db = null;
          this.initPromise = null;
          reject(err);
        }
      };

      request.onerror = (event) => {
        const err = event?.target?.error || new Error('IndexedDB open failed');
        console.error('IndexedDB error:', err);
        this.db = null;
        this.initPromise = null;
        reject(err);
      };
    });

    return this.initPromise;
  }

  async _migrateLegacyQuizDBIfNeeded(newDb) {
    if (!newDb || !newDb.objectStoreNames || typeof newDb.transaction !== 'function' || typeof indexedDB === 'undefined') {
      return { status: 'unsupported' };
    }
    const SENTINEL_KEY = 'legacy_db_migrated_v1';
    const DATA_STORES = ['subjects', 'decks', 'cards', 'logs', 'media'];
    const ALL_STORES = ['subjects', 'decks', 'cards', 'logs', 'meta', 'media'];

    const countStore = (dbConn, storeName) => {
      if (!dbConn.objectStoreNames || !dbConn.objectStoreNames.contains(storeName)) {
        return Promise.resolve(0);
      }
      const tx = dbConn.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      if (typeof store.count === 'function') {
        return this._promisify(store.count());
      }
      if (typeof store.getAllKeys === 'function') {
        return this._promisify(store.getAllKeys()).then((keys) => (Array.isArray(keys) ? keys.length : 0));
      }
      return this._promisify(store.getAll()).then((rows) => (Array.isArray(rows) ? rows.length : 0));
    };

    const readMetaKey = (dbConn, key) => {
      if (!dbConn.objectStoreNames || !dbConn.objectStoreNames.contains('meta')) {
        return Promise.resolve(null);
      }
      const tx = dbConn.transaction('meta', 'readonly');
      return this._promisify(tx.objectStore('meta').get(key)).then((row) => (row ? row.value : null));
    };

    const writeMetaKey = (dbConn, key, value) => {
      if (!dbConn.objectStoreNames || !dbConn.objectStoreNames.contains('meta')) {
        return Promise.resolve();
      }
      return new Promise((resolve, reject) => {
        const tx = dbConn.transaction('meta', 'readwrite');
        tx.objectStore('meta').put({ key, value });
        tx.oncomplete = () => resolve();
        tx.onerror = (e) => reject(e?.target?.error || tx.error || new Error('Meta write failed'));
        tx.onabort = (e) => reject(e?.target?.error || tx.error || new Error('Meta write aborted'));
      });
    };

    const openLegacyIfExists = () => new Promise((resolve, reject) => {
      let upgraded = false;
      const req = indexedDB.open(LEGACY_DB_NAME);
      req.onupgradeneeded = (e) => {
        upgraded = true;
        try {
          if (e?.target?.transaction && typeof e.target.transaction.abort === 'function') {
            e.target.transaction.abort();
          }
        } catch (_) {}
      };
      req.onsuccess = (e) => {
        const db = e?.target?.result || req.result || null;
        if (upgraded) {
          try { if (db && typeof db.close === 'function') db.close(); } catch (_) {}
          resolve(null);
          return;
        }
        resolve(db);
      };
      req.onerror = (e) => {
        if (upgraded) {
          resolve(null);
          return;
        }
        reject(e?.target?.error || req.error || new Error('Legacy DB open failed'));
      };
    });

    let legacyDb = null;
    try {
      const sentinel = await readMetaKey(newDb, SENTINEL_KEY);
      if (sentinel) return sentinel;

      let existingTotal = 0;
      for (const s of DATA_STORES) {
        existingTotal += await countStore(newDb, s);
      }
      if (existingTotal > 0) {
        const result = { status: 'skipped_non_empty', migratedAt: Date.now() };
        await writeMetaKey(newDb, SENTINEL_KEY, result);
        return result;
      }

      let legacyKnownPresent = false;
      if (typeof indexedDB.databases === 'function') {
        try {
          const dbs = await indexedDB.databases();
          if (Array.isArray(dbs)) {
            const exists = dbs.some((info) => info && info.name === LEGACY_DB_NAME);
            if (!exists) {
              const result = { status: 'no_legacy_db', migratedAt: Date.now() };
              await writeMetaKey(newDb, SENTINEL_KEY, result);
              return result;
            }
            legacyKnownPresent = true;
          }
        } catch (_) {}
      }

      legacyDb = await openLegacyIfExists();
      if (!legacyDb) {
        const result = { status: 'no_legacy_db', migratedAt: Date.now() };
        if (!legacyKnownPresent) {
          await writeMetaKey(newDb, SENTINEL_KEY, result);
        }
        return result;
      }

      const storesToCopy = ALL_STORES.filter(
        (s) => legacyDb.objectStoreNames && legacyDb.objectStoreNames.contains(s)
          && newDb.objectStoreNames && newDb.objectStoreNames.contains(s)
      );
      const recordsByStore = {};
      const counts = {};
      for (const s of storesToCopy) {
        const tx = legacyDb.transaction(s, 'readonly');
        const rows = await this._promisify(tx.objectStore(s).getAll());
        const list = Array.isArray(rows) ? rows : [];
        recordsByStore[s] = list;
        counts[s] = list.length;
      }

      const nonEmptyStores = storesToCopy.filter((s) => recordsByStore[s].length > 0);
      if (nonEmptyStores.length > 0) {
        await new Promise((resolve, reject) => {
          const tx = newDb.transaction(nonEmptyStores, 'readwrite');
          tx.oncomplete = () => resolve();
          tx.onerror = (e) => reject(e?.target?.error || tx.error || new Error('Legacy migration write failed'));
          tx.onabort = (e) => reject(e?.target?.error || tx.error || new Error('Legacy migration write aborted'));
          for (const s of nonEmptyStores) {
            const store = tx.objectStore(s);
            for (const rec of recordsByStore[s]) {
              store.put(rec);
            }
          }
        });
      }

      for (const s of storesToCopy) {
        const writtenCount = await countStore(newDb, s);
        const mismatch = s === 'meta' ? writtenCount < counts[s] : writtenCount !== counts[s];
        if (mismatch) {
          throw new Error(`Legacy migration count mismatch for store "${s}": expected ${counts[s]}, got ${writtenCount}`);
        }
      }

      const result = { status: 'migrated', counts, migratedAt: Date.now() };
      await writeMetaKey(newDb, SENTINEL_KEY, result);
      return result;
    } catch (err) {
      console.warn(`[DB] Legacy ${LEGACY_DB_NAME} migration failed:`, err);
      return { status: 'error', error: err?.message || String(err) };
    } finally {
      try {
        if (legacyDb && typeof legacyDb.close === 'function') {
          legacyDb.close();
        }
      } catch (_) {}
    }
  }

  async _probeDbExistsWithoutCreating(dbName) {
    if (typeof indexedDB === 'undefined' || !dbName) return false;
    if (typeof indexedDB.databases === 'function') {
      try {
        const dbs = await indexedDB.databases();
        if (Array.isArray(dbs)) {
          return dbs.some((info) => info && info.name === dbName);
        }
      } catch (_) {}
    }
    if (typeof indexedDB.open !== 'function') return false;
    return new Promise((resolve) => {
      let settled = false;
      let upgraded = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        resolve(Boolean(val));
      };
      let req;
      try {
        req = indexedDB.open(dbName);
      } catch (_) {
        done(false);
        return;
      }
      if (!req) {
        done(false);
        return;
      }
      req.onupgradeneeded = (e) => {
        upgraded = true;
        try {
          if (e?.target?.transaction && typeof e.target.transaction.abort === 'function') {
            e.target.transaction.abort();
          }
        } catch (_) {}
      };
      req.onsuccess = (e) => {
        const conn = e?.target?.result || req.result || null;
        try {
          if (conn && typeof conn.close === 'function') conn.close();
        } catch (_) {}
        done(!upgraded);
      };
      req.onerror = () => done(false);
      req.onblocked = () => done(false);
    });
  }

  async checkLegacyDbExists() {
    if (typeof indexedDB === 'undefined') return false;
    if (typeof indexedDB.databases === 'function') {
      try {
        const dbs = await indexedDB.databases();
        if (Array.isArray(dbs)) {
          return dbs.some((info) => info && (info.name === LEGACY_DB_NAME || info.name === LEGACY_QUIZ_LOFI_DB_NAME));
        }
      } catch (_) {}
    }
    const [hasQuizLegacy, hasLofiLegacy] = await Promise.all([
      this._probeDbExistsWithoutCreating(LEGACY_DB_NAME),
      this._probeDbExistsWithoutCreating(LEGACY_QUIZ_LOFI_DB_NAME)
    ]);
    return Boolean(hasQuizLegacy || hasLofiLegacy);
  }

  async deleteLegacyDatabases() {
    const sentinel = await this.getMeta('legacy_db_migrated_v1', null);
    if (!sentinel) {
      return {
        deleted: false,
        status: 'refused_missing_sentinel',
        error: 'Chưa xác minh hoàn tất chuyển đổi dữ liệu (thiếu legacy_db_migrated_v1).'
      };
    }
    if (typeof indexedDB === 'undefined' || typeof indexedDB.deleteDatabase !== 'function') {
      return {
        deleted: false,
        status: 'unsupported',
        error: 'Trình duyệt không hỗ trợ xóa IndexedDB.'
      };
    }

    const deleteSingleDb = (dbName) => new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const finish = (outcome) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(outcome);
      };
      let req;
      try {
        req = indexedDB.deleteDatabase(dbName);
      } catch (err) {
        finish({ ok: false, error: err?.message || String(err) });
        return;
      }
      if (!req) {
        finish({ ok: true });
        return;
      }
      timer = setTimeout(() => finish({ ok: false, blocked: true, error: `Timeout deleting ${dbName}` }), 2500);
      req.onsuccess = () => finish({ ok: true });
      req.onerror = (e) => finish({ ok: false, error: e?.target?.error?.message || 'deleteDatabase error' });
      req.onblocked = () => {
        // Wait briefly in case an existing handle closes; timeout fallback ensures no hang
      };
    });

    const targets = [LEGACY_DB_NAME, LEGACY_QUIZ_LOFI_DB_NAME];
    const results = [];
    for (const dbName of targets) {
      results.push({ name: dbName, ...(await deleteSingleDb(dbName)) });
    }
    const failed = results.find((r) => !r.ok);
    if (failed) {
      return {
        deleted: false,
        status: failed.blocked ? 'blocked' : 'error',
        error: failed.error || 'Không thể xóa cơ sở dữ liệu cũ.',
        results
      };
    }
    return {
      deleted: true,
      status: 'deleted',
      databases: targets
    };
  }

  async _loadSampleData() {
    let sampleData = null;
    // 1. Browser environment
    if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      try {
        const res = await fetch('./data/sample-deck.json');
        if (res.ok) sampleData = await res.json();
      } catch (e) {}
    }
    // 2. Node.js environment
    if (!sampleData && typeof require !== 'undefined') {
      try {
        const fs = require('fs');
        const path = require('path');
        const candidates = [
          path.resolve(__dirname, '../data/sample-deck.json'),
          path.resolve(__dirname, './data/sample-deck.json'),
          path.resolve(process.cwd(), 'data/sample-deck.json')
        ];
        for (const p of candidates) {
          if (fs.existsSync(p)) {
            sampleData = JSON.parse(fs.readFileSync(p, 'utf8'));
            break;
          }
        }
      } catch (e) {}
    }
    // 3. Fallback embedded questions if network or filesystem is inaccessible
    if (!sampleData) {
      sampleData = {
        quiz_title: "Toán Học & Khoa Học Tự Nhiên",
        questions: [
          {
            question: "Đạo hàm của hàm số $f(x) = x^2$ là gì?",
            options: [{ id: "a", text: "$2x$" }, { id: "b", text: "$x^2$" }, { id: "c", text: "$2$" }, { id: "d", text: "$x$" }],
            correct_option_id: "a",
            explanation: "Áp dụng quy tắc đạo hàm lũy thừa: f'(x) = 2x.",
            topic: "Đạo hàm",
            difficulty: "medium"
          },
          {
            question: "Giá trị của tích phân xác định $\\int_{0}^{1} 2x \\, dx$ bằng bao nhiêu?",
            options: [{ id: "a", text: "$0$" }, { id: "b", text: "$1$" }, { id: "c", text: "$2$" }, { id: "d", text: "$\\frac{1}{2}$" }],
            correct_option_id: "b",
            explanation: "Nguyên hàm của 2x là x^2: [x^2] từ 0 đến 1 bằng 1.",
            topic: "Tích phân",
            difficulty: "medium"
          }
        ]
      };
    }
    return sampleData;
  }

  async _checkAndSeedDefaultData() {
    const decks = await this.getAllDecks();
    if (decks.length === 0) {
      try {
        const sampleData = await this._loadSampleData();
        if (sampleData) {
          await this.importDeckWithCards(sampleData);
        }
      } catch (err) {
        console.warn('Could not load sample deck automatically:', err);
        throw err;
      }
    } else {
      // Ensure data integrity on existing decks (self-healing, version-gated)
      await this.ensureDataIntegrity();
    }
  }

  _isQuotaExceededError(err) {
    if (!err) return false;
    const name = String(err.name || '');
    const msg = String(err.message || '');
    return (
      name === 'QuotaExceededError' ||
      name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 ||
      err.code === 1014 ||
      /quota/i.test(name) ||
      /quota/i.test(msg)
    );
  }

  // --- TRANSACTION HELPERS ---
  _tx(storeNames, mode = 'readonly') {
    return this.db.transaction(storeNames, mode);
  }

  _promisify(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  // --- MIGRATION & BACKUP (SECTION A) ---
  async createPreMigrationBackup() {
    try {
      const decks = await this.getAllDecks();
      const cards = await this.getAllCards();
      const streak = await this.getMeta('streak', null);
      const settings = {
        theme: await this.getMeta('theme', 'dark'),
        soundEnabled: await this.getMeta('soundEnabled', true),
        dailyGoal: await this.getMeta('dailyGoal', 20)
      };

      const backupData = {
        version: '1.0',
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        backupType: 'pre_migration_v2',
        decksCount: decks.length,
        cardsCount: cards.length,
        decks,
        cards,
        streak,
        settings
      };

      await this.setMeta('pre_migration_backup_v2', backupData);
      await this.createSnapshot('Tự động sao lưu trước khi nâng cấp cấu trúc môn học (v2)');

      await this.setMeta('migration_notice', {
        shown: false,
        message: `Đã tự động sao lưu dữ liệu an toàn (${cards.length} câu, ${decks.length} bộ thẻ) và nâng cấp cấu trúc Môn học.`,
        timestamp: Date.now()
      });

      return backupData;
    } catch (e) {
      if (this._isQuotaExceededError(e)) throw e;
      console.error('[DB] Không thể tạo bản sao lưu trước migration:', e);
      return null;
    }
  }

  async _migrateIfNeeded() {
    try {
      const schemaVer = await this.getMeta('schemaVersion', 1);
      if (schemaVer < 2) {
        console.log('[MIGRATION] Bắt đầu migration schema lên v2 (Môn học)...');
        await this.createPreMigrationBackup();

        const defaultSubject = await this.ensureDefaultSubject();
        const decks = await this.getAllDecks();
        const deckSubjectMap = new Map();
        let decksUpdated = 0;

        for (const deck of decks) {
          if (!deck.subjectId) {
            deck.subjectId = defaultSubject.id;
            await this.saveDeck(deck, { skipCardSync: true });
            decksUpdated++;
          }
          deckSubjectMap.set(deck.id, deck.subjectId);
        }

        const allCards = await this.getAllCards();
        let cardsUpdated = 0;
        const cardsToUpdate = [];
        for (const card of allCards) {
          const targetSubj = deckSubjectMap.get(card.deckId) || defaultSubject.id;
          if (card.subjectId !== targetSubj) {
            card.subjectId = targetSubj;
            cardsToUpdate.push(card);
            cardsUpdated++;
          }
        }
        if (cardsToUpdate.length > 0) {
          await this.saveCardsBatch(cardsToUpdate, { forceNew: false });
        }

        await this.setMeta('schemaVersion', 2);
        await this.setMeta('last_migration', {
          fromVersion: schemaVer,
          toVersion: 2,
          timestamp: Date.now(),
          decksUpdated,
          cardsUpdated
        });
        console.log(`[MIGRATION] Hoàn thành migration v2: ${decksUpdated} bộ thẻ, ${cardsUpdated} thẻ.`);
      }
    } catch (err) {
      console.error('[MIGRATION] Lỗi khi thực hiện migration v2:', err);
      throw err;
    }
  }

  // --- SUBJECTS (V2) ---
  async ensureDefaultSubject() {
    const defaultId = 'subj_unassigned';
    let subject = await this.getSubject(defaultId);
    if (!subject) {
      subject = {
        id: defaultId,
        name: 'Chưa phân loại',
        color: '#8b5cf6',
        icon: '📁',
        order: 9999,
        createdAt: Date.now()
      };
      const tx = this._tx('subjects', 'readwrite');
      const store = tx.objectStore('subjects');
      await this._promisify(store.put(subject));
      this.invalidateSubjectCache();
    }
    return subject;
  }

  async getAllSubjects() {
    if (this._memCache && this._memCache.revision === this.revision && this._memCache.subjects) {
      return this._memCache.subjects.slice();
    }
    await this.init();
    if (this._memCache && this._memCache.revision === this.revision && this._memCache.subjects) {
      return this._memCache.subjects.slice();
    }
    const startRev = this.revision;
    const tx = this._tx('subjects', 'readonly');
    const store = tx.objectStore('subjects');
    let subjects = await this._promisify(store.getAll());
    if (!Array.isArray(subjects) || subjects.length === 0) {
      const def = await this.ensureDefaultSubject();
      subjects = [def];
    }
    subjects.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999) || (a.createdAt || 0) - (b.createdAt || 0));
    if (this.revision === startRev) {
      if (!this._memCache) this._memCache = { revision: this.revision };
      if (this._memCache.revision !== startRev) {
        this._memCache = { revision: startRev, cards: null, decks: null, subjects: null };
      }
      this._memCache.subjects = subjects;
    }
    return subjects.slice();
  }

  async getSubject(id) {
    if (!id) return null;
    await this.init();
    const tx = this._tx('subjects', 'readonly');
    const store = tx.objectStore('subjects');
    return this._promisify(store.get(id));
  }

  async findSubjectByName(name) {
    if (!name || typeof name !== 'string') return null;
    const clean = name.trim().toLowerCase();
    const subjects = await this.getAllSubjects();
    return subjects.find(s => s.name && s.name.trim().toLowerCase() === clean) || null;
  }

  async saveSubject(subject) {
    await this.init();
    if (!subject.id) {
      subject.id = 'subj_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
    }
    if (!subject.createdAt) subject.createdAt = Date.now();
    if (subject.order === undefined) subject.order = 100;
    if (!subject.color) subject.color = '#8b5cf6';
    if (!subject.icon) subject.icon = '📚';
    subject.updatedAt = Date.now();

    const tx = this._tx('subjects', 'readwrite');
    const store = tx.objectStore('subjects');
    await this._promisify(store.put(subject));
    this.invalidateSubjectCache();
    return subject;
  }

  async deleteSubject(id, targetSubjectId = null) {
    await this.init();
    if (id === 'subj_unassigned' && !targetSubjectId) {
      throw new Error('Không thể xóa môn mặc định "Chưa phân loại".');
    }

    const decks = await this.getDecksBySubject(id);
    if (decks.length > 0) {
      if (!targetSubjectId || targetSubjectId === id) {
        throw new Error('Môn học này vẫn còn bộ thẻ. Vui lòng chọn một môn học khác để chuyển bộ thẻ sang trước khi xóa.');
      }
      await this.reassignDecksSubject(decks.map(d => d.id), targetSubjectId);
    }

    const tx = this._tx('subjects', 'readwrite');
    const store = tx.objectStore('subjects');
    await this._promisify(store.delete(id));
    this.invalidateSubjectCache();
    return true;
  }

  async mergeSubjects(sourceSubjectId, targetSubjectId) {
    await this.init();
    if (!sourceSubjectId || !targetSubjectId || sourceSubjectId === targetSubjectId) {
      throw new Error('Môn nguồn và môn đích phải khác nhau.');
    }
    const sourceDecks = await this.getDecksBySubject(sourceSubjectId);
    if (sourceDecks.length > 0) {
      await this.reassignDecksSubject(sourceDecks.map(d => d.id), targetSubjectId);
    }
    const tx = this._tx('subjects', 'readwrite');
    const store = tx.objectStore('subjects');
    await this._promisify(store.delete(sourceSubjectId));
    this.invalidateSubjectCache();
    return true;
  }

  async reassignDecksSubject(deckIds, targetSubjectId) {
    await this.init();
    if (!Array.isArray(deckIds) || deckIds.length === 0 || !targetSubjectId) return 0;
    let targetSubject = await this.getSubject(targetSubjectId);
    if (!targetSubject && targetSubjectId === 'subj_unassigned') {
      targetSubject = await this.ensureDefaultSubject();
    }
    if (!targetSubject) throw new Error('Không tìm thấy môn học đích.');

    for (const deckId of deckIds) {
      const deck = await this.getDeck(deckId);
      if (deck) {
        deck.subjectId = targetSubjectId;
        await this.saveDeck(deck, { skipCardSync: true });
      }
      const cards = await this.getCardsByDeck(deckId);
      for (const card of cards) {
        card.subjectId = targetSubjectId;
      }
      if (cards.length > 0) {
        await this.saveCardsBatch(cards, { forceNew: false });
      }
    }
    this.invalidateSubjectCache();
    return deckIds.length;
  }

  async getDecksBySubject(subjectId) {
    await this.init();
    if (subjectId === 'subj_unassigned') {
      const all = await this.getAllDecks();
      return all.filter(d => d && (d.subjectId == null || d.subjectId === '' || d.subjectId === 'subj_unassigned'));
    }
    const tx = this._tx('decks', 'readonly');
    const store = tx.objectStore('decks');
    if (store.indexNames && typeof store.indexNames.contains === 'function' && store.indexNames.contains('subjectId')) {
      const index = store.index('subjectId');
      return this._promisify(index.getAll(subjectId));
    }
    const all = await this.getAllDecks();
    return all.filter(d => (d.subjectId || 'subj_unassigned') === subjectId);
  }

  async getCardsBySubject(subjectId) {
    await this.init();
    const allCards = await this.getAllCards();
    if (!subjectId || subjectId === 'all') {
      return allCards;
    }
    const allDecks = await this.getAllDecks();
    const subjectDeckIds = new Set(
      allDecks
        .filter(d => (d.subjectId || 'subj_unassigned') === subjectId)
        .map(d => d.id)
    );
    return allCards.filter(c => {
      const cardSubj = c.subjectId || 'subj_unassigned';
      return cardSubj === subjectId || subjectDeckIds.has(c.deckId);
    });
  }

  invalidateSubjectCache() {
    this._subjectCache = null;
    this.revision = (this.revision || 1) + 1;
    this._memCache = {
      revision: this.revision,
      cards: null,
      decks: null,
      subjects: null
    };
  }

  invalidateAllCaches() {
    this.invalidateSubjectCache();
  }

  async updateCardSRS(card) {
    return this.saveCard(card);
  }

  async logStudySession(sessionData) {
    return this.logReview(sessionData);
  }

  _cloneSubjectSummaries(list) {
    if (!Array.isArray(list)) return [];
    return list.map(s => ({
      ...s,
      decks: Array.isArray(s.decks) ? s.decks.slice() : []
    }));
  }

  async getSubjectSummaries() {
    await this.init();
    if (this._subjectCache && this._subjectCache.revision === this.revision && (Date.now() - this._subjectCache.timestamp < 10000)) {
      return this._cloneSubjectSummaries(this._subjectCache.data);
    }

    const startRev = this.revision;
    const [subjects, decks, cards] = await Promise.all([
      this.getAllSubjects(),
      this.getAllDecks(),
      this.getAllCards()
    ]);
    const now = Date.now();

    // Map decks by deckId in O(N)
    const deckStatsMap = new Map();
    for (let i = 0; i < decks.length; i++) {
      const d = decks[i];
      deckStatsMap.set(d.id, {
        deck: d,
        subjectId: d.subjectId || 'subj_unassigned',
        count: 0,
        due: 0
      });
    }

    // Single pass over cards in O(N)
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const isDue = !c.srs?.dueDate || c.srs.dueDate <= now;
      const dStat = deckStatsMap.get(c.deckId);
      if (dStat) {
        dStat.count++;
        if (isDue) dStat.due++;
      }
    }

    // Group decks by subjectId
    const subjectDecksMap = new Map();
    deckStatsMap.forEach((dStat) => {
      let arr = subjectDecksMap.get(dStat.subjectId);
      if (!arr) {
        arr = [];
        subjectDecksMap.set(dStat.subjectId, arr);
      }
      arr.push(dStat);
    });

    const summaries = [];
    for (let i = 0; i < subjects.length; i++) {
      const s = subjects[i];
      const sDecks = subjectDecksMap.get(s.id) || [];
      let totalCards = 0;
      let dueCards = 0;
      for (let j = 0; j < sDecks.length; j++) {
        totalCards += sDecks[j].count;
        dueCards += sDecks[j].due;
      }
      summaries.push({
        id: s.id,
        name: s.name,
        icon: s.icon || '📚',
        color: s.color || '#8b5cf6',
        order: s.order ?? 9999,
        decksCount: sDecks.length,
        totalCards: totalCards,
        dueCards: dueCards,
        decks: sDecks
      });
    }

    if (this.revision === startRev) {
      this._subjectCache = {
        timestamp: Date.now(),
        revision: startRev,
        data: summaries
      };
    }
    return this._cloneSubjectSummaries(summaries);
  }

  // --- DECKS ---
  async getAllDecks() {
    if (this._memCache && this._memCache.revision === this.revision && this._memCache.decks) {
      return this._memCache.decks.slice();
    }
    await this.init();
    if (this._memCache && this._memCache.revision === this.revision && this._memCache.decks) {
      return this._memCache.decks.slice();
    }
    const startRev = this.revision;
    const tx = this._tx('decks', 'readonly');
    const store = tx.objectStore('decks');
    const decks = await this._promisify(store.getAll());
    if (this.revision === startRev) {
      if (!this._memCache || this._memCache.revision !== startRev) {
        this._memCache = { revision: startRev, cards: null, decks: null, subjects: null };
      }
      this._memCache.decks = decks;
    }
    return decks.slice();
  }

  async getDeck(id) {
    await this.init();
    const tx = this._tx('decks', 'readonly');
    const store = tx.objectStore('decks');
    return this._promisify(store.get(id));
  }

  async saveDeck(deck, options = {}) {
    await this.init();
    if (!deck.id) {
      deck.id = 'deck_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
    }
    if (!deck.subjectId) {
      deck.subjectId = 'subj_unassigned';
    }
    deck.updatedAt = Date.now();
    if (!deck.createdAt) deck.createdAt = Date.now();

    const tx = this._tx('decks', 'readwrite');
    const store = tx.objectStore('decks');
    await this._promisify(store.put(deck));

    // Keep cards in sync unless told to skip
    if (!options.skipCardSync) {
      const cards = await this.getCardsByDeck(deck.id);
      let changed = false;
      for (const c of cards) {
        if (c.subjectId !== deck.subjectId) {
          c.subjectId = deck.subjectId;
          changed = true;
        }
      }
      if (changed) {
        await this.saveCardsBatch(cards, { forceNew: false });
      }
    }

    this.invalidateSubjectCache();
    return deck;
  }

  async deleteDeck(id) {
    await this.init();
    const tx = this._tx(['decks', 'cards'], 'readwrite');

    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err || tx.error || new Error('Failed to delete deck'));
      };

      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        this.invalidateSubjectCache();
        if (this._hasMediaStore()) {
          this.gcOrphanedMedia().then(
            () => resolve(true),
            (err) => {
              console.warn('[DB] Media GC after deleteDeck failed:', err);
              resolve(true);
            }
          );
        } else {
          resolve(true);
        }
      };
      tx.onerror = (e) => fail(tx.error || e?.target?.error);
      tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('Delete deck transaction aborted'));

      try {
        const deckStore = tx.objectStore('decks');
        const cardStore = tx.objectStore('cards');
        deckStore.delete(id);

        if (cardStore.indexNames && typeof cardStore.indexNames.contains === 'function' && !cardStore.indexNames.contains('deckId')) {
          const allReq = cardStore.getAll();
          if (allReq && typeof allReq === 'object' && 'onsuccess' in allReq) {
            allReq.onsuccess = () => {
              const list = Array.isArray(allReq.result) ? allReq.result : [];
              for (let i = 0; i < list.length; i++) {
                if (list[i] && list[i].deckId === id) cardStore.delete(list[i].id);
              }
            };
          } else if (Array.isArray(allReq)) {
            for (let i = 0; i < allReq.length; i++) {
              if (allReq[i] && allReq[i].deckId === id) cardStore.delete(allReq[i].id);
            }
          }
        } else {
          const cardIndex = cardStore.index('deckId');
          if (typeof cardIndex.getAllKeys === 'function') {
            const keysReq = cardIndex.getAllKeys(id);
            if (keysReq && typeof keysReq === 'object' && 'onsuccess' in keysReq) {
              keysReq.onsuccess = () => {
                const keys = Array.isArray(keysReq.result) ? keysReq.result : [];
                for (let i = 0; i < keys.length; i++) {
                  cardStore.delete(keys[i]);
                }
              };
            } else if (Array.isArray(keysReq)) {
              for (let i = 0; i < keysReq.length; i++) {
                cardStore.delete(keysReq[i]);
              }
            }
          } else {
            const cardsReq = cardIndex.getAll(id);
            if (cardsReq && typeof cardsReq === 'object' && 'onsuccess' in cardsReq) {
              cardsReq.onsuccess = () => {
                const cards = Array.isArray(cardsReq.result) ? cardsReq.result : [];
                for (let i = 0; i < cards.length; i++) {
                  if (cards[i]) cardStore.delete(cards[i].id);
                }
              };
            } else if (Array.isArray(cardsReq)) {
              for (let i = 0; i < cardsReq.length; i++) {
                if (cardsReq[i]) cardStore.delete(cardsReq[i].id);
              }
            }
          }
        }
      } catch (err) {
        try { if (typeof tx.abort === 'function') tx.abort(); } catch (_) {}
        fail(err);
      }
    });
  }

  // --- CARDS ---
  async getAllCards() {
    if (this._memCache && this._memCache.revision === this.revision && this._memCache.cards) {
      return this._memCache.cards.slice();
    }
    await this.init();
    if (this._memCache && this._memCache.revision === this.revision && this._memCache.cards) {
      return this._memCache.cards.slice();
    }
    const startRev = this.revision;
    const tx = this._tx('cards', 'readonly');
    const store = tx.objectStore('cards');
    const cards = await this._promisify(store.getAll());
    if (Array.isArray(cards)) {
      for (let i = 0; i < cards.length; i++) {
        this._attachCardImageGetter(cards[i]);
      }
    }
    if (this.revision === startRev) {
      if (!this._memCache || this._memCache.revision !== startRev) {
        this._memCache = { revision: startRev, cards: null, decks: null, subjects: null };
      }
      this._memCache.cards = cards;
    }
    return cards.slice();
  }

  async getCard(id) {
    await this.init();
    const tx = this._tx('cards', 'readonly');
    const store = tx.objectStore('cards');
    const card = await this._promisify(store.get(id));
    return card ? this._attachCardImageGetter(card) : card;
  }

  async getCardsByDeck(deckId) {
    await this.init();
    const tx = this._tx('cards', 'readonly');
    const store = tx.objectStore('cards');
    const index = store.index('deckId');
    const cards = await this._promisify(index.getAll(deckId));
    if (Array.isArray(cards)) {
      for (let i = 0; i < cards.length; i++) {
        this._attachCardImageGetter(cards[i]);
      }
    }
    return cards;
  }

  // --- UNIQUE ID GENERATION & SANITIZATION ---
  generateUniqueCardId(prefix = 'card') {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID()}`;
    }
    const t = Date.now().toString(36);
    const r1 = Math.random().toString(36).substring(2, 9);
    const r2 = Math.random().toString(36).substring(2, 7);
    const p = (typeof performance !== 'undefined' ? performance.now() : 0).toString(36).replace('.', '');
    return `${prefix}_${t}_${p}_${r1}_${r2}`;
  }

  _isGenericCardId(id) {
    if (!id) return true;
    const s = String(id).trim();
    // Generic IDs like "q1", "q02", "1", "0", "card_1", "item-1"
    return /^(q\d+|\d+|card_\d+|item[_-]?\d+)$/i.test(s);
  }

  _attachCardImageGetter(card) {
    if (!card || typeof card !== 'object') return card;
    if (!Array.isArray(card.images) && card.image) {
      const single = globalThis.TinhMinhSecurity.sanitizeImageUrl(card.image, { allowBlob: false });
      card.images = single ? [single] : [];
    }
    delete card.image;
    Object.defineProperty(card, 'image', {
      get() {
        return (Array.isArray(this.images) && this.images.length > 0) ? (this.images[0] || '') : '';
      },
      set(val) {
        const single = globalThis.TinhMinhSecurity.sanitizeImageUrl(val, { allowBlob: false });
        if (single) {
          if (Array.isArray(this.images) && this.images.length > 0) {
            this.images[0] = single;
          } else {
            this.images = [single];
          }
        } else if (!Array.isArray(this.images) || this.images.length <= 1) {
          this.images = [];
        }
      },
      enumerable: false,
      configurable: true
    });
    return card;
  }

  _syncCardImages(card) {
    if (!card || typeof card !== 'object') return card;
    const imgs = globalThis.TinhMinhSecurity.getCardImages(card, { allowBlob: false });
    card.images = imgs;
    this._attachCardImageGetter(card);
    if (Array.isArray(card.rawOptions)) {
      card.rawOptions.forEach((opt) => {
        if (opt && typeof opt === 'object' && opt.image !== undefined) {
          const safeOptImg = globalThis.TinhMinhSecurity.sanitizeImageUrl(opt.image, { allowBlob: false });
          if (safeOptImg) opt.image = safeOptImg;
          else delete opt.image;
        }
      });
    }
    if (Array.isArray(card.options)) {
      card.options.forEach((opt) => {
        if (opt && typeof opt === 'object' && opt.image !== undefined) {
          const safeOptImg = globalThis.TinhMinhSecurity.sanitizeImageUrl(opt.image, { allowBlob: false });
          if (safeOptImg) opt.image = safeOptImg;
          else delete opt.image;
        }
      });
    }
    if (Array.isArray(card.explanationImages)) {
      card.explanationImages = card.explanationImages
        .map((src) => globalThis.TinhMinhSecurity.sanitizeImageUrl(src, { allowBlob: false }))
        .filter(Boolean);
    }
    if (typeof card.explanationImage === 'string') {
      const safeExpImg = globalThis.TinhMinhSecurity.sanitizeImageUrl(card.explanationImage, { allowBlob: false });
      if (safeExpImg) card.explanationImage = safeExpImg;
      else delete card.explanationImage;
    }
    return card;
  }

  // --- MEDIA BLOB STORE (V3) ---
  _hasMediaStore() {
    return Boolean(
      this.db &&
      this.db.objectStoreNames &&
      typeof this.db.objectStoreNames.contains === 'function' &&
      this.db.objectStoreNames.contains('media')
    );
  }

  generateMediaId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `med_${crypto.randomUUID().replace(/-/g, '')}`;
    }
    const t = Date.now().toString(36);
    const r = Math.random().toString(36).slice(2, 10);
    return `med_${t}_${r}`;
  }

  _normalizeMediaId(idOrRef) {
    if (typeof idOrRef !== 'string') return '';
    const trimmed = idOrRef.trim();
    if (!trimmed) return '';
    const rawId = trimmed.startsWith('media:') ? trimmed.slice(6) : trimmed;
    return globalThis.TinhMinhSecurity.isValidEntityId(rawId) ? rawId : '';
  }

  _notifyMediaRevoke(payload) {
    if (typeof this.onMediaRevoke === 'function') {
      try {
        this.onMediaRevoke(payload);
      } catch (_) {}
    }
  }

  _dataUrlToBlob(dataUrl) {
    if (typeof dataUrl !== 'string') return null;
    const trimmed = dataUrl.trim();
    const match = trimmed.match(/^data:(image\/(?:webp|png|jpeg|jpg|gif));base64,([A-Za-z0-9+/=_-]+)$/i);
    if (!match) return null;
    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    let b64 = match[2].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4 !== 0) b64 += '=';
    try {
      let bytes;
      if (typeof atob === 'function') {
        const binary = atob(b64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
      } else if (typeof Buffer !== 'undefined') {
        bytes = new Uint8Array(Buffer.from(b64, 'base64'));
      } else {
        return null;
      }
      return new Blob([bytes], { type: mimeType });
    } catch (_) {
      return null;
    }
  }

  async _blobToDataUrl(blob, fallbackMime = 'image/webp') {
    if (!blob || typeof blob !== 'object') return '';
    const mime = (typeof blob.type === 'string' && blob.type) ? blob.type : fallbackMime;
    if (typeof FileReader !== 'undefined') {
      try {
        return await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
          reader.readAsDataURL(blob);
        });
      } catch (_) {}
    }
    if (typeof blob.arrayBuffer === 'function') {
      const ab = await blob.arrayBuffer();
      const bytes = new Uint8Array(ab);
      if (typeof Buffer !== 'undefined') {
        return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
      }
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return `data:${mime};base64,${btoa(binary)}`;
    }
    return '';
  }

  _transformCardImageSlots(card, visitor) {
    if (!card || typeof card !== 'object' || typeof visitor !== 'function') return;
    if (Array.isArray(card.images)) {
      for (let i = 0; i < card.images.length; i++) {
        if (typeof card.images[i] === 'string' && card.images[i]) {
          const next = visitor(card.images[i]);
          if (next !== undefined) card.images[i] = next;
        }
      }
    } else if (typeof card.image === 'string' && card.image) {
      const next = visitor(card.image);
      if (next !== undefined) card.images = next ? [next] : [];
    }
    if (Array.isArray(card.explanationImages)) {
      for (let i = 0; i < card.explanationImages.length; i++) {
        if (typeof card.explanationImages[i] === 'string' && card.explanationImages[i]) {
          const next = visitor(card.explanationImages[i]);
          if (next !== undefined) card.explanationImages[i] = next;
        }
      }
    }
    if (typeof card.explanationImage === 'string' && card.explanationImage) {
      const next = visitor(card.explanationImage);
      if (next !== undefined) card.explanationImage = next;
    }
    const visitOptions = (opts) => {
      if (!Array.isArray(opts)) return;
      for (let i = 0; i < opts.length; i++) {
        const opt = opts[i];
        if (opt && typeof opt === 'object' && typeof opt.image === 'string' && opt.image) {
          const next = visitor(opt.image);
          if (next !== undefined) opt.image = next;
        }
      }
    };
    visitOptions(card.rawOptions);
    visitOptions(card.options);
  }

  _collectCardMediaIds(card, outSet = new Set()) {
    this._transformCardImageSlots(card, (val) => {
      const mediaId = globalThis.TinhMinhSecurity.extractMediaId(val);
      if (mediaId) outSet.add(mediaId);
    });
    return outSet;
  }

  _cardHasInlineDataImage(card) {
    let found = false;
    this._transformCardImageSlots(card, (val) => {
      if (!found && typeof val === 'string' && /^data:image\//i.test(val.trim())) {
        found = true;
      }
    });
    return found;
  }

  _cloneCardForMutation(card) {
    const clone = { ...card };
    if (Array.isArray(card.images)) clone.images = card.images.slice();
    if (Array.isArray(card.explanationImages)) clone.explanationImages = card.explanationImages.slice();
    if (Array.isArray(card.rawOptions)) {
      clone.rawOptions = card.rawOptions.map(o => (o && typeof o === 'object' ? { ...o } : o));
    }
    if (Array.isArray(card.options)) {
      clone.options = card.options.map(o => (o && typeof o === 'object' ? { ...o } : o));
    }
    return clone;
  }

  _extractInlineMediaFromCards(cards, mediaMap = new Map(), dedupDataUrlToId = new Map()) {
    const mutatedCards = [];
    let migratedCardsCount = 0;
    let migratedImagesCount = 0;

    for (let i = 0; i < cards.length; i++) {
      const srcCard = cards[i];
      if (!srcCard || typeof srcCard !== 'object') continue;
      const cloned = this._cloneCardForMutation(srcCard);
      let cardChanged = false;

      this._transformCardImageSlots(cloned, (val) => {
        if (typeof val !== 'string') return undefined;
        const trimmed = val.trim();
        if (!/^data:image\//i.test(trimmed)) return undefined;
        let mediaId = dedupDataUrlToId.get(trimmed);
        if (!mediaId) {
          const blob = this._dataUrlToBlob(trimmed);
          if (!blob) return undefined;
          mediaId = this.generateMediaId();
          dedupDataUrlToId.set(trimmed, mediaId);
          mediaMap.set(mediaId, {
            id: mediaId,
            blob,
            mimeType: blob.type || 'image/webp',
            size: blob.size || 0,
            createdAt: Date.now()
          });
        }
        cardChanged = true;
        migratedImagesCount++;
        return `media:${mediaId}`;
      });

      if (cardChanged) {
        this._attachCardImageGetter(cloned);
        mutatedCards.push(cloned);
        migratedCardsCount++;
      }
    }

    return { mutatedCards, mediaMap, migratedCardsCount, migratedImagesCount };
  }

  async _commitMediaAndCardsTx(mediaRecords, cardsToPut) {
    const tx = this._tx(['media', 'cards'], 'readwrite');
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err || tx.error || new Error('Media+cards transaction failed'));
      };
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(true);
      };
      tx.onerror = (e) => fail(tx.error || e?.target?.error);
      tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('Media+cards transaction aborted'));

      try {
        const mediaStore = tx.objectStore('media');
        const cardStore = tx.objectStore('cards');
        for (const rec of mediaRecords) {
          const req = mediaStore.put(rec);
          if (req && typeof req === 'object') req.onerror = (ev) => fail(req.error || ev?.target?.error);
        }
        for (const card of cardsToPut) {
          const req = cardStore.put(card);
          if (req && typeof req === 'object') req.onerror = (ev) => fail(req.error || ev?.target?.error);
        }
      } catch (err) {
        try { if (typeof tx.abort === 'function') tx.abort(); } catch (_) {}
        fail(err);
      }
    });
  }

  async putMediaBlob(blobOrDataUrl, id = null) {
    await this.init();
    if (!this._hasMediaStore()) {
      throw new Error('IndexedDB media object store is not available.');
    }
    let blob = blobOrDataUrl;
    if (typeof blobOrDataUrl === 'string') {
      blob = this._dataUrlToBlob(blobOrDataUrl);
    }
    if (!blob || typeof blob !== 'object' || typeof blob.size !== 'number') {
      throw new TypeError('putMediaBlob requires a valid Blob or data:image URL.');
    }
    let mediaId = '';
    if (id !== null && id !== undefined) {
      mediaId = this._normalizeMediaId(id);
      if (!mediaId) {
        throw new TypeError('Invalid media ID.');
      }
    } else {
      mediaId = this.generateMediaId();
    }
    const record = {
      id: mediaId,
      blob,
      mimeType: (typeof blob.type === 'string' && blob.type) ? blob.type : 'image/webp',
      size: blob.size || 0,
      createdAt: Date.now()
    };
    const tx = this._tx('media', 'readwrite');
    const store = tx.objectStore('media');
    await this._promisify(store.put(record));
    return mediaId;
  }

  async getMediaRecord(idOrRef) {
    const mediaId = this._normalizeMediaId(idOrRef);
    if (!mediaId) return null;
    await this.init();
    if (!this._hasMediaStore()) return null;
    const tx = this._tx('media', 'readonly');
    const store = tx.objectStore('media');
    return (await this._promisify(store.get(mediaId))) || null;
  }

  async getMediaBlob(idOrRef) {
    const record = await this.getMediaRecord(idOrRef);
    return (record && record.blob) ? record.blob : null;
  }

  async getAllMediaKeys() {
    await this.init();
    if (!this._hasMediaStore()) return [];
    const tx = this._tx('media', 'readonly');
    const store = tx.objectStore('media');
    if (typeof store.getAllKeys === 'function') {
      const keys = await this._promisify(store.getAllKeys());
      return Array.isArray(keys) ? keys : [];
    }
    const records = await this._promisify(store.getAll());
    return Array.isArray(records) ? records.map(r => r && r.id).filter(Boolean) : [];
  }

  async deleteMediaBlobs(ids) {
    if (!ids) return 0;
    const arr = Array.isArray(ids) || ids instanceof Set ? Array.from(ids) : [ids];
    const uniqueIds = Array.from(new Set(arr.map(x => this._normalizeMediaId(x)).filter(Boolean)));
    if (uniqueIds.length === 0) return 0;

    await this.init();
    if (!this._hasMediaStore()) return 0;

    const tx = this._tx('media', 'readwrite');
    await new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err || tx.error || new Error('deleteMediaBlobs transaction failed'));
      };
      if ('oncomplete' in tx) {
        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        tx.onerror = (e) => fail(tx.error || e?.target?.error);
        tx.onabort = (e) => fail(tx.error || e?.target?.error);
      }
      try {
        const store = tx.objectStore('media');
        for (const mediaId of uniqueIds) {
          store.delete(mediaId);
        }
        if (!('oncomplete' in tx)) resolve();
      } catch (err) {
        try { if (typeof tx.abort === 'function') tx.abort(); } catch (_) {}
        fail(err);
      }
    });

    this._notifyMediaRevoke({ ids: uniqueIds });
    return uniqueIds.length;
  }

  _collectSnapshotMediaIds(snap, targetSet = new Set()) {
    if (!snap || typeof snap !== 'object') return targetSet;
    if (Array.isArray(snap.mediaIds)) {
      for (let i = 0; i < snap.mediaIds.length; i++) {
        const mid = this._normalizeMediaId(snap.mediaIds[i]);
        if (mid) targetSet.add(mid);
      }
    } else if (Array.isArray(snap.cards)) {
      for (let i = 0; i < snap.cards.length; i++) {
        this._collectCardMediaIds(snap.cards[i], targetSet);
      }
    }
    return targetSet;
  }

  async _collectRetainedMediaIds(liveCards = null) {
    const retainedIds = new Set();
    const cards = Array.isArray(liveCards) ? liveCards : await this.getAllCards();
    for (let i = 0; i < cards.length; i++) {
      this._collectCardMediaIds(cards[i], retainedIds);
    }
    try {
      const snapshots = await this.getMeta('db_snapshots', []);
      if (Array.isArray(snapshots)) {
        for (let i = 0; i < snapshots.length; i++) {
          this._collectSnapshotMediaIds(snapshots[i], retainedIds);
        }
      }
    } catch (_) {}
    return retainedIds;
  }

  async gcOrphanedMedia() {
    await this.init();
    if (!this._hasMediaStore()) return { deletedCount: 0, deletedIds: [] };
    const allKeys = await this.getAllMediaKeys();
    if (allKeys.length === 0) return { deletedCount: 0, deletedIds: [] };

    const liveIds = await this._collectRetainedMediaIds();

    const orphaned = allKeys.filter(k => !liveIds.has(k));
    if (orphaned.length === 0) return { deletedCount: 0, deletedIds: [] };

    await this.deleteMediaBlobs(orphaned);
    return { deletedCount: orphaned.length, deletedIds: orphaned };
  }

  async migrateInlineCardImagesToMedia() {
    if (this._mediaMigrationPromise) {
      return this._mediaMigrationPromise;
    }
    this._mediaMigrationPromise = (async () => {
      await this.init();
      if (!this._hasMediaStore()) {
        return { migratedCards: 0, migratedImages: 0, skipped: true };
      }

      const allCards = await this.getAllCards();
      const targetCards = allCards.filter(c => this._cardHasInlineDataImage(c));
      if (targetCards.length === 0) {
        return { migratedCards: 0, migratedImages: 0, skipped: false };
      }

      const dedupMap = new Map();
      const CHUNK_SIZE = 20;
      let totalMigratedCards = 0;
      let totalMigratedImages = 0;

      for (let offset = 0; offset < targetCards.length; offset += CHUNK_SIZE) {
        const chunk = targetCards.slice(offset, offset + CHUNK_SIZE);
        const mediaMap = new Map();
        const { mutatedCards, migratedCardsCount, migratedImagesCount } =
          this._extractInlineMediaFromCards(chunk, mediaMap, dedupMap);

        if (mutatedCards.length === 0) continue;
        await this._commitMediaAndCardsTx(Array.from(mediaMap.values()), mutatedCards);
        totalMigratedCards += migratedCardsCount;
        totalMigratedImages += migratedImagesCount;
      }

      if (totalMigratedCards > 0) {
        this.invalidateSubjectCache();
        try {
          await this.setMeta('mediaMigrationStats', {
            migratedCards: totalMigratedCards,
            migratedImages: totalMigratedImages,
            completedAt: Date.now()
          });
        } catch (_) {}
      }

      return {
        migratedCards: totalMigratedCards,
        migratedImages: totalMigratedImages,
        skipped: false
      };
    })();

    try {
      return await this._mediaMigrationPromise;
    } finally {
      this._mediaMigrationPromise = null;
    }
  }

  async addCard(card, options = {}) {
    return this.saveCard(card, { forceNew: true, ...options });
  }

  async saveCard(card, options = {}) {
    await this.init();
    
    // Check if ID needs unique reassignment (forceNew, missing, or generic ID like q1, q2...)
    const needsNewId = options.forceNew || !card.id || this._isGenericCardId(card.id);

    if (needsNewId) {
      card.id = this.generateUniqueCardId();
    } else {
      // Check for cross-deck collision in RAM cache first to avoid unnecessary IndexedDB read
      let existing = null;
      if (this._memCache && this._memCache.revision === this.revision && Array.isArray(this._memCache.cards)) {
        existing = this._memCache.cards.find(c => c.id === card.id) || null;
      } else {
        existing = await this.getCard(card.id);
      }
      if (existing && existing.deckId && card.deckId && existing.deckId !== card.deckId) {
        card.id = this.generateUniqueCardId();
      }
    }

    // Ensure subjectId is attached for fast index query
    if (!card.subjectId && card.deckId) {
      const d = await this.getDeck(card.deckId);
      card.subjectId = d?.subjectId || 'subj_unassigned';
    }

    if (!card.createdAt) card.createdAt = Date.now();
    card.updatedAt = Date.now();

    // Default SRS values
    if (!card.srs) {
      card.srs = {
        repetition: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: Date.now(), // Due immediately for new cards
        state: 'new' // 'new', 'learning', 'review', 'mastered'
      };
    }

    // Default stats
    if (!card.stats) {
      card.stats = {
        reviewsCount: 0,
        correctCount: 0,
        incorrectCount: 0,
        lastReviewed: null
      };
    }

    this._syncCardImages(card);

    if (this._hasMediaStore() && !options.keepInlineDataUrl && this._cardHasInlineDataImage(card)) {
      const { mutatedCards, mediaMap } = this._extractInlineMediaFromCards([card]);
      if (mutatedCards.length > 0) {
        const prepared = mutatedCards[0];
        if (mediaMap.size > 0) {
          await this._commitMediaAndCardsTx(Array.from(mediaMap.values()), [prepared]);
        } else {
          const tx = this._tx('cards', 'readwrite');
          await this._promisify(tx.objectStore('cards').put(prepared));
        }
        Object.assign(card, prepared);
        this._attachCardImageGetter(card);
      } else {
        const tx = this._tx('cards', 'readwrite');
        await this._promisify(tx.objectStore('cards').put(card));
      }
    } else {
      const tx = this._tx('cards', 'readwrite');
      const store = tx.objectStore('cards');
      await this._promisify(store.put(card));
    }

    const prevRev = this.revision || 1;
    this.revision = prevRev + 1;
    this._subjectCache = null;

    if (this._memCache && this._memCache.revision === prevRev) {
      if (Array.isArray(this._memCache.cards)) {
        const idx = this._memCache.cards.findIndex(c => c.id === card.id);
        const snapshot = { ...card };
        this._attachCardImageGetter(snapshot);
        if (idx !== -1) {
          this._memCache.cards[idx] = snapshot;
        } else {
          this._memCache.cards.push(snapshot);
        }
      }
      this._memCache.revision = this.revision;
    } else {
      this._memCache = {
        revision: this.revision,
        cards: null,
        decks: null,
        subjects: null
      };
    }
    return card;
  }

  async saveCardsBatch(cards, options = {}) {
    await this.init();
    if (!Array.isArray(cards) || cards.length === 0) return [];

    // Pre-fetch all existing card IDs and their deckIds to prevent cross-deck ID collision
    const existingCards = await this.getAllCards();
    const existingMap = new Map();
    existingCards.forEach(c => existingMap.set(c.id, c.deckId));

    // Pre-fetch decks for fast subjectId lookup
    const allDecks = await this.getAllDecks();
    const deckSubjMap = new Map();
    allDecks.forEach(d => deckSubjMap.set(d.id, d.subjectId || 'subj_unassigned'));

    const usedBatchIds = new Set();

    for (const card of cards) {
      const isGeneric = this._isGenericCardId(card.id);
      const isCrossDeckCollision = card.id && existingMap.has(card.id) && card.deckId && existingMap.get(card.id) !== card.deckId;
      const isDuplicateInBatch = card.id && usedBatchIds.has(card.id);

      if (options.forceNew || !card.id || isGeneric || isCrossDeckCollision || isDuplicateInBatch) {
        card.id = this.generateUniqueCardId();
      }
      usedBatchIds.add(card.id);

      // Attach subjectId if missing
      if (!card.subjectId && card.deckId) {
        card.subjectId = deckSubjMap.get(card.deckId) || 'subj_unassigned';
      }

      if (!card.createdAt) card.createdAt = Date.now();
      card.updatedAt = Date.now();

      if (!card.srs) {
        card.srs = {
          repetition: 0,
          interval: 0,
          easeFactor: 2.5,
          dueDate: Date.now(),
          state: 'new'
        };
      }
      if (!card.stats) {
        card.stats = {
          reviewsCount: 0,
          correctCount: 0,
          incorrectCount: 0,
          lastReviewed: null
        };
      }
      this._syncCardImages(card);
    }

    let batchMediaRecords = [];
    let cardsToWrite = cards;
    let mutatedById = null;
    if (this._hasMediaStore() && !options.keepInlineDataUrl) {
      const mediaMap = new Map();
      const dedupMap = new Map();
      const { mutatedCards } = this._extractInlineMediaFromCards(cards, mediaMap, dedupMap);
      if (mutatedCards.length > 0) {
        mutatedById = new Map(mutatedCards.map(c => [c.id, c]));
        cardsToWrite = cards.map(c => mutatedById.get(c.id) || c);
      }
      batchMediaRecords = Array.from(mediaMap.values());
    }

    const txStores = batchMediaRecords.length > 0 ? ['media', 'cards'] : 'cards';
    const tx = this._tx(txStores, 'readwrite');
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err || tx.error || new Error('saveCardsBatch transaction failed'));
      };

      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        if (mutatedById) {
          for (let i = 0; i < cards.length; i++) {
            const updated = mutatedById.get(cards[i].id);
            if (updated) {
              Object.assign(cards[i], updated);
              this._attachCardImageGetter(cards[i]);
            }
          }
        }
        const prevRev = this.revision || 1;
        const nextRev = prevRev + 1;
        this.revision = nextRev;
        this._subjectCache = null;

        if (this._memCache && this._memCache.revision === prevRev && Array.isArray(this._memCache.cards)) {
          const idxMap = new Map();
          for (let i = 0; i < this._memCache.cards.length; i++) {
            idxMap.set(this._memCache.cards[i].id, i);
          }
          for (let i = 0; i < cards.length; i++) {
            const c = cards[i];
            const snapshot = this._attachCardImageGetter({ ...c });
            const existingIdx = idxMap.get(c.id);
            if (existingIdx !== undefined) {
              this._memCache.cards[existingIdx] = snapshot;
            } else {
              idxMap.set(c.id, this._memCache.cards.length);
              this._memCache.cards.push(snapshot);
            }
          }
          this._memCache.revision = nextRev;
        } else {
          this._memCache = {
            revision: nextRev,
            cards: null,
            decks: null,
            subjects: null
          };
        }
        resolve(cards);
      };
      tx.onerror = (e) => fail(tx.error || e?.target?.error);
      tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('saveCardsBatch transaction aborted'));

      try {
        if (batchMediaRecords.length > 0) {
          const mediaStore = tx.objectStore('media');
          for (const rec of batchMediaRecords) {
            mediaStore.put(rec);
          }
        }
        const store = tx.objectStore('cards');
        for (const card of cardsToWrite) {
          store.put(card);
        }
      } catch (err) {
        try { if (typeof tx.abort === 'function') tx.abort(); } catch (_) {}
        fail(err);
      }
    });
  }

  async deleteCard(id) {
    await this.init();
    const targetCard = await this.getCard(id);
    const candidateMediaIds = targetCard ? this._collectCardMediaIds(targetCard) : new Set();

    const tx = this._tx('cards', 'readwrite');
    const store = tx.objectStore('cards');
    const delPromise = this._promisify(store.delete(id));
    if ('oncomplete' in tx) {
      await new Promise((resolve, reject) => {
        let settled = false;
        const fail = (err) => {
          if (settled) return;
          settled = true;
          reject(err || tx.error || new Error('deleteCard transaction failed'));
        };
        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        tx.onerror = (e) => fail(tx.error || e?.target?.error);
        tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('deleteCard transaction aborted'));
      });
    } else {
      await delPromise;
    }

    const prevRev = this.revision || 1;
    const nextRev = prevRev + 1;
    this.revision = nextRev;
    this._subjectCache = null;

    if (this._memCache && this._memCache.revision === prevRev && Array.isArray(this._memCache.cards)) {
      this._memCache.cards = this._memCache.cards.filter(c => c.id !== id);
      this._memCache.revision = nextRev;
    } else {
      this._memCache = {
        revision: nextRev,
        cards: null,
        decks: null,
        subjects: null
      };
    }

    let deletedMediaIds = [];
    if (this._hasMediaStore() && candidateMediaIds.size > 0) {
      const remainingCards = await this.getAllCards();
      const liveIds = await this._collectRetainedMediaIds(remainingCards);
      deletedMediaIds = Array.from(candidateMediaIds).filter((mid) => !liveIds.has(mid));
      if (deletedMediaIds.length > 0) {
        await this.deleteMediaBlobs(deletedMediaIds);
      }
    }
    return { deleted: Boolean(targetCard), id, deletedMediaIds };
  }

  // --- DUE & WEAK QUERIES (7 STUDY MODES) ---
  async getDueCards(deckId = null, subjectId = null, learnAheadMs = 15 * 60 * 1000, options = {}) {
    let all;
    if (deckId) {
      all = await this.getCardsByDeck(deckId);
    } else if (subjectId) {
      all = await this.getCardsBySubject(subjectId);
    } else {
      all = await this.getAllCards();
    }
    const now = Date.now();
    const aheadMs = Number.isFinite(learnAheadMs) && learnAheadMs >= 0 ? learnAheadMs : 15 * 60 * 1000;
    const learningDue = [];
    const reviewDue = [];
    const newCards = [];

    for (let i = 0; i < all.length; i++) {
      const c = all[i];
      if (!c.srs?.dueDate || c.srs.state === 'new') {
        newCards.push(c);
      } else if (c.srs.state === 'learning') {
        if (c.srs.dueDate <= now + aheadMs) learningDue.push(c);
      } else if (c.srs.dueDate <= now) {
        reviewDue.push(c);
      }
    }

    learningDue.sort((a, b) => (a.srs?.dueDate || 0) - (b.srs?.dueDate || 0));
    reviewDue.sort((a, b) => (a.srs?.dueDate || 0) - (b.srs?.dueDate || 0));

    const rawLimit = options && typeof options === 'object' ? options.newCardLimit : undefined;
    let includedNew = newCards;
    if (Number.isInteger(rawLimit) && rawLimit > 0) {
      const studiedRaw = Number(options.newStudiedToday);
      const studiedToday = Number.isFinite(studiedRaw) && studiedRaw > 0 ? Math.floor(studiedRaw) : 0;
      const remainingNew = Math.max(0, rawLimit - studiedToday);
      includedNew = remainingNew > 0 ? newCards.slice(0, remainingNew) : [];
    }

    return learningDue.concat(reviewDue, includedNew);
  }

  /**
   * Mode 2: Lấy các câu hay sai, ưu tiên sai gần nhất hoặc sai nhiều lần nhất
   */
  async getMistakeCards(deckId = null, limit = 50, subjectId = null) {
    let all;
    if (deckId) {
      all = await this.getCardsByDeck(deckId);
    } else if (subjectId) {
      all = await this.getCardsBySubject(subjectId);
    } else {
      all = await this.getAllCards();
    }

    // Filter cards that have been answered incorrectly at least once
    const mistakes = all.filter(c => c.stats && c.stats.incorrectCount > 0);
    const isGraduated = (c) => {
      const correct = c.stats?.correctCount || 0;
      const incorrect = c.stats?.incorrectCount || 0;
      const rep = c.srs?.repetition || 0;
      const state = c.srs?.state;
      return (correct >= incorrect * 3 && correct >= 3) ||
        (rep >= 3 && (state === 'review' || state === 'mastered'));
    };
    const activeMistakes = mistakes.filter(c => !isGraduated(c));
    const pool = activeMistakes.length > 0 ? activeMistakes : mistakes;

    // Sort by weighted mistake severity:
    // More incorrects + higher error ratio + recency bonus
    pool.sort((a, b) => {
      const aWeight = (a.stats.incorrectCount * 3) - a.stats.correctCount + (a.stats.lastReviewed ? (a.stats.lastReviewed / 1e11) : 0);
      const bWeight = (b.stats.incorrectCount * 3) - b.stats.correctCount + (b.stats.lastReviewed ? (b.stats.lastReviewed / 1e11) : 0);
      return bWeight - aWeight;
    });

    return pool.slice(0, limit);
  }

  /**
   * Mode 5: Lấy danh sách tất cả các topics/tags kèm số lượng câu & tỉ lệ đúng
   */
  async getAllTopics(deckId = null, subjectId = null) {
    let all;
    if (deckId) {
      all = await this.getCardsByDeck(deckId);
    } else if (subjectId) {
      all = await this.getCardsBySubject(subjectId);
    } else {
      all = await this.getAllCards();
    }
    const topicMap = {};

    all.forEach(c => {
      const topic = (c.topic || c.tag || 'Chung').trim();
      if (!topicMap[topic]) {
        topicMap[topic] = {
          topic: topic,
          count: 0,
          totalReviews: 0,
          correctReviews: 0,
          incorrectReviews: 0
        };
      }
      topicMap[topic].count += 1;
      if (c.stats) {
        topicMap[topic].totalReviews += (c.stats.reviewsCount || 0);
        topicMap[topic].correctReviews += (c.stats.correctCount || 0);
        topicMap[topic].incorrectReviews += (c.stats.incorrectCount || 0);
      }
    });

    return Object.values(topicMap).map(t => {
      const acc = t.totalReviews > 0 ? Math.round((t.correctReviews / t.totalReviews) * 100) : null;
      return {
        ...t,
        accuracy: acc
      };
    });
  }

  /**
   * Mode 5: Lọc các câu theo danh sách topic cụ thể
   */
  async getCardsByTopics(topics = [], deckId = null, subjectId = null) {
    let all;
    if (deckId) {
      all = await this.getCardsByDeck(deckId);
    } else if (subjectId) {
      all = await this.getCardsBySubject(subjectId);
    } else {
      all = await this.getAllCards();
    }
    const selectedSet = new Set(topics.map(t => t.trim().toLowerCase()));
    return all.filter(c => {
      const cardTopic = (c.topic || c.tag || 'Chung').trim().toLowerCase();
      return selectedSet.has(cardTopic);
    });
  }

  /**
   * Mode 7: Ôn nước rút - Tự động gom N câu từ các chủ đề yếu nhất
   */
  async getSprintCards(count = 15, deckId = null, subjectId = null) {
    let all;
    if (deckId) {
      all = await this.getCardsByDeck(deckId);
    } else if (subjectId) {
      all = await this.getCardsBySubject(subjectId);
    } else {
      all = await this.getAllCards();
    }
    if (all.length <= count) return all;

    const topics = await this.getAllTopics(deckId, subjectId);

    // Sort topics by weakness:
    // 1. Topics with lowest accuracy (e.g. 20% < 50%)
    // 2. Topics with high incorrect count
    // 3. Topics with unstudied cards
    topics.sort((a, b) => {
      const accA = a.accuracy !== null ? a.accuracy : 50;
      const accB = b.accuracy !== null ? b.accuracy : 50;
      if (accA !== accB) return accA - accB; // lowest first
      return b.incorrectReviews - a.incorrectReviews;
    });

    const sprintCards = [];
    const addedIds = new Set();

    // Group cards by topic once in O(N) pass
    const cardsByTopic = new Map();
    for (let i = 0; i < all.length; i++) {
      const c = all[i];
      const t = (c.topic || c.tag || 'Chung').trim();
      let arr = cardsByTopic.get(t);
      if (!arr) {
        arr = [];
        cardsByTopic.set(t, arr);
      }
      arr.push(c);
    }

    const topicQueues = [];
    for (const top of topics) {
      const topicList = (cardsByTopic.get(top.topic) || []).slice();

      // In each topic, prioritize hard questions or mistaken questions
      topicList.sort((a, b) => {
        const aScore = (a.stats?.incorrectCount || 0) + (a.difficulty === 'hard' ? 2 : a.difficulty === 'medium' ? 1 : 0);
        const bScore = (b.stats?.incorrectCount || 0) + (b.difficulty === 'hard' ? 2 : b.difficulty === 'medium' ? 1 : 0);
        return bScore - aScore;
      });

      if (topicList.length > 0) {
        topicQueues.push({ topic: top, cards: topicList, idx: 0 });
      }
    }

    const takeFromEntry = (entry, limit) => {
      let taken = 0;
      while (taken < limit && entry.idx < entry.cards.length && sprintCards.length < count) {
        const card = entry.cards[entry.idx++];
        if (!addedIds.has(card.id)) {
          sprintCards.push(card);
          addedIds.add(card.id);
          taken++;
        }
      }
    };

    // Pass 0: guarantee breadth across weak topics first
    for (const entry of topicQueues) {
      if (sprintCards.length >= count) break;
      takeFromEntry(entry, 1);
    }

    // Balanced proportional round-robin across weak topics
    let progressed = true;
    while (sprintCards.length < count && progressed) {
      progressed = false;
      for (const entry of topicQueues) {
        if (sprintCards.length >= count) break;
        if (entry.idx >= entry.cards.length) continue;
        const quota = (entry.topic.accuracy !== null && entry.topic.accuracy < 50) ? 2 : 1;
        const before = sprintCards.length;
        takeFromEntry(entry, quota);
        if (sprintCards.length > before) progressed = true;
      }
    }

    // If still need more to reach count, fill from remaining cards
    if (sprintCards.length < count) {
      for (const card of all) {
        if (!addedIds.has(card.id)) {
          sprintCards.push(card);
          addedIds.add(card.id);
          if (sprintCards.length >= count) break;
        }
      }
    }

    return sprintCards;
  }

  async getWeakCards(deckId = null, maxAccuracy = 0.6) {
    return this.getMistakeCards(deckId);
  }

  // --- CARD INTERACTION & EDITING (SECTION 5) ---
  async toggleBookmark(cardId) {
    const card = await this.getCard(cardId);
    if (!card) return null;
    let current = false;
    if (typeof card.bookmarked === 'boolean') current = card.bookmarked;
    else if (typeof card.isBookmarked === 'boolean') current = card.isBookmarked;
    else if (typeof card.bookmarked === 'object' && card.bookmarked !== null) {
      current = Boolean(card.bookmarked.isBookmarked ?? card.bookmarked.bookmarked ?? false);
    } else {
      current = Boolean(card.bookmarked || card.isBookmarked);
    }
    const nextState = !current;
    card.isBookmarked = nextState;
    card.bookmarked = nextState;
    await this.saveCard(card);
    return card;
  }

  async toggleFlag(cardId) {
    const card = await this.getCard(cardId);
    if (!card) return null;
    let current = false;
    if (typeof card.flagged === 'boolean') current = card.flagged;
    else if (typeof card.isFlagged === 'boolean') current = card.isFlagged;
    else if (typeof card.flagged === 'object' && card.flagged !== null) {
      current = Boolean(card.flagged.isFlagged ?? card.flagged.flagged ?? false);
    } else {
      current = Boolean(card.flagged || card.isFlagged);
    }
    const nextState = !current;
    card.isFlagged = nextState;
    card.flagged = nextState;
    await this.saveCard(card);
    return card;
  }

  async updateCardContent(cardId, updated) {
    const card = await this.getCard(cardId);
    if (!card) throw new Error('Không tìm thấy câu hỏi để cập nhật.');
    const prevMediaIds = this._collectCardMediaIds(card);

    if (updated.question !== undefined) card.question = updated.question;
    if (updated.images !== undefined) {
      const imgs = Array.isArray(updated.images)
        ? updated.images.map((s) => globalThis.TinhMinhSecurity.sanitizeImageUrl(s, { allowBlob: false })).filter(Boolean)
        : [];
      card.images = imgs;
      this._attachCardImageGetter(card);
    } else if (updated.image !== undefined) {
      const single = globalThis.TinhMinhSecurity.sanitizeImageUrl(updated.image, { allowBlob: false });
      card.images = single ? [single] : [];
      this._attachCardImageGetter(card);
    } else {
      this._syncCardImages(card);
    }
    if (updated.options !== undefined) card.options = updated.options;
    if (updated.rawOptions !== undefined) card.rawOptions = updated.rawOptions;
    if (updated.answerIndex !== undefined) card.answerIndex = updated.answerIndex;
    if (updated.correctOptionId !== undefined) card.correctOptionId = updated.correctOptionId;
    if (updated.correct_option_id !== undefined) card.correct_option_id = updated.correct_option_id;
    if (updated.explanation !== undefined) card.explanation = updated.explanation;
    if (updated.hasDuplicateOptions !== undefined) card.hasDuplicateOptions = updated.hasDuplicateOptions;
    if (updated.needsReview !== undefined) card.needsReview = updated.needsReview;
    if (updated.needs_review !== undefined) card.needs_review = updated.needs_review;
    if (updated.reviewReason !== undefined) card.reviewReason = updated.reviewReason;
    if (updated.reviewWarning !== undefined) card.reviewWarning = updated.reviewWarning;
    if (updated.needsImage !== undefined) card.needsImage = updated.needsImage;
    if (updated.missingImage !== undefined) card.missingImage = updated.missingImage;
    if (updated.ignoreMissingImage !== undefined) card.ignoreMissingImage = updated.ignoreMissingImage;
    if (updated.topic !== undefined) {
      card.topic = updated.topic;
      card.tag = updated.topic;
    }
    if (updated.difficulty !== undefined) card.difficulty = updated.difficulty;

    await this.saveCard(card);
    if (prevMediaIds.size > 0 && this._hasMediaStore()) {
      const nextMediaIds = this._collectCardMediaIds(card);
      let removedAny = false;
      for (const oldId of prevMediaIds) {
        if (!nextMediaIds.has(oldId)) {
          removedAny = true;
          break;
        }
      }
      if (removedAny) {
        await this.gcOrphanedMedia();
      }
    }
    return card;
  }

  /**
   * Đồng bộ options hiển thị từ rawOptions, bảo toàn card.image và rawOptions[].image
   * @param {Object} card
   * @returns {Object} card
   */
  syncOptionsFromRaw(card) {
    if (!card || !Array.isArray(card.rawOptions) || card.rawOptions.length === 0) {
      return card;
    }
    const defaultLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    card.options = card.rawOptions.map((opt, idx) => {
      const text = typeof opt === 'object' && opt !== null ? (opt.text ?? '') : String(opt ?? '');
      const letter = defaultLetters[idx] || `${idx + 1}`;
      let clean = String(text).trim();
      const prefixMatch = clean.match(/^(?:[A-Da-d])[\.\)\:]\s+(.*)$/s);
      if (prefixMatch && prefixMatch[1].trim().length > 0) {
        clean = prefixMatch[1].trim();
      }
      return clean ? `${letter}. ${clean}` : `${letter}.`;
    });
    return card;
  }

  /**
   * Reset tiến trình ôn tập riêng biệt cho 1 bộ thẻ
   */
  async resetDeckProgress(deckId) {
    const cards = await this.getCardsByDeck(deckId);
    for (const c of cards) {
      c.srs = {
        repetition: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: Date.now(),
        state: 'new'
      };
      c.stats = {
        reviewsCount: 0,
        correctCount: 0,
        incorrectCount: 0,
        lastReviewed: null
      };
    }
    await this.saveCardsBatch(cards);
    this.invalidateSubjectCache();
    this.invalidateAllCaches();
    return cards.length;
  }

  _formatLocalDateKey(input) {
    const d = input instanceof Date ? input : new Date(input);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  /**
   * Lấy dữ liệu Heatmap lịch đóng góp (past N days)
   * Luôn trả về danh sách dạng mảng: Array<{ date: string, count: number, level: number }>
   */
  async getContributionHeatmapData(days = 84) {
    const safeDays = Number.isInteger(days) && days > 0 ? days : 84;
    try {
      await this.init();
      const now = new Date();
      const windowStartTs = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - (safeDays - 1),
        0, 0, 0, 0
      ).getTime();
      const logs = await this.getLogsSince(windowStartTs);
      const reviewsByDate = {};

      // Accumulate logs safely using local date key
      if (Array.isArray(logs)) {
        logs.forEach(l => {
          if (l && l.timestamp) {
            const key = this._formatLocalDateKey(l.timestamp);
            reviewsByDate[key] = (reviewsByDate[key] || 0) + 1;
          }
        });
      }

      const result = [];
      for (let i = safeDays - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const dateStr = this._formatLocalDateKey(d);
        const count = reviewsByDate[dateStr] || 0;
        let level = 0;
        if (count >= 10) level = 4;
        else if (count >= 6) level = 3;
        else if (count >= 3) level = 2;
        else if (count >= 1) level = 1;
        result.push({ date: dateStr, count, level });
      }

      return result;
    } catch (err) {
      console.error('[db.getContributionHeatmapData] Lỗi truy vấn logs, trả về mảng rỗng mặc định:', err);
      const fallback = [];
      const now = new Date();
      for (let i = safeDays - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        fallback.push({ date: this._formatLocalDateKey(d), count: 0, level: 0 });
      }
      return fallback;
    }
  }

  /**
   * Tính toán tỉ lệ % đúng và tiến độ theo từng chủ đề
   */
  async getTopicPerformance() {
    return this.getAllTopics();
  }

  // --- LOGS & STATS ---
  async logReview(logData) {
    await this.init();
    const tx = this._tx('logs', 'readwrite');
    const store = tx.objectStore('logs');
    const entry = {
      ...logData,
      timestamp: Date.now()
    };
    const insertedId = await this._promisify(store.add(entry));
    if (insertedId !== undefined && insertedId !== null) {
      entry.id = insertedId;
    }
    const prevRev = this.revision || 1;
    this.revision = prevRev + 1;
    if (this._memCache && this._memCache.revision === prevRev) {
      this._memCache.revision = this.revision;
    }
    await this.updateStreak();
    return entry;
  }

  async deleteLog(logId) {
    if (logId === undefined || logId === null) return false;
    await this.init();
    const tx = this._tx('logs', 'readwrite');
    const store = tx.objectStore('logs');
    await this._promisify(store.delete(logId));
    const prevRev = this.revision || 1;
    this.revision = prevRev + 1;
    if (this._memCache && this._memCache.revision === prevRev) {
      this._memCache.revision = this.revision;
    }
    return true;
  }

  async getLogsSince(startTimestamp = 0) {
    try {
      await this.init();
      const startTs = Number.isFinite(Number(startTimestamp)) ? Number(startTimestamp) : 0;
      const tx = this._tx('logs', 'readonly');
      const store = tx.objectStore('logs');
      const index = store.index('timestamp');
      const range = (typeof IDBKeyRange !== 'undefined' && typeof IDBKeyRange.lowerBound === 'function')
        ? IDBKeyRange.lowerBound(startTs)
        : null;
      return new Promise((resolve) => {
        const results = [];
        const cursorReq = index.openCursor(range, 'prev');
        cursorReq.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            const val = cursor.value;
            if (val && val.timestamp >= startTs) {
              results.push(val);
              cursor.continue();
            } else {
              resolve(results);
            }
          } else {
            resolve(results);
          }
        };
        cursorReq.onerror = () => resolve(results);
        tx.onerror = () => resolve(results);
        tx.onabort = () => resolve(results);
      });
    } catch (err) {
      console.warn('[db.getLogsSince] Lỗi đọc logs:', err);
      return [];
    }
  }

  async getAllLogStats() {
    try {
      await this.init();
      const tx = this._tx('logs', 'readonly');
      const store = tx.objectStore('logs');
      return new Promise((resolve) => {
        let totalReviews = 0;
        let correctReviews = 0;
        const cursorReq = store.openCursor();
        cursorReq.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            totalReviews++;
            if (cursor.value && cursor.value.isCorrect) correctReviews++;
            cursor.continue();
          } else {
            resolve({ totalReviews, correctReviews });
          }
        };
        cursorReq.onerror = () => resolve({ totalReviews, correctReviews });
        tx.onerror = () => resolve({ totalReviews, correctReviews });
        tx.onabort = () => resolve({ totalReviews, correctReviews });
      });
    } catch (err) {
      console.warn('[db.getAllLogStats] Lỗi đọc thống kê logs:', err);
      return { totalReviews: 0, correctReviews: 0 };
    }
  }

  async getRecentLogs(limit = 100) {
    try {
      await this.init();
      const tx = this._tx('logs', 'readonly');
      const store = tx.objectStore('logs');
      const index = store.index('timestamp');
      return new Promise((resolve) => {
        const results = [];
        const cursorReq = index.openCursor(null, 'prev');
        cursorReq.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor && results.length < limit) {
            results.push(cursor.value);
            cursor.continue();
          } else {
            resolve(results);
          }
        };
        cursorReq.onerror = () => resolve(results);
        tx.onerror = () => resolve(results);
      });
    } catch (err) {
      console.warn('[db.getRecentLogs] Lỗi đọc logs:', err);
      return [];
    }
  }

  // --- META & SETTINGS ---
  async getMeta(key, defaultValue = null) {
    await this.init();
    const tx = this._tx('meta', 'readonly');
    const store = tx.objectStore('meta');
    const result = await this._promisify(store.get(key));
    return result ? result.value : defaultValue;
  }

  async setMeta(key, value) {
    await this.init();
    const tx = this._tx('meta', 'readwrite');
    const store = tx.objectStore('meta');
    return this._promisify(store.put({ key, value }));
  }

  // --- STREAK CALCULATION ---
  async updateStreak(nowInput = new Date()) {
    const nowDate = nowInput instanceof Date ? nowInput : new Date(nowInput);
    const todayStr = this._formatLocalDateKey(nowDate);
    const streakData = await this.getMeta('streak', {
      count: 0,
      lastDate: null,
      history: []
    });

    if (streakData.lastDate === todayStr) {
      // Already counted today
      return streakData;
    }

    const yesterdayDate = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - 1);
    const yesterday = this._formatLocalDateKey(yesterdayDate);

    if (streakData.lastDate === yesterday) {
      streakData.count += 1;
    } else if (streakData.lastDate !== todayStr) {
      // Streak broken or started fresh
      streakData.count = 1;
    }

    streakData.lastDate = todayStr;
    if (!streakData.history.includes(todayStr)) {
      streakData.history.push(todayStr);
      // Keep last 60 days
      if (streakData.history.length > 60) streakData.history.shift();
    }

    await this.setMeta('streak', streakData);
    return streakData;
  }

  // --- IMPORT / EXPORT ---
  async importDeckWithCards(data) {
    let parsed;
    if (typeof data === 'string') {
      parsed = AIParser.parse(data);
    } else {
      parsed = AIParser._normalizeJsonData(data);
    }

    // Determine subject
    let subjectId = data.subjectId || null;
    if (!subjectId && parsed.subject) {
      const existing = await this.findSubjectByName(parsed.subject);
      if (existing) {
        subjectId = existing.id;
      } else {
        const newSubj = await this.saveSubject({
          name: parsed.subject.trim(),
          icon: '📚',
          color: '#8b5cf6'
        });
        subjectId = newSubj.id;
      }
    }
    if (!subjectId) {
      const def = await this.ensureDefaultSubject();
      subjectId = def.id;
    }

    const deck = await this.saveDeck({
      name: parsed.deckName,
      description: parsed.description,
      subjectId: subjectId
    });

    const cards = parsed.cards.map(c => ({
      ...c,
      id: this.generateUniqueCardId(),
      deckId: deck.id,
      subjectId: subjectId,
      srs: {
        repetition: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: Date.now(),
        state: 'new'
      },
      stats: {
        reviewsCount: 0,
        correctCount: 0,
        incorrectCount: 0,
        lastReviewed: null
      }
    }));

    await this.saveCardsBatch(cards, { forceNew: true });
    this.invalidateSubjectCache();
    return { deck, subjectId, cardsCount: cards.length, errors: parsed.errors };
  }

  // --- SNAPSHOTS & SELF-HEALING FALLBACK ---
  async createSnapshot(label = 'auto') {
    try {
      await this.init();
      const [subjects, decks, cards] = await Promise.all([
        this.getAllSubjects(),
        this.getAllDecks(),
        this.getAllCards()
      ]);
      const existingSnapshots = await this.getMeta('db_snapshots', []);
      const neededIds = new Set();
      for (let i = 0; i < cards.length; i++) {
        this._collectCardMediaIds(cards[i], neededIds);
      }

      const newSnapshot = {
        id: 'snap_' + Date.now(),
        timestamp: Date.now(),
        label,
        subjectsCount: subjects.length,
        decksCount: decks.length,
        cardsCount: cards.length,
        subjects,
        decks,
        cards,
        mediaIds: Array.from(neededIds)
      };

      const prevSnapshots = Array.isArray(existingSnapshots) ? existingSnapshots : [];
      const updated = [newSnapshot, ...prevSnapshots].slice(0, 2); // Keep last 2 slim snapshots
      await this.setMeta('db_snapshots', updated);
      if (prevSnapshots.length >= 2 && this._hasMediaStore()) {
        try {
          await this.gcOrphanedMedia();
        } catch (_) {}
      }
      return newSnapshot;
    } catch (e) {
      if (this._isQuotaExceededError(e)) throw e;
      console.warn('Could not create DB snapshot:', e);
      return null;
    }
  }

  async getSnapshots() {
    return this.getMeta('db_snapshots', []);
  }

  async restoreSnapshot(index = 0) {
    await this.init();
    const snapshots = await this.getSnapshots();
    if (!snapshots || index < 0 || snapshots.length <= index || !snapshots[index]) {
      throw new Error('Không tìm thấy bản sao lưu snapshot phù hợp.');
    }
    const snap = snapshots[index];
    const currentSubjects = await this.getAllSubjects();
    let subjectsToRestore = Array.isArray(snap.subjects) && snap.subjects.length > 0
      ? snap.subjects.slice()
      : currentSubjects.slice();

    // Preserve any existing custom subject still referenced by snapshot decks/cards
    const subjIds = new Set(subjectsToRestore.filter(Boolean).map(s => s.id));
    const currentById = new Map(currentSubjects.filter(Boolean).map(s => [s.id, s]));
    const checkReferenced = (sid) => {
      if (sid && !subjIds.has(sid) && currentById.has(sid)) {
        subjIds.add(sid);
        subjectsToRestore.push(currentById.get(sid));
      }
    };
    (snap.decks || []).forEach(d => checkReferenced(d?.subjectId));
    (snap.cards || []).forEach(c => checkReferenced(c?.subjectId));

    return this.importAll({
      subjects: subjectsToRestore,
      decks: snap.decks || [],
      cards: snap.cards || [],
      media: Array.isArray(snap.media) ? snap.media : []
    }, 'replace', { preserveSnapshotMedia: true });
  }

  async recoverOrphanedCards() {
    await this.init();
    const decks = await this.getAllDecks();
    const cards = await this.getAllCards();
    if (decks.length === 0 || cards.length === 0) return 0;

    const deckIdSet = new Set(decks.map(d => d.id));
    const orphaned = cards.filter(c => !c.deckId || !deckIdSet.has(c.deckId));
    if (orphaned.length === 0) return 0;

    // Attach to first available deck
    const fallbackDeckId = decks[0].id;
    for (const card of orphaned) {
      card.deckId = fallbackDeckId;
      card.updatedAt = Date.now();
    }
    await this.saveCardsBatch(orphaned);
    return orphaned.length;
  }

  // --- DUPLICATE SUBJECTS DETECTION & MERGING (PHASE 1Q) ---
  async findDuplicateSubjectGroups() {
    await this.init();
    const subjects = await this.getAllSubjects();
    const byName = new Map();

    for (const s of subjects) {
      if (!s || !s.name) continue;
      // So khớp tên môn học đã cắt khoảng trắng 2 đầu
      const key = s.name.trim();
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(s);
    }

    const duplicateGroups = [];
    for (const [name, list] of byName.entries()) {
      if (list.length > 1) {
        // Ưu tiên giữ lại môn được tạo sớm nhất làm môn gốc (primary)
        list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        duplicateGroups.push({
          name,
          primary: list[0],
          duplicates: list.slice(1)
        });
      }
    }
    return duplicateGroups;
  }

  async mergeDuplicateSubjectGroups(groups = null) {
    const dupGroups = groups || await this.findDuplicateSubjectGroups();
    if (!dupGroups || dupGroups.length === 0) return 0;

    let mergedCount = 0;
    for (const group of dupGroups) {
      const targetId = group.primary.id;
      for (const dup of group.duplicates) {
        await this.mergeSubjects(dup.id, targetId);
        mergedCount++;
      }
    }
    this.revision = (this.revision || 1) + 1;
    this.invalidateSubjectCache();
    return mergedCount;
  }

  _cleanCitationText(text) {
    if (!text || typeof text !== 'string') return text;
    return text
      .replace(/\[\s*cite(?:_start|_end)?\s*(?::[^\]]*)?\]/gi, '')
      .replace(/【[^】]*】/g, '')
      .replace(/\s+([.,;:?!])/g, '$1')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  /**
   * Tự động phát hiện và khôi phục các phương án đáp án (options) đã bị vòng lặp regex cũ
   * trong parser.js cắt hỏng ("R. – s", "X. s", "U. s", "R. + s", "A. > AB", "A. > BC", "> B"...).
   * Giữ nguyên 100% tiến độ học SRS và thống kê của thẻ.
   * @param {Object} card
   * @returns {boolean} true nếu thẻ vừa được sửa và cần lưu lại vào IndexedDB
   */
  healCorruptedCardOptions(card) {
    if (!card || card.type === 'numeric' || !Array.isArray(card.options) || card.options.length === 0) {
      return false;
    }

    const defaultLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const lowerLetters = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    let mutated = false;

    // Bước 1: Giải quyết index đáp án đúng chuẩn xác từ correct_option_id / correctOptionId / answerIndex
    let resolvedAnswerIdx = typeof card.answerIndex === 'number' && card.answerIndex >= 0 ? card.answerIndex : 0;
    const rawCid = card.correct_option_id ?? card.correctOptionId ?? null;
    if (rawCid !== null && rawCid !== undefined && String(rawCid).trim() !== '') {
      const cid = String(rawCid).trim().toLowerCase();
      const letterIdx = lowerLetters.indexOf(cid);
      if (letterIdx !== -1 && letterIdx < card.options.length) {
        resolvedAnswerIdx = letterIdx;
      }
    }
    if (card.answerIndex !== resolvedAnswerIdx) {
      card.answerIndex = resolvedAnswerIdx;
      mutated = true;
    }
    const expectedCid = lowerLetters[resolvedAnswerIdx] || 'a';
    if (card.correct_option_id !== expectedCid) {
      card.correct_option_id = expectedCid;
      mutated = true;
    }
    if (card.correctOptionId !== expectedCid) {
      card.correctOptionId = expectedCid;
      mutated = true;
    }

    // Helper: Làm sạch tiền tố hợp lệ duy nhất (A. / B) / C:) mà không bao giờ ăn vào nội dung
    const normalizeSingleText = (rawStr) => {
      let s = String(rawStr ?? '').trim();
      const m = s.match(/^(?:[A-Da-d])[\.\)\:]\s+(.*)$/s);
      if (m && m[1].trim().length > 0) {
        s = m[1].trim();
      }
      return s;
    };

    // Helper: Kiểm tra xem một chuỗi rawOption có còn nguyên vẹn (không bị dính lỗi "> " hay "X. s") hay không
    const isCleanRawText = (txt) => {
      if (!txt || typeof txt !== 'string') return false;
      const t = txt.trim();
      if (/^(?:[A-Za-z]\.\s*)?>\s*\S/.test(t)) return false;
      if (/^(?:R\.\s*[–\-+]\s*s|X\.\s*s|U\.\s*s)$/i.test(t)) return false;
      return true;
    };

    // Bước 2: Khôi phục ưu tiên từ card.rawOptions (nơi lưu nguyên bản opt.text từ JSON lúc import)
    if (Array.isArray(card.rawOptions) && card.rawOptions.length === card.options.length) {
      const rawTexts = card.rawOptions.map(ro => (typeof ro === 'object' && ro !== null) ? String(ro.text ?? '').trim() : String(ro ?? '').trim());
      if (rawTexts.every(isCleanRawText)) {
        const rebuiltOptions = rawTexts.map((rt, idx) => {
          const clean = normalizeSingleText(rt);
          const letter = defaultLetters[idx] || `${idx + 1}`;
          return `${letter}. ${clean}`;
        });

        let rebuiltDiff = card.options.length !== rebuiltOptions.length;
        if (!rebuiltDiff) {
          for (let idx = 0; idx < rebuiltOptions.length; idx++) {
            if (card.options[idx] !== rebuiltOptions[idx]) {
              rebuiltDiff = true;
              break;
            }
          }
        }
        if (rebuiltDiff) {
          card.options = rebuiltOptions;
          mutated = true;
        }
        return mutated;
      }
    }

    // Bước 3: Cơ chế khôi phục dự phòng (Fallback Heuristics) nếu thẻ không có rawOptions hoặc rawOptions bị ghi đè
    // Trích xuất đáp án đúng từ câu giải thích (VD: "... phương án chính xác là: r x s." hoặc "... phương án chính xác là: A-> BC.")
    let expAnswerHint = '';
    if (typeof card.explanation === 'string' && card.explanation.includes('phương án chính xác là:')) {
      const parts = card.explanation.split('phương án chính xác là:');
      expAnswerHint = parts[parts.length - 1].trim().replace(/\.$/, '').trim();
    }

    // Nhận diện quy luật mũi tên trong câu hỏi ("A->" hay "A ->")
    const qText = String(card.question || '');
    const prefersSpacedArrow = /([A-Za-z])\s+->/.test(qText) || /([A-Za-z])\s+->/.test(expAnswerHint);
    const defaultArrowPrefix = prefersSpacedArrow ? 'A -> ' : 'A-> ';

    const healedTexts = card.options.map((opt, idx) => {
      let raw = (typeof opt === 'object' && opt !== null) ? String(opt.text ?? '').trim() : String(opt ?? '').trim();

      // 3.1. Khôi phục bộ câu hỏi đại số quan hệ bị biến thành "R. – s", "X. s", "U. s", "R. + s"
      const strippedLead = raw.replace(/^[A-Da-d]\.\s+/, '').trim();
      if (/^R\.\s*[–\-]\s*s$/i.test(strippedLead)) return 'r – s';
      if (/^X\.\s*s$/i.test(strippedLead)) return 'r x s';
      if (/^U\.\s*s$/i.test(strippedLead)) return 'r U s';
      if (/^R\.\s*\+\s*s$/i.test(strippedLead)) return 'r + s';

      // 3.2. Khôi phục các đáp án phụ thuộc hàm bị cắt mất "A -" / "A-" thành "> AB", "A. > BC", "> B và A-> C"
      const brokenArrowMatch = strippedLead.match(/^(?:[A-Za-z]\.\s*)?>\s*(.+)$/);
      if (brokenArrowMatch) {
        const rhs = brokenArrowMatch[1].trim();
        // Nếu đây là phương án đúng và trong explanation có ghi rõ đáp án gốc, lấy chính xác từ explanation
        if (idx === resolvedAnswerIdx && expAnswerHint && expAnswerHint.endsWith(rhs)) {
          return expAnswerHint;
        }
        return `${defaultArrowPrefix}${rhs}`;
      }

      // 3.3. Nếu đây là phương án đúng và bị lệch với expAnswerHint do cắt nhầm ký tự đầu
      const clean = normalizeSingleText(strippedLead);
      if (idx === resolvedAnswerIdx && expAnswerHint && clean !== expAnswerHint && expAnswerHint.endsWith(clean)) {
        return expAnswerHint;
      }

      return clean;
    });

    const finalOptions = healedTexts.map((clean, idx) => {
      const letter = defaultLetters[idx] || `${idx + 1}`;
      return `${letter}. ${clean}`;
    });

    let optionsDiff = card.options.length !== finalOptions.length;
    if (!optionsDiff) {
      for (let idx = 0; idx < finalOptions.length; idx++) {
        if (card.options[idx] !== finalOptions[idx]) {
          optionsDiff = true;
          break;
        }
      }
    }
    if (optionsDiff) {
      card.options = finalOptions;
      card.rawOptions = healedTexts.map((clean, idx) => {
        const existingImg = (card.rawOptions && card.rawOptions[idx] && card.rawOptions[idx].image) || null;
        const entry = {
          id: lowerLetters[idx] || `${idx + 1}`,
          text: clean
        };
        if (existingImg) entry.image = existingImg;
        return entry;
      });
      mutated = true;
    }

    return mutated;
  }

  async ensureDataIntegrity() {
    const opts = (arguments[0] && typeof arguments[0] === 'object') ? arguments[0] : {};
    const force = Boolean(opts.force);
    await this.init();
    const targetVersion = this._integrityVersion || 2;
    const verifiedVer = await this.getMeta('integrityCheckVersion', 0);
    if (!force && verifiedVer >= targetVersion) {
      return { skipped: true, version: verifiedVer };
    }
    const defaultSubject = await this.ensureDefaultSubject();
    const decks = await this.getAllDecks();
    const deckSubjMap = new Map();

    for (const d of decks) {
      if (!d.subjectId) {
        d.subjectId = defaultSubject.id;
        await this.saveDeck(d, { skipCardSync: true });
      }
      deckSubjMap.set(d.id, d.subjectId);
    }

    // 1. Recover orphaned cards if any
    await this.recoverOrphanedCards();

    // 2. Fix cards subjectId and clean citation artifacts ([cite: 1, 2], 【...】) safely
    const stripCitations = (text) => this._cleanCitationText(text);
    const allCards = await this.getAllCards();

    try {
      const hasCiteRegex = /\[\s*cite|【[^】]*】/i;
      const cardsToFix = [];

      for (const c of allCards) {
        if (!c || typeof c !== 'object') continue;
        let changed = false;
        const expectedSubj = deckSubjMap.get(c.deckId) || defaultSubject.id;
        if (c.subjectId !== expectedSubj) {
          c.subjectId = expectedSubj;
          changed = true;
        }

        if (typeof c.question === 'string' && hasCiteRegex.test(c.question)) {
          c.question = this._cleanCitationText(c.question);
          changed = true;
        }
        if (typeof c.explanation === 'string' && hasCiteRegex.test(c.explanation)) {
          c.explanation = this._cleanCitationText(c.explanation);
          changed = true;
        }
        if (typeof c.topic === 'string' && hasCiteRegex.test(c.topic)) {
          c.topic = this._cleanCitationText(c.topic);
          changed = true;
        }
        if (Array.isArray(c.options)) {
          let optNeedsClean = false;
          for (let oi = 0; oi < c.options.length; oi++) {
            const opt = c.options[oi];
            if ((typeof opt === 'string' && hasCiteRegex.test(opt)) ||
                (opt && typeof opt === 'object' && typeof opt.text === 'string' && hasCiteRegex.test(opt.text))) {
              optNeedsClean = true;
              break;
            }
          }
          if (optNeedsClean) {
            c.options = c.options.map(opt => {
              if (typeof opt === 'string' && hasCiteRegex.test(opt)) {
                return this._cleanCitationText(opt);
              } else if (opt && typeof opt === 'object' && typeof opt.text === 'string' && hasCiteRegex.test(opt.text)) {
                return { ...opt, text: this._cleanCitationText(opt.text) };
              }
              return opt;
            });
            changed = true;
          }
        }

        // Tự động khôi phục các đáp án bị cắt hỏng trong IndexedDB ("R. – s", "X. s", "> BC"...)
        if (this.healCorruptedCardOptions(c)) {
          changed = true;
        }

        // Chuẩn hóa source cho các thẻ cũ chưa có source (hoặc id bắt đầu bằng 'lms_')
        if (typeof c.id === 'string' && c.id.startsWith('lms_')) {
          if (c.source !== 'lms') {
            c.source = 'lms';
            changed = true;
          }
        } else if (!c.source) {
          const isSystemSample = typeof c.id === 'string' && (c.id.startsWith('card_active_constraint_') || c.id.startsWith('card_ridge_regression_'));
          if (!isSystemSample && ((Array.isArray(c.rawOptions) && c.rawOptions.length > 0) || c.correctOptionId)) {
            c.source = 'ai';
          } else {
            c.source = 'manual';
          }
          changed = true;
        }

        if (changed) {
          cardsToFix.push(c);
        }
      }

      if (cardsToFix.length > 0) {
        await this.saveCardsBatch(cardsToFix, { forceNew: false });
      }
    } catch (citeCleanErr) {
      if (this._isQuotaExceededError(citeCleanErr)) throw citeCleanErr;
      console.warn('[DB] Bỏ qua bước làm sạch citation tự động:', citeCleanErr);
      throw citeCleanErr;
    }

    // 3. If decks exist but total cards is 0 (or default deck is empty), auto heal
    if (decks.length > 0 && allCards.length === 0) {
      console.warn('[DB] Phát hiện dữ liệu bị rỗng ruột (0 câu hỏi). Bắt đầu kích hoạt cơ chế tự phục hồi...');
      try {
        const sampleData = await this._loadSampleData();
        if (sampleData) {
          const parsed = AIParser._normalizeJsonData(sampleData);
          const defaultDeck = decks[0];
          const restoredCards = parsed.cards.map(c => ({
            ...c,
            id: this.generateUniqueCardId(),
            deckId: defaultDeck.id,
            subjectId: defaultDeck.subjectId || defaultSubject.id,
            srs: { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: Date.now(), state: 'new' },
            stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null }
          }));
          await this.saveCardsBatch(restoredCards, { forceNew: true });
        }
      } catch (err) {
        console.error('[DB] Lỗi khi tự phục hồi dữ liệu rỗng:', err);
        throw err;
      }
    }

    // 3. Ensure sample question "Khái niệm ràng buộc tích cực" is available in the primary deck
    const hasActiveConstraintCard = allCards.some(c => 
      (c.topic && c.topic.includes('ràng buộc tích cực')) || 
      (c.question && c.question.includes('ràng buộc tích cực'))
    );
    if (!hasActiveConstraintCard && decks.length > 0) {
      const targetDeck = decks[0];
      const newCard = {
        id: 'card_active_constraint_' + Date.now(),
        deckId: targetDeck.id,
        subjectId: targetDeck.subjectId || defaultSubject.id,
        topic: 'Khái niệm ràng buộc tích cực',
        difficulty: 'medium',
        question: 'Trong bài toán tối ưu hóa có điều kiện $\\min f(x)$ với các ràng buộc bất đẳng thức $g_i(x) \\le 0$ ($i = 1, \\dots, m$), một ràng buộc $g_i(x) \\le 0$ được gọi là **ràng buộc tích cực (active constraint)** tại điểm khả thi $x^*$ khi nào?',
        options: [
          { id: 'a', text: '$g_i(x^*) = 0$' },
          { id: 'b', text: '$g_i(x^*) < 0$' },
          { id: 'c', text: '$g_i(x^*) > 0$' },
          { id: 'd', text: '$\\nabla g_i(x^*) = 0$' }
        ],
        correct_option_id: 'a',
        answerIndex: 0,
        explanation: 'Theo định nghĩa trong lý thuyết tối ưu hóa toán học, ràng buộc bất đẳng thức $g_i(x) \\le 0$ được coi là tích cực (active constraint / binding) tại $x^*$ nếu dấu đẳng thức xảy ra, tức là $g_i(x^*) = 0$.',
        type: 'multiple_choice',
        source: 'manual',
        srs: { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: Date.now(), state: 'new' },
        stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null },
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      await this.saveCard(newCard);
    }

    // 4. Ensure sample question "Hồi quy Ridge" is available in the primary deck
    const hasRidgeCard = allCards.some(c => 
      (c.topic && c.topic.includes('Hồi quy Ridge')) || 
      (c.question && c.question.includes('hồi quy Ridge'))
    );
    if (!hasRidgeCard && decks.length > 0) {
      const targetDeck = decks[0];
      const ridgeCard = {
        id: 'card_ridge_regression_' + Date.now(),
        deckId: targetDeck.id,
        subjectId: targetDeck.subjectId || defaultSubject.id,
        topic: 'Hồi quy Ridge',
        difficulty: 'hard',
        question: 'Trong bài toán hồi quy Ridge (L2 regularization) với ma trận đặc trưng $X \\in \\mathbb{R}^{n \\times d}$ và vector nhãn $y$, nghiệm giải tích (closed-form solution) $w^*$ tìm được bằng cách giải phương trình đạo hàm bằng 0 có dạng nào sau đây?',
        options: [
          { id: 'a', text: '$w^* = (X^T X + \\lambda I)^{-1} X^T y$' },
          { id: 'b', text: '$w^* = (X^T X - \\lambda I)^{-1} X^T y$' },
          { id: 'c', text: '$w^* = (X^T X)^{-1} X^T y$' },
          { id: 'd', text: '$w^* = (X X^T + \\lambda I)^{-1} X y$' }
        ],
        correct_option_id: 'a',
        answerIndex: 0,
        explanation: 'Hàm mất mát hồi quy Ridge là $L(w) = \\|Xw - y\\|_2^2 + \\lambda \\|w\\|_2^2$. Đạo hàm theo $w$ cho $2X^T(Xw - y) + 2\\lambda w = 0 \\iff (X^T X + \\lambda I)w = X^T y \\iff w^* = (X^T X + \\lambda I)^{-1} X^T y$.',
        type: 'multiple_choice',
        source: 'manual',
        srs: { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: Date.now(), state: 'new' },
        stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null },
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      await this.saveCard(ridgeCard);
    }

    await this.setMeta('integrityCheckVersion', targetVersion);
  }

  async exportSelective(options = {}) {
    const scope = (options && (options.scope === 'subject' || options.scope === 'deck')) ? options.scope : 'all';
    const subjects = await this.getAllSubjects();
    const decks = await this.getAllDecks();
    const cards = await this.getAllCards();

    let targetSubjects = subjects;
    let targetDecks = decks;
    let targetCards = cards;
    let extraMeta = { exportScope: scope };

    if (scope === 'subject') {
      const subjectId = options.subjectId || '';
      const targetSubj = subjects.find((s) => s && s.id === subjectId);
      if (!targetSubj) {
        throw new Error('Không tìm thấy môn học cần xuất dữ liệu.');
      }
      targetSubjects = [targetSubj];
      targetDecks = decks.filter((d) => (d.subjectId || 'subj_unassigned') === subjectId);
      const deckIdSet = new Set(targetDecks.map((d) => d.id));
      targetCards = cards.filter((c) => (c.subjectId || 'subj_unassigned') === subjectId || deckIdSet.has(c.deckId));
      extraMeta = {
        exportScope: 'subject',
        exportSubjectId: targetSubj.id,
        exportSubjectName: targetSubj.name
      };
    } else if (scope === 'deck') {
      const deckId = options.deckId || '';
      const targetDeck = decks.find((d) => d && d.id === deckId);
      if (!targetDeck) {
        throw new Error('Không tìm thấy bộ thẻ cần xuất dữ liệu.');
      }
      const parentSubjectId = targetDeck.subjectId || 'subj_unassigned';
      const parentSubj = subjects.find((s) => s && s.id === parentSubjectId)
        || subjects.find((s) => s && s.id === 'subj_unassigned')
        || { id: parentSubjectId, name: 'Chưa phân loại', color: '#8b5cf6', icon: '📁', order: 9999, createdAt: Date.now() };
      targetSubjects = [parentSubj];
      targetDecks = [targetDeck];
      targetCards = cards.filter((c) => c.deckId === deckId);
      extraMeta = {
        exportScope: 'deck',
        exportDeckId: targetDeck.id,
        exportDeckName: targetDeck.name,
        exportSubjectId: parentSubj.id
      };
    }

    const hasMedia = this._hasMediaStore();
    const resolvedDataUrlCache = new Map();

    const resolveRefToDataUrl = async (val) => {
      const mediaId = globalThis.TinhMinhSecurity.extractMediaId(val);
      if (!mediaId) return val;
      if (resolvedDataUrlCache.has(mediaId)) {
        return resolvedDataUrlCache.get(mediaId);
      }
      const blob = await this.getMediaBlob(mediaId);
      if (!blob) {
        resolvedDataUrlCache.set(mediaId, val);
        return val;
      }
      const dataUrl = await this._blobToDataUrl(blob, blob.type || 'image/webp');
      const out = dataUrl || val;
      resolvedDataUrlCache.set(mediaId, out);
      return out;
    };

    const normalizedCards = [];
    for (let i = 0; i < targetCards.length; i++) {
      const clone = this._cloneCardForMutation(targetCards[i]);
      if (hasMedia) {
        const neededIds = this._collectCardMediaIds(clone);
        for (const mediaId of neededIds) {
          if (!resolvedDataUrlCache.has(mediaId)) {
            await resolveRefToDataUrl(`media:${mediaId}`);
          }
        }
        this._transformCardImageSlots(clone, (val) => {
          const mediaId = globalThis.TinhMinhSecurity.extractMediaId(val);
          return mediaId ? (resolvedDataUrlCache.get(mediaId) || val) : undefined;
        });
      }
      const imgs = globalThis.TinhMinhSecurity.getCardImages(clone, { allowBlob: false });
      normalizedCards.push({ ...clone, images: imgs, image: imgs[0] || '' });
    }

    const payload = {
      version: '2.0',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      appName: 'TinhMinhLaKey',
      ...extraMeta,
      subjects: targetSubjects,
      decks: targetDecks,
      cards: normalizedCards
    };

    if (scope === 'all') {
      payload.streak = await this.getMeta('streak', { count: 0, lastDate: null, history: [] });
      payload.settings = {
        theme: await this.getMeta('theme', 'dark'),
        soundEnabled: await this.getMeta('soundEnabled', true),
        dailyGoal: await this.getMeta('dailyGoal', 20)
      };
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          localStorage.setItem('tinhminh_last_backup_ts', String(Date.now()));
        }
      } catch (_) {}
    }

    return payload;
  }

  async exportAll() {
    return this.exportSelective({ scope: 'all' });
  }

  async importAll(data, mode = 'merge', options = {}) {
    if (!data || !Array.isArray(data.decks) || !Array.isArray(data.cards)) {
      throw new Error('File JSON không đúng cấu trúc backup của TinhMinhLaKey.');
    }

    await this.init();

    const now = Date.now();
    const subjectIdMap = new Map();
    const deckIdMap = new Map();
    const resolvedDeckSubjectMap = new Map();
    const usedSubjIds = new Set(['subj_unassigned']);
    const usedDeckIds = new Set();
    const usedCardIds = new Set();

    const remapEntityId = (map, usedSet, prefix, rawId, fallbackSeed) => {
      if (globalThis.TinhMinhSecurity.isValidEntityId(rawId)) {
        usedSet.add(rawId);
        return rawId;
      }
      const hasRawKey = rawId !== null && rawId !== undefined && String(rawId) !== '';
      if (hasRawKey) {
        const key = String(rawId);
        if (map.has(key)) return map.get(key);
        const safe = globalThis.TinhMinhSecurity.deterministicSafeEntityId(prefix, key, usedSet);
        map.set(key, safe);
        return safe;
      }
      return globalThis.TinhMinhSecurity.deterministicSafeEntityId(prefix, fallbackSeed, usedSet);
    };

    // Prepare subjects (validating & deterministically remapping unsafe IDs)
    const rawSubjects = Array.isArray(data.subjects) ? data.subjects : [];
    const subjectsToWrite = [];
    const validSubjectIds = new Set();

    if (mode !== 'replace') {
      const existingSubjects = await this.getAllSubjects();
      for (const s of existingSubjects) {
        if (s && s.id) validSubjectIds.add(s.id);
      }
    }

    for (let i = 0; i < rawSubjects.length; i++) {
      const rawSubj = rawSubjects[i];
      if (!rawSubj || typeof rawSubj !== 'object') continue;
      const safeSubjId = remapEntityId(subjectIdMap, usedSubjIds, 'subj', rawSubj.id, `subj_idx_${i}`);
      const subjRecord = {
        ...rawSubj,
        id: safeSubjId,
        createdAt: rawSubj.createdAt || now,
        order: rawSubj.order !== undefined ? rawSubj.order : 100,
        color: rawSubj.color || '#8b5cf6',
        icon: rawSubj.icon || '📚',
        updatedAt: now
      };
      subjectsToWrite.push(subjRecord);
      validSubjectIds.add(safeSubjId);
    }

    // Prepare decks (validating deck.id and rewriting deck.subjectId foreign keys)
    const decksToImport = [];
    let needsDefaultSubject = subjectsToWrite.length === 0 && mode === 'replace';
    if (subjectsToWrite.length === 0 && mode !== 'replace' && validSubjectIds.size === 0) {
      needsDefaultSubject = true;
    }

    for (let i = 0; i < data.decks.length; i++) {
      const rawDeck = data.decks[i];
      if (!rawDeck || typeof rawDeck !== 'object') continue;
      const safeDeckId = remapEntityId(deckIdMap, usedDeckIds, 'deck', rawDeck.id, `deck_idx_${i}`);
      let safeSubjectId = 'subj_unassigned';
      if (rawDeck.subjectId !== null && rawDeck.subjectId !== undefined && String(rawDeck.subjectId) !== '') {
        const rawSubjKey = String(rawDeck.subjectId);
        if (subjectIdMap.has(rawSubjKey)) {
          safeSubjectId = subjectIdMap.get(rawSubjKey);
        } else if (globalThis.TinhMinhSecurity.isValidEntityId(rawDeck.subjectId) && validSubjectIds.has(rawDeck.subjectId)) {
          safeSubjectId = rawDeck.subjectId;
        } else {
          needsDefaultSubject = true;
        }
      } else {
        needsDefaultSubject = true;
      }
      resolvedDeckSubjectMap.set(safeDeckId, safeSubjectId);
      const deckCopy = {
        ...rawDeck,
        id: safeDeckId,
        subjectId: safeSubjectId,
        createdAt: rawDeck.createdAt || now,
        updatedAt: now
      };
      decksToImport.push(deckCopy);
    }

    // Prepare cards (validating card.id, rewriting deckId/subjectId foreign keys, and sanitizing image URLs)
    const cardsToImport = [];
    for (let i = 0; i < data.cards.length; i++) {
      const rawCard = data.cards[i];
      if (!rawCard || typeof rawCard !== 'object') continue;
      let safeCardId;
      if (globalThis.TinhMinhSecurity.isValidEntityId(rawCard.id) && !usedCardIds.has(rawCard.id)) {
        usedCardIds.add(rawCard.id);
        safeCardId = rawCard.id;
      } else {
        const seed = (rawCard.id !== null && rawCard.id !== undefined && String(rawCard.id) !== '')
          ? String(rawCard.id)
          : `card_idx_${i}`;
        safeCardId = globalThis.TinhMinhSecurity.deterministicSafeEntityId('card', seed, usedCardIds);
      }

      let safeDeckId = '';
      if (rawCard.deckId !== null && rawCard.deckId !== undefined && String(rawCard.deckId) !== '') {
        const rawDeckKey = String(rawCard.deckId);
        if (deckIdMap.has(rawDeckKey)) {
          safeDeckId = deckIdMap.get(rawDeckKey);
        } else if (globalThis.TinhMinhSecurity.isValidEntityId(rawCard.deckId)) {
          safeDeckId = rawCard.deckId;
        } else {
          safeDeckId = remapEntityId(deckIdMap, usedDeckIds, 'deck', rawDeckKey, `card_deck_${i}`);
        }
      }

      let safeSubjectId = '';
      if (rawCard.subjectId !== null && rawCard.subjectId !== undefined && String(rawCard.subjectId) !== '') {
        const rawSubjKey = String(rawCard.subjectId);
        if (subjectIdMap.has(rawSubjKey)) {
          safeSubjectId = subjectIdMap.get(rawSubjKey);
        } else if (globalThis.TinhMinhSecurity.isValidEntityId(rawCard.subjectId) && validSubjectIds.has(rawCard.subjectId)) {
          safeSubjectId = rawCard.subjectId;
        }
      }
      if (!safeSubjectId) {
        safeSubjectId = (safeDeckId && resolvedDeckSubjectMap.get(safeDeckId)) || 'subj_unassigned';
        if (safeSubjectId === 'subj_unassigned') needsDefaultSubject = true;
      }

      const cardCopy = {
        ...rawCard,
        id: safeCardId,
        deckId: safeDeckId,
        subjectId: safeSubjectId,
        createdAt: rawCard.createdAt || now,
        updatedAt: now
      };
      if (!cardCopy.srs) {
        cardCopy.srs = { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: now, state: 'new' };
      }
      if (!cardCopy.stats) {
        cardCopy.stats = { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null };
      }
      if (Array.isArray(rawCard.rawOptions)) {
        cardCopy.rawOptions = rawCard.rawOptions.map(o => (o && typeof o === 'object' ? { ...o } : o));
      }
      if (Array.isArray(rawCard.options)) {
        cardCopy.options = rawCard.options.map(o => (o && typeof o === 'object' ? { ...o } : o));
      }
      this._syncCardImages(cardCopy);
      cardsToImport.push(cardCopy);
    }

    if (needsDefaultSubject && !validSubjectIds.has('subj_unassigned')) {
      subjectsToWrite.push({
        id: 'subj_unassigned',
        name: 'Chưa phân loại',
        color: '#8b5cf6',
        icon: '📁',
        order: 9999,
        createdAt: now
      });
      validSubjectIds.add('subj_unassigned');
    }

    const mediaRecordsMap = new Map();
    if (this._hasMediaStore()) {
      if (Array.isArray(data.media)) {
        for (const item of data.media) {
          if (!item || typeof item !== 'object') continue;
          const mid = this._normalizeMediaId(item.id);
          if (!mid) continue;
          let blob = item.blob;
          if (!blob && typeof item.dataUrl === 'string') {
            blob = this._dataUrlToBlob(item.dataUrl);
          }
          if (blob && typeof blob === 'object' && typeof blob.size === 'number') {
            mediaRecordsMap.set(mid, {
              id: mid,
              blob,
              mimeType: item.mimeType || blob.type || 'image/webp',
              size: item.size || blob.size || 0,
              createdAt: item.createdAt || now
            });
          }
        }
      }

      const dedupMap = new Map();
      const { mutatedCards } = this._extractInlineMediaFromCards(cardsToImport, mediaRecordsMap, dedupMap);
      if (mutatedCards.length > 0) {
        const byId = new Map(mutatedCards.map(c => [c.id, c]));
        for (let i = 0; i < cardsToImport.length; i++) {
          const updated = byId.get(cardsToImport[i].id);
          if (updated) {
            cardsToImport[i] = updated;
          }
        }
      }

      // Preserve any existing media records referenced by imported cards before replace clears the store
      const neededIds = new Set();
      for (let i = 0; i < cardsToImport.length; i++) {
        this._collectCardMediaIds(cardsToImport[i], neededIds);
      }
      if (mode === 'replace' && options?.preserveSnapshotMedia) {
        try {
          const retainedSnaps = await this.getMeta('db_snapshots', []);
          if (Array.isArray(retainedSnaps)) {
            for (let i = 0; i < retainedSnaps.length; i++) {
              this._collectSnapshotMediaIds(retainedSnaps[i], neededIds);
            }
          }
        } catch (_) {}
      }
      for (const neededId of neededIds) {
        if (!mediaRecordsMap.has(neededId)) {
          const existingRec = await this.getMediaRecord(neededId);
          if (existingRec) mediaRecordsMap.set(neededId, existingRec);
        }
      }
      if (mode === 'replace') {
        for (const existingKey of Array.from(mediaRecordsMap.keys())) {
          if (!neededIds.has(existingKey)) {
            mediaRecordsMap.delete(existingKey);
          }
        }
      }
    }

    if (mode === 'replace') {
      const hasStore = (name) => !this.db?.objectStoreNames || typeof this.db.objectStoreNames.contains !== 'function' || this.db.objectStoreNames.contains(name);
      const stores = ['decks', 'cards'];
      if (hasStore('logs')) stores.push('logs');
      if (hasStore('subjects')) stores.push('subjects');
      if (hasStore('media')) stores.push('media');
      const hasMetaWrite = Boolean(data.streak || data.settings) && hasStore('meta');
      if (hasMetaWrite) stores.push('meta');

      const tx = this._tx(stores, 'readwrite');
      await new Promise((resolve, reject) => {
        let settled = false;
        const fail = (err) => {
          if (settled) return;
          settled = true;
          reject(err || tx.error || new Error('IndexedDB replace import transaction failed'));
        };

        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        tx.onerror = (e) => fail(tx.error || e?.target?.error);
        tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('IndexedDB replace import transaction aborted'));

        try {
          const deckStore = tx.objectStore('decks');
          const cardStore = tx.objectStore('cards');
          deckStore.clear();
          cardStore.clear();
          if (stores.includes('logs')) {
            tx.objectStore('logs').clear();
          }
          if (stores.includes('media')) {
            const mediaStore = tx.objectStore('media');
            mediaStore.clear();
            for (const rec of mediaRecordsMap.values()) {
              const req = mediaStore.put(rec);
              if (req && typeof req === 'object') req.onerror = (ev) => fail(req.error || ev?.target?.error);
            }
          }
          if (stores.includes('subjects')) {
            const subjStore = tx.objectStore('subjects');
            subjStore.clear();
            for (const subj of subjectsToWrite) {
              const req = subjStore.put(subj);
              if (req && typeof req === 'object') req.onerror = (ev) => fail(req.error || ev?.target?.error);
            }
          }
          for (const deck of decksToImport) {
            const req = deckStore.put(deck);
            if (req && typeof req === 'object') req.onerror = (ev) => fail(req.error || ev?.target?.error);
          }
          for (const card of cardsToImport) {
            const req = cardStore.put(card);
            if (req && typeof req === 'object') req.onerror = (ev) => fail(req.error || ev?.target?.error);
          }
          if (hasMetaWrite) {
            const metaStore = tx.objectStore('meta');
            if (data.streak) metaStore.put({ key: 'streak', value: data.streak });
            if (data.settings) {
              if (data.settings.theme) metaStore.put({ key: 'theme', value: data.settings.theme });
              if (data.settings.soundEnabled !== undefined) metaStore.put({ key: 'soundEnabled', value: data.settings.soundEnabled });
              if (data.settings.dailyGoal) metaStore.put({ key: 'dailyGoal', value: data.settings.dailyGoal });
            }
          }
        } catch (syncErr) {
          try { if (typeof tx.abort === 'function') tx.abort(); } catch (_) {}
          fail(syncErr);
        }
      });

      this._notifyMediaRevoke({ clearAll: true });
      this.invalidateSubjectCache();
    } else {
      if (this._hasMediaStore() && mediaRecordsMap.size > 0) {
        const mediaTx = this._tx('media', 'readwrite');
        await new Promise((resolve, reject) => {
          let settled = false;
          const fail = (err) => {
            if (settled) return;
            settled = true;
            reject(err || mediaTx.error || new Error('Media merge write failed'));
          };
          if ('oncomplete' in mediaTx) {
            mediaTx.oncomplete = () => { if (!settled) { settled = true; resolve(); } };
            mediaTx.onerror = (e) => fail(mediaTx.error || e?.target?.error);
            mediaTx.onabort = (e) => fail(mediaTx.error || e?.target?.error);
          }
          try {
            const mediaStore = mediaTx.objectStore('media');
            for (const rec of mediaRecordsMap.values()) {
              mediaStore.put(rec);
            }
            if (!('oncomplete' in mediaTx)) resolve();
          } catch (err) {
            try { if (typeof mediaTx.abort === 'function') mediaTx.abort(); } catch (_) {}
            fail(err);
          }
        });
      }
      for (const subj of subjectsToWrite) {
        await this.saveSubject(subj);
      }
      for (const deck of decksToImport) {
        await this.saveDeck(deck, { skipCardSync: true });
      }
      await this.saveCardsBatch(cardsToImport);

      if (data.streak) {
        await this.setMeta('streak', data.streak);
      }
      if (data.settings) {
        if (data.settings.theme) await this.setMeta('theme', data.settings.theme);
        if (data.settings.soundEnabled !== undefined) await this.setMeta('soundEnabled', data.settings.soundEnabled);
        if (data.settings.dailyGoal) await this.setMeta('dailyGoal', data.settings.dailyGoal);
      }
    }

    await this.ensureDataIntegrity({ force: true });
    this.invalidateSubjectCache();

    return {
      subjectsCount: (data.subjects || []).length,
      decksCount: data.decks.length,
      cardsCount: data.cards.length
    };
  }
}

// Global Singleton
const db = new QuizDatabase();
if (typeof window !== 'undefined') {
  window.QuizDatabase = QuizDatabase;
  window.db = db;
  window.getCardImages = globalThis.TinhMinhSecurity.getCardImages;
  window.sanitizeImageUrl = globalThis.TinhMinhSecurity.sanitizeImageUrl;
  window.isAllowedImageUrl = globalThis.TinhMinhSecurity.isAllowedImageUrl;
  window.isValidEntityId = globalThis.TinhMinhSecurity.isValidEntityId;
  window.isMediaRef = globalThis.TinhMinhSecurity.isMediaRef;
  window.extractMediaId = globalThis.TinhMinhSecurity.extractMediaId;
}
if (typeof global !== 'undefined') {
  global.getCardImages = globalThis.TinhMinhSecurity.getCardImages;
  global.sanitizeImageUrl = globalThis.TinhMinhSecurity.sanitizeImageUrl;
  global.isAllowedImageUrl = globalThis.TinhMinhSecurity.isAllowedImageUrl;
  global.isValidEntityId = globalThis.TinhMinhSecurity.isValidEntityId;
  global.isMediaRef = globalThis.TinhMinhSecurity.isMediaRef;
  global.extractMediaId = globalThis.TinhMinhSecurity.extractMediaId;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    QuizDatabase,
    db,
    getCardImages: globalThis.TinhMinhSecurity.getCardImages,
    sanitizeImageUrl: globalThis.TinhMinhSecurity.sanitizeImageUrl,
    isAllowedImageUrl: globalThis.TinhMinhSecurity.isAllowedImageUrl,
    isValidEntityId: globalThis.TinhMinhSecurity.isValidEntityId,
    isMediaRef: globalThis.TinhMinhSecurity.isMediaRef,
    extractMediaId: globalThis.TinhMinhSecurity.extractMediaId
  };
}
