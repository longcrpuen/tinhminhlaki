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

  init() {
    if (this.db) return Promise.resolve(this.db);
    if (this.initPromise) return this.initPromise;

    const opening = new Promise((resolve, reject) => {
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
          const meta = db.createObjectStore('meta', { keyPath: 'key' });
          if (event.oldVersion === 0) {
            meta.put({ key: QuizDatabase.SAMPLE_DECK_PENDING_KEY, value: true });
          }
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
        const forgetConnection = () => {
          if (this.initPromise === pending || this.db === dbConn) {
            if (this.initPromise === pending) reject(new Error('IndexedDB connection closed during initialization'));
            this.db = null;
            this.initPromise = null;
            this.invalidateSubjectCache();
          }
        };
        dbConn.onversionchange = () => {
          try { dbConn.close(); } catch (_) {}
          forgetConnection();
        };
        dbConn.onclose = forgetConnection;

        try {
          // Startup helpers can use the connection without exposing a partially initialized DB.
          const startup = Object.assign(Object.create(this), {
            db: dbConn,
            init: () => Promise.resolve(dbConn)
          });
          startup.invalidateSubjectCache();
          await startup._migrateLegacyQuizDBIfNeeded(dbConn);
          await startup._migrateIfNeeded();
          await startup._checkAndSeedDefaultData();
          if (startup._hasMediaStore()) {
            await startup.migrateInlineCardImagesToMedia();
          }
          if (this.initPromise !== pending) throw new Error('IndexedDB connection closed during initialization');
          this.db = dbConn;
          this.initPromise = null;
          resolve(dbConn);
        } catch (err) {
          try {
            if (dbConn && typeof dbConn.close === 'function') dbConn.close();
          } catch (_) {}
          reject(err);
        }
      };

      request.onerror = (event) => {
        const err = event?.target?.error || new Error('IndexedDB open failed');
        console.error('IndexedDB error:', err);
        reject(err);
      };
    });

    // Handle synchronous open errors after assigning the shared readiness promise.
    const pending = opening.catch((err) => {
      if (this.initPromise === pending) this.initPromise = null;
      throw err;
    });
    this.initPromise = pending;
    return pending;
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
}

QuizDatabase.LEGACY_DB_NAME = LEGACY_DB_NAME;
QuizDatabase.LEGACY_QUIZ_LOFI_DB_NAME = LEGACY_QUIZ_LOFI_DB_NAME;
QuizDatabase.SAMPLE_DECK_PENDING_KEY = 'sample_deck_pending_v1';

(function attachDbMixins(root) {
  const registry = (root && root.__TinhMinhDbMixins) || {};
  const specs = [
    ['migration', './db/db-migration.js'],
    ['media', './db/db-media.js'],
    ['entities', './db/db-entities.js'],
    ['queries', './db/db-queries.js'],
    ['backup', './db/db-backup.js']
  ];
  for (const [key, relPath] of specs) {
    let mixin = registry[key];
    if (!mixin && typeof require === 'function') {
      mixin = require(relPath);
    }
    if (mixin && typeof mixin === 'object') {
      Object.assign(QuizDatabase.prototype, mixin);
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this)));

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
