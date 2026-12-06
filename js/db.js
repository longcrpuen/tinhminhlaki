/**
 * Database Module for MindSparks
 * Uses IndexedDB for offline-first, virtually unlimited storage.
 */
const DB_NAME = 'MindSparksQuizDB';
const DB_VERSION = 2;

const SAFE_ENTITY_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function isValidEntityId(id) {
  return typeof id === 'string' && SAFE_ENTITY_ID_RE.test(id);
}

function deterministicSafeEntityId(prefix, rawKey, usedSet) {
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
}

const sanitizeImageUrl = (typeof globalThis !== 'undefined' && typeof globalThis.sanitizeImageUrl === 'function')
  ? globalThis.sanitizeImageUrl
  : function sanitizeImageUrl(rawUrl, options = {}) {
      if (typeof rawUrl !== 'string') return '';
      const trimmed = rawUrl.trim();
      if (!trimmed) return '';
      if (/[\x00-\x20\x7f]/.test(trimmed)) return '';

      if (/^data:/i.test(trimmed)) {
        return /^data:image\/(?:webp|png|jpeg|jpg|gif);base64,[A-Za-z0-9+/=_-]+$/i.test(trimmed)
          ? trimmed
          : '';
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

function isAllowedImageUrl(rawUrl, options = {}) {
  return Boolean(sanitizeImageUrl(rawUrl, options));
}

if (typeof globalThis !== 'undefined') {
  globalThis.sanitizeImageUrl = sanitizeImageUrl;
  globalThis.isAllowedImageUrl = isAllowedImageUrl;
  globalThis.isValidEntityId = isValidEntityId;
}

function getCardImages(card, options = {}) {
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
}

class QuizDatabase {
  constructor() {
    this.db = null;
    this.initPromise = null;
    this._subjectCache = null;
    this.revision = 1;
    this._integrityVersion = 2;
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
      };

      request.onsuccess = async (event) => {
        this.db = event.target.result;
        await this._migrateIfNeeded();
        await this._checkAndSeedDefaultData();
        resolve(this.db);
      };

      request.onerror = (event) => {
        console.error('IndexedDB error:', event.target.error);
        reject(event.target.error);
      };
    });

    return this.initPromise;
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
      }
    } else {
      // Ensure data integrity on existing decks (self-healing, version-gated)
      await this.ensureDataIntegrity();
    }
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
    }
    return subject;
  }

  async getAllSubjects() {
    if (this._memCache && this._memCache.revision === this.revision && this._memCache.subjects) {
      return this._memCache.subjects.slice();
    }
    await this.init();
    const tx = this._tx('subjects', 'readonly');
    const store = tx.objectStore('subjects');
    let subjects = await this._promisify(store.getAll());
    if (!Array.isArray(subjects) || subjects.length === 0) {
      const def = await this.ensureDefaultSubject();
      subjects = [def];
    }
    subjects.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999) || (a.createdAt || 0) - (b.createdAt || 0));
    if (!this._memCache) this._memCache = { revision: this.revision };
    if (this._memCache.revision !== this.revision) {
      this._memCache.cards = null;
      this._memCache.decks = null;
      this._memCache.revision = this.revision;
    }
    this._memCache.subjects = subjects;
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
    const targetSubject = await this.getSubject(targetSubjectId);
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
    const tx = this._tx('decks', 'readonly');
    const store = tx.objectStore('decks');
    if (store.indexNames.contains('subjectId')) {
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

  async getSubjectSummaries() {
    await this.init();
    if (this._subjectCache && this._subjectCache.revision === this.revision && (Date.now() - this._subjectCache.timestamp < 10000)) {
      return this._subjectCache.data;
    }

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

    this._subjectCache = {
      timestamp: Date.now(),
      revision: this.revision,
      data: summaries
    };
    return summaries;
  }

  // --- DECKS ---
  async getAllDecks() {
    if (this._memCache && this._memCache.revision === this.revision && this._memCache.decks) {
      return this._memCache.decks.slice();
    }
    await this.init();
    const tx = this._tx('decks', 'readonly');
    const store = tx.objectStore('decks');
    const decks = await this._promisify(store.getAll());
    if (!this._memCache) this._memCache = { revision: this.revision };
    if (this._memCache.revision !== this.revision) {
      this._memCache.cards = null;
      this._memCache.subjects = null;
      this._memCache.revision = this.revision;
    }
    this._memCache.decks = decks;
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
    // Delete deck
    const tx = this._tx(['decks', 'cards'], 'readwrite');
    const deckStore = tx.objectStore('decks');
    const cardStore = tx.objectStore('cards');

    await this._promisify(deckStore.delete(id));

    // Delete associated cards
    const cardIndex = cardStore.index('deckId');
    const cards = await this._promisify(cardIndex.getAll(id));
    for (const card of cards) {
      cardStore.delete(card.id);
    }

    this.revision = (this.revision || 1) + 1;
    this.invalidateSubjectCache();
    return new Promise((resolve) => {
      tx.oncomplete = () => resolve(true);
    });
  }

  // --- CARDS ---
  async getAllCards() {
    if (this._memCache && this._memCache.revision === this.revision && this._memCache.cards) {
      return this._memCache.cards.slice();
    }
    await this.init();
    const tx = this._tx('cards', 'readonly');
    const store = tx.objectStore('cards');
    const cards = await this._promisify(store.getAll());
    if (!this._memCache) this._memCache = { revision: this.revision };
    if (this._memCache.revision !== this.revision) {
      this._memCache.decks = null;
      this._memCache.subjects = null;
      this._memCache.revision = this.revision;
    }
    this._memCache.cards = cards;
    return cards.slice();
  }

  async getCard(id) {
    await this.init();
    const tx = this._tx('cards', 'readonly');
    const store = tx.objectStore('cards');
    return this._promisify(store.get(id));
  }

  async getCardsByDeck(deckId) {
    await this.init();
    const tx = this._tx('cards', 'readonly');
    const store = tx.objectStore('cards');
    const index = store.index('deckId');
    return this._promisify(index.getAll(deckId));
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

  _syncCardImages(card) {
    if (!card || typeof card !== 'object') return card;
    const imgs = getCardImages(card, { allowBlob: false });
    card.images = imgs;
    card.image = imgs[0] || '';
    if (Array.isArray(card.rawOptions)) {
      card.rawOptions.forEach((opt) => {
        if (opt && typeof opt === 'object' && opt.image !== undefined) {
          const safeOptImg = sanitizeImageUrl(opt.image, { allowBlob: false });
          if (safeOptImg) opt.image = safeOptImg;
          else delete opt.image;
        }
      });
    }
    if (Array.isArray(card.options)) {
      card.options.forEach((opt) => {
        if (opt && typeof opt === 'object' && opt.image !== undefined) {
          const safeOptImg = sanitizeImageUrl(opt.image, { allowBlob: false });
          if (safeOptImg) opt.image = safeOptImg;
          else delete opt.image;
        }
      });
    }
    return card;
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

    const tx = this._tx('cards', 'readwrite');
    const store = tx.objectStore('cards');
    await this._promisify(store.put(card));

    const prevRev = this.revision || 1;
    this.revision = prevRev + 1;
    this._subjectCache = null;

    if (this._memCache && this._memCache.revision === prevRev) {
      if (Array.isArray(this._memCache.cards)) {
        const idx = this._memCache.cards.findIndex(c => c.id === card.id);
        const snapshot = { ...card };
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

    const tx = this._tx('cards', 'readwrite');
    const store = tx.objectStore('cards');
    for (const card of cards) {
      store.put(card);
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
        const snapshot = { ...c };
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

    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(cards);
      tx.onerror = () => reject(tx.error);
    });
  }

  async deleteCard(id) {
    await this.init();
    const tx = this._tx('cards', 'readwrite');
    const store = tx.objectStore('cards');
    const res = await this._promisify(store.delete(id));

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
    return res;
  }

  // --- DUE & WEAK QUERIES (7 STUDY MODES) ---
  async getDueCards(deckId = null, subjectId = null) {
    let all;
    if (deckId) {
      all = await this.getCardsByDeck(deckId);
    } else if (subjectId) {
      all = await this.getCardsBySubject(subjectId);
    } else {
      all = await this.getAllCards();
    }
    const now = Date.now();
    return all.filter(c => !c.srs?.dueDate || c.srs.dueDate <= now);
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

    // Sort by weighted mistake severity:
    // More incorrects + higher error ratio + recency bonus
    mistakes.sort((a, b) => {
      const aWeight = (a.stats.incorrectCount * 3) - a.stats.correctCount + (a.stats.lastReviewed ? (a.stats.lastReviewed / 1e11) : 0);
      const bWeight = (b.stats.incorrectCount * 3) - b.stats.correctCount + (b.stats.lastReviewed ? (b.stats.lastReviewed / 1e11) : 0);
      return bWeight - aWeight;
    });

    return mistakes.slice(0, limit);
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

    // Pick cards from weakest topics first
    for (const top of topics) {
      const topicList = cardsByTopic.get(top.topic) || [];
      const topicCards = topicList.filter(c => !addedIds.has(c.id));

      // In each topic, prioritize hard questions or mistaken questions
      topicCards.sort((a, b) => {
        const aScore = (a.stats?.incorrectCount || 0) + (a.difficulty === 'hard' ? 2 : a.difficulty === 'medium' ? 1 : 0);
        const bScore = (b.stats?.incorrectCount || 0) + (b.difficulty === 'hard' ? 2 : b.difficulty === 'medium' ? 1 : 0);
        return bScore - aScore;
      });

      for (const card of topicCards) {
        sprintCards.push(card);
        addedIds.add(card.id);
        if (sprintCards.length >= count) break;
      }

      if (sprintCards.length >= count) break;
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

    if (updated.question !== undefined) card.question = updated.question;
    if (updated.images !== undefined) {
      const imgs = Array.isArray(updated.images)
        ? updated.images.map((s) => sanitizeImageUrl(s, { allowBlob: false })).filter(Boolean)
        : [];
      card.images = imgs;
      card.image = imgs[0] || '';
    } else if (updated.image !== undefined) {
      const single = sanitizeImageUrl(updated.image, { allowBlob: false });
      card.images = single ? [single] : [];
      card.image = single;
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
    try {
      await this.init();
      const logs = await this.getRecentLogs(2000);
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
      const now = new Date();
      for (let i = days - 1; i >= 0; i--) {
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
      for (let i = days - 1; i >= 0; i--) {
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
    await this._promisify(store.add(entry));
    const prevRev = this.revision || 1;
    this.revision = prevRev + 1;
    if (this._memCache && this._memCache.revision === prevRev) {
      this._memCache.revision = this.revision;
    }
    await this.updateStreak();
    return entry;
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
  async updateStreak() {
    const todayStr = new Date().toISOString().slice(0, 10);
    const streakData = await this.getMeta('streak', {
      count: 0,
      lastDate: null,
      history: []
    });

    if (streakData.lastDate === todayStr) {
      // Already counted today
      return streakData;
    }

    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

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
      const decks = await this.getAllDecks();
      const cards = await this.getAllCards();
      const existingSnapshots = await this.getMeta('db_snapshots', []);
      
      const newSnapshot = {
        id: 'snap_' + Date.now(),
        timestamp: Date.now(),
        label,
        decksCount: decks.length,
        cardsCount: cards.length,
        decks,
        cards
      };

      const updated = [newSnapshot, ...(Array.isArray(existingSnapshots) ? existingSnapshots : [])].slice(0, 5); // Keep last 5 snapshots
      await this.setMeta('db_snapshots', updated);
      return newSnapshot;
    } catch (e) {
      console.warn('Could not create DB snapshot:', e);
      return null;
    }
  }

  async getSnapshots() {
    return this.getMeta('db_snapshots', []);
  }

  async restoreSnapshot(index = 0) {
    const snapshots = await this.getSnapshots();
    if (!snapshots || snapshots.length <= index) {
      throw new Error('Không tìm thấy bản sao lưu snapshot phù hợp.');
    }
    const snap = snapshots[index];
    return this.importAll({ decks: snap.decks, cards: snap.cards }, 'replace');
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
      console.warn('[DB] Bỏ qua bước làm sạch citation tự động:', citeCleanErr);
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

  async exportAll() {
    const subjects = await this.getAllSubjects();
    const decks = await this.getAllDecks();
    const cards = await this.getAllCards();
    const normalizedCards = cards.map((c) => {
      const imgs = getCardImages(c);
      return { ...c, images: imgs, image: imgs[0] || '' };
    });
    const streak = await this.getMeta('streak', { count: 0, lastDate: null, history: [] });
    const settings = {
      theme: await this.getMeta('theme', 'dark'),
      soundEnabled: await this.getMeta('soundEnabled', true),
      dailyGoal: await this.getMeta('dailyGoal', 20)
    };

    return {
      version: '2.0',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      appName: 'TinhMinhLaKey',
      subjects,
      decks,
      cards: normalizedCards,
      streak,
      settings
    };
  }

  async importAll(data, mode = 'merge') {
    if (!data || !Array.isArray(data.decks) || !Array.isArray(data.cards)) {
      throw new Error('File JSON không đúng cấu trúc backup của TinhMinhLaKey.');
    }

    if (mode === 'replace') {
      // Clear current data
      const stores = ['decks', 'cards', 'logs'];
      if (this.db.objectStoreNames.contains('subjects')) stores.push('subjects');
      const tx = this._tx(stores, 'readwrite');
      tx.objectStore('decks').clear();
      tx.objectStore('cards').clear();
      tx.objectStore('logs').clear();
      if (tx.objectStoreNames.contains('subjects')) {
        tx.objectStore('subjects').clear();
      }
      await new Promise((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    }

    const subjectIdMap = new Map();
    const deckIdMap = new Map();
    const resolvedDeckSubjectMap = new Map();
    const usedSubjIds = new Set(['subj_unassigned']);
    const usedDeckIds = new Set();
    const usedCardIds = new Set();

    const remapEntityId = (map, usedSet, prefix, rawId, fallbackSeed) => {
      if (isValidEntityId(rawId)) {
        usedSet.add(rawId);
        return rawId;
      }
      const hasRawKey = rawId !== null && rawId !== undefined && String(rawId) !== '';
      if (hasRawKey) {
        const key = String(rawId);
        if (map.has(key)) return map.get(key);
        const safe = deterministicSafeEntityId(prefix, key, usedSet);
        map.set(key, safe);
        return safe;
      }
      return deterministicSafeEntityId(prefix, fallbackSeed, usedSet);
    };

    // Save subjects (validating & deterministically remapping unsafe IDs)
    const subjectsToImport = Array.isArray(data.subjects) ? data.subjects : [];
    if (subjectsToImport.length > 0) {
      for (let i = 0; i < subjectsToImport.length; i++) {
        const rawSubj = subjectsToImport[i];
        if (!rawSubj || typeof rawSubj !== 'object') continue;
        const safeSubjId = remapEntityId(subjectIdMap, usedSubjIds, 'subj', rawSubj.id, `subj_idx_${i}`);
        await this.saveSubject({ ...rawSubj, id: safeSubjId });
      }
    } else {
      await this.ensureDefaultSubject();
    }

    // Save decks (validating deck.id and rewriting deck.subjectId foreign keys)
    const decksToImport = [];
    let needsDefaultSubject = false;
    for (let i = 0; i < data.decks.length; i++) {
      const rawDeck = data.decks[i];
      if (!rawDeck || typeof rawDeck !== 'object') continue;
      const safeDeckId = remapEntityId(deckIdMap, usedDeckIds, 'deck', rawDeck.id, `deck_idx_${i}`);
      let safeSubjectId = 'subj_unassigned';
      if (rawDeck.subjectId !== null && rawDeck.subjectId !== undefined && String(rawDeck.subjectId) !== '') {
        const rawSubjKey = String(rawDeck.subjectId);
        if (subjectIdMap.has(rawSubjKey)) {
          safeSubjectId = subjectIdMap.get(rawSubjKey);
        } else if (isValidEntityId(rawDeck.subjectId)) {
          safeSubjectId = rawDeck.subjectId;
        } else {
          needsDefaultSubject = true;
        }
      } else {
        needsDefaultSubject = true;
      }
      resolvedDeckSubjectMap.set(safeDeckId, safeSubjectId);
      const deckCopy = { ...rawDeck, id: safeDeckId, subjectId: safeSubjectId };
      decksToImport.push(deckCopy);
    }
    if (needsDefaultSubject && subjectsToImport.length > 0 && !subjectsToImport.some(s => s && s.id === 'subj_unassigned')) {
      await this.ensureDefaultSubject();
    }
    for (const deck of decksToImport) {
      await this.saveDeck(deck, { skipCardSync: true });
    }

    // Save cards (validating card.id, rewriting deckId/subjectId foreign keys, and sanitizing image URLs)
    const cardsToImport = [];
    for (let i = 0; i < data.cards.length; i++) {
      const rawCard = data.cards[i];
      if (!rawCard || typeof rawCard !== 'object') continue;
      let safeCardId;
      if (isValidEntityId(rawCard.id) && !usedCardIds.has(rawCard.id)) {
        usedCardIds.add(rawCard.id);
        safeCardId = rawCard.id;
      } else {
        const seed = (rawCard.id !== null && rawCard.id !== undefined && String(rawCard.id) !== '')
          ? String(rawCard.id)
          : `card_idx_${i}`;
        safeCardId = deterministicSafeEntityId('card', seed, usedCardIds);
      }

      let safeDeckId = '';
      if (rawCard.deckId !== null && rawCard.deckId !== undefined && String(rawCard.deckId) !== '') {
        const rawDeckKey = String(rawCard.deckId);
        if (deckIdMap.has(rawDeckKey)) {
          safeDeckId = deckIdMap.get(rawDeckKey);
        } else if (isValidEntityId(rawCard.deckId)) {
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
        } else if (isValidEntityId(rawCard.subjectId)) {
          safeSubjectId = rawCard.subjectId;
        }
      }
      if (!safeSubjectId) {
        safeSubjectId = (safeDeckId && resolvedDeckSubjectMap.get(safeDeckId)) || 'subj_unassigned';
      }

      const cardCopy = {
        ...rawCard,
        id: safeCardId,
        deckId: safeDeckId,
        subjectId: safeSubjectId
      };
      if (Array.isArray(rawCard.rawOptions)) {
        cardCopy.rawOptions = rawCard.rawOptions.map(o => (o && typeof o === 'object' ? { ...o } : o));
      }
      if (Array.isArray(rawCard.options)) {
        cardCopy.options = rawCard.options.map(o => (o && typeof o === 'object' ? { ...o } : o));
      }
      this._syncCardImages(cardCopy);
      cardsToImport.push(cardCopy);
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
  window.db = db;
  window.getCardImages = getCardImages;
  window.sanitizeImageUrl = sanitizeImageUrl;
  window.isAllowedImageUrl = isAllowedImageUrl;
  window.isValidEntityId = isValidEntityId;
}
if (typeof global !== 'undefined') {
  global.getCardImages = getCardImages;
  global.sanitizeImageUrl = sanitizeImageUrl;
  global.isAllowedImageUrl = isAllowedImageUrl;
  global.isValidEntityId = isValidEntityId;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { QuizDatabase, db, getCardImages, sanitizeImageUrl, isAllowedImageUrl, isValidEntityId };
}
