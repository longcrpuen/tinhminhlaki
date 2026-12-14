/**
 * Database Migration & Seeding Mixin
 */
(function (root) {
  'use strict';

  const methods = {
    async _migrateLegacyQuizDBIfNeeded(newDb) {
      const legacyDbName = this.constructor?.LEGACY_DB_NAME || globalThis.QuizDatabase?.LEGACY_DB_NAME;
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
        const req = indexedDB.open(legacyDbName);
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
              const exists = dbs.some((info) => info && info.name === legacyDbName);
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
        await writeMetaKey(newDb, 'lifetime_log_stats', null);
        await writeMetaKey(newDb, SENTINEL_KEY, result);
        return result;
      } catch (err) {
        console.warn(`[DB] Legacy ${legacyDbName} migration failed:`, err);
        return { status: 'error', error: err?.message || String(err) };
      } finally {
        try {
          if (legacyDb && typeof legacyDb.close === 'function') {
            legacyDb.close();
          }
        } catch (_) {}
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
  
    async deleteLegacyDatabases() {
      const legacyDbName = this.constructor?.LEGACY_DB_NAME || globalThis.QuizDatabase?.LEGACY_DB_NAME;
      const legacyLofiDbName = this.constructor?.LEGACY_QUIZ_LOFI_DB_NAME || globalThis.QuizDatabase?.LEGACY_QUIZ_LOFI_DB_NAME;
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
  
      const targets = [legacyDbName, legacyLofiDbName];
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
