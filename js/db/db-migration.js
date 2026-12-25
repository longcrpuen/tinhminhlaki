/**
 * Database Migration & Seeding Mixin
 */
(function (root) {
  'use strict';

  const QUIZ_MIGRATION_KEY = 'legacy_db_migrated_v1';
  const LOFI_MIGRATION_KEY = 'tinhminh_lofi_db_migrated';
  const QUIZ_STORES = ['subjects', 'decks', 'cards', 'logs', 'meta', 'media'];

  function countRequest(store) {
    return typeof store.count === 'function' ? store.count() : store.getAllKeys();
  }

  function recordCount(result) {
    return typeof result === 'number' ? result : result.length;
  }

  function withStoreCounts(tx, names, callback) {
    const counts = {};
    let remaining = names.length;
    if (!remaining) callback(counts);
    for (const name of names) {
      const request = countRequest(tx.objectStore(name));
      request.onsuccess = () => {
        counts[name] = recordCount(request.result);
        if (--remaining === 0) callback(counts);
      };
    }
  }

  const methods = {
    async _migrateLegacyQuizDBIfNeeded(newDb) {
      if (!newDb?.objectStoreNames || typeof newDb.transaction !== 'function' || typeof indexedDB === 'undefined') {
        return { status: 'unsupported' };
      }
      const legacyDbName = this.constructor.LEGACY_DB_NAME;
      const stores = QUIZ_STORES.filter(name => newDb.objectStoreNames.contains(name));
      const dataStores = stores.filter(name => name !== 'meta');
      const metaRead = newDb.transaction('meta', 'readonly').objectStore('meta');
      const sentinel = await this._promisify(metaRead.get(QUIZ_MIGRATION_KEY));
      if (sentinel?.value) return sentinel.value;

      const readTx = newDb.transaction(dataStores, 'readonly');
      const existingCounts = await Promise.all(
        dataStores.map(name => this._promisify(countRequest(readTx.objectStore(name))).then(recordCount))
      );
      let records = new Map();
      let initialStatus = 'skipped_non_empty';
      if (existingCounts.every(count => count === 0)) {
        records = await this._readLegacyQuizStores(legacyDbName);
        if (!records) {
          initialStatus = 'no_legacy_db';
          records = new Map();
        } else if ([...records].some(([name, rows]) => rows.length > 0 && !stores.includes(name))) {
          initialStatus = 'skipped_unsupported_stores';
        } else {
          initialStatus = [...records.values()].some(rows => rows.length > 0) ? 'migrated' : 'verified_empty';
        }
      }

      // Recheck the marker and destination under the same lock as the copy.
      // A failed transaction leaves neither a partial copy nor a completion marker.
      const tx = newDb.transaction(stores, 'readwrite');
      return new Promise((resolve, reject) => {
        let result;
        tx.oncomplete = () => resolve(result);
        tx.onerror = (event) => reject(event.target.error || tx.error || new Error('Legacy migration write failed'));
        tx.onabort = () => reject(tx.error || new Error('Legacy migration write aborted'));

        const meta = tx.objectStore('meta');
        const request = meta.get(QUIZ_MIGRATION_KEY);
        request.onsuccess = () => {
          if (request.result?.value) {
            result = request.result.value;
            return;
          }
          withStoreCounts(tx, dataStores, (counts) => {
            const status = Object.values(counts).some(count => count > 0) ? 'skipped_non_empty' : initialStatus;
            result = { status, migratedAt: Date.now() };
            if (status !== 'migrated') {
              meta.put({ key: QUIZ_MIGRATION_KEY, value: result });
              return;
            }

            const copiedStores = stores.filter(name => records.has(name));
            result.counts = Object.fromEntries(copiedStores.map(name => [name, records.get(name).length]));
            try {
              for (const name of copiedStores) {
                const store = tx.objectStore(name);
                for (const record of records.get(name)) store.put(record);
              }
            } catch (err) {
              tx.abort();
              reject(err);
              return;
            }
            withStoreCounts(tx, copiedStores, (written) => {
              const mismatch = copiedStores.find(name =>
                name === 'meta' ? written[name] < result.counts[name] : written[name] !== result.counts[name]
              );
              if (mismatch) {
                tx.abort();
                reject(new Error(`Legacy migration count mismatch for store "${mismatch}"`));
                return;
              }
              meta.put({ key: 'lifetime_log_stats', value: null });
              meta.put({ key: QUIZ_MIGRATION_KEY, value: result });
            });
          });
        };
      });
    },

    async _readLegacyQuizStores(legacyDbName) {
      if (typeof indexedDB.databases === 'function') {
        let databases;
        try { databases = await indexedDB.databases(); } catch (_) {}
        if (Array.isArray(databases) && !databases.some(info => info?.name === legacyDbName)) return null;
      }

      const legacyDb = await new Promise((resolve, reject) => {
        let created = false;
        const request = indexedDB.open(legacyDbName);
        request.onupgradeneeded = (event) => {
          created = true;
          event.target.transaction?.abort?.();
        };
        request.onsuccess = (event) => {
          const connection = event.target.result;
          if (created) connection.close?.();
          resolve(created ? null : connection);
        };
        request.onerror = (event) => {
          if (created) resolve(null);
          else reject(event.target.error || request.error || new Error('Legacy DB open failed'));
        };
      });
      if (!legacyDb) return null;

      try {
        const names = 'length' in legacyDb.objectStoreNames
          ? Array.from(legacyDb.objectStoreNames)
          : QUIZ_STORES.filter(name => legacyDb.objectStoreNames.contains(name));
        if (!names.length) return new Map();
        const tx = legacyDb.transaction(names, 'readonly');
        const rows = await Promise.all(names.map(name => this._promisify(tx.objectStore(name).getAll())));
        return new Map(names.map((name, index) => [name, rows[index]]));
      } finally {
        legacyDb.close?.();
      }
    },
  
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
    },
  
    async checkLegacyDbExists() {
      const legacyDbName = this.constructor?.LEGACY_DB_NAME || globalThis.QuizDatabase?.LEGACY_DB_NAME;
      const legacyLofiDbName = this.constructor?.LEGACY_QUIZ_LOFI_DB_NAME || globalThis.QuizDatabase?.LEGACY_QUIZ_LOFI_DB_NAME;
      if (typeof indexedDB === 'undefined') return false;
      if (typeof indexedDB.databases === 'function') {
        try {
          const dbs = await indexedDB.databases();
          if (Array.isArray(dbs)) {
            return dbs.some((info) => info && (info.name === legacyDbName || info.name === legacyLofiDbName));
          }
        } catch (_) {}
      }
      const [hasQuizLegacy, hasLofiLegacy] = await Promise.all([
        this._probeDbExistsWithoutCreating(legacyDbName),
        this._probeDbExistsWithoutCreating(legacyLofiDbName)
      ]);
      return Boolean(hasQuizLegacy || hasLofiLegacy);
    },
  
    async getDeletableLegacyDatabases() {
      if (typeof indexedDB === 'undefined' || typeof indexedDB.deleteDatabase !== 'function') return [];
      const quizMarker = await this.getMeta(QUIZ_MIGRATION_KEY, null);
      let audioMarker = null;
      // The audio player sets this only after committing and checking its own track copy.
      try { audioMarker = localStorage.getItem(LOFI_MIGRATION_KEY); } catch (_) {}
      const verified = [];
      if (quizMarker?.status === 'migrated' || quizMarker?.status === 'verified_empty') {
        verified.push(this.constructor.LEGACY_DB_NAME);
      }
      if (audioMarker === 'migrated') verified.push(this.constructor.LEGACY_QUIZ_LOFI_DB_NAME);
      const exists = await Promise.all(verified.map(name => this._probeDbExistsWithoutCreating(name)));
      return verified.filter((_, index) => exists[index]);
    },

    async deleteLegacyDatabases(confirmedNames = null) {
      if (typeof indexedDB === 'undefined' || typeof indexedDB.deleteDatabase !== 'function') {
        return {
          deleted: false,
          status: 'unsupported',
          error: 'Trình duyệt không hỗ trợ xóa IndexedDB.'
        };
      }
      const eligible = await this.getDeletableLegacyDatabases();
      const targets = confirmedNames ? eligible.filter(name => confirmedNames.includes(name)) : eligible;
      if (targets.length === 0) {
        const quizMarker = await this.getMeta(QUIZ_MIGRATION_KEY, null);
        return {
          deleted: false,
          status: quizMarker ? 'refused_unverified_migration' : 'refused_missing_sentinel',
          error: 'Chưa có cơ sở dữ liệu cũ nào đủ điều kiện dọn dẹp.'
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
    },
  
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
    },
  
    async _checkAndSeedDefaultData() {
      const pendingKey = this.constructor.SAMPLE_DECK_PENDING_KEY;
      const [decks, pending] = await Promise.all([
        this.getAllDecks(),
        this.getMeta(pendingKey, false)
      ]);
      if (!pending) {
        if (decks.length > 0) await this.ensureDataIntegrity();
        return;
      }

      let sample;
      if (decks.length === 0) {
        const data = await this._loadSampleData();
        const parsed = AIParser._normalizeJsonData(data);
        if (parsed.cards.length === 0) throw new Error('Sample deck contains no cards');
        const now = Date.now();
        const deck = {
          id: this.generateUniqueCardId('deck'),
          subjectId: 'subj_unassigned',
          name: parsed.deckName,
          description: parsed.description,
          createdAt: now,
          updatedAt: now
        };
        const cards = parsed.cards.map(card => this._syncCardImages({
          ...card,
          id: this.generateUniqueCardId(),
          deckId: deck.id,
          subjectId: deck.subjectId,
          createdAt: now,
          updatedAt: now,
          srs: { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: now, state: 'new' },
          stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null }
        }));
        sample = { deck, cards };
      }

      const tx = this._tx(['meta', 'decks', 'cards'], 'readwrite');
      const existingLibrary = await new Promise((resolve, reject) => {
        let hasData = false;
        tx.oncomplete = () => resolve(hasData);
        tx.onerror = (event) => reject(event.target.error || tx.error || new Error('Sample deck write failed'));
        tx.onabort = () => reject(tx.error || new Error('Sample deck write aborted'));
        const meta = tx.objectStore('meta');
        const marker = meta.get(pendingKey);
        marker.onsuccess = () => {
          withStoreCounts(tx, ['decks', 'cards'], (counts) => {
            hasData = counts.decks > 0 || counts.cards > 0;
            if (!marker.result?.value) return;
            if (!hasData && sample) {
              try {
                tx.objectStore('decks').put(sample.deck);
                const cards = tx.objectStore('cards');
                for (const card of sample.cards) cards.put(card);
              } catch (err) {
                tx.abort();
                reject(err);
                return;
              }
            }
            meta.delete(pendingKey);
          });
        };
      });
      this.invalidateSubjectCache();
      if (existingLibrary) await this.ensureDataIntegrity();
    },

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
    },
  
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
  };

  const registry = root.__TinhMinhDbMixins || (root.__TinhMinhDbMixins = {});
  registry.migration = methods;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = methods;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this)));
