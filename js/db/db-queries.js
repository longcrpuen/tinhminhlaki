/**
 * Database Study Queries, Logs & Meta Mixin
 */
(function (root) {
  'use strict';

  const methods = {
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
  
      const isHidden = (c) => (typeof SRS !== 'undefined' && typeof SRS.isCardHiddenFromDue === 'function')
        ? SRS.isCardHiddenFromDue(c.srs, now)
        : Boolean(c.srs?.suspended) || (Number.isFinite(c.srs?.buriedUntil) && c.srs.buriedUntil > now);

      for (let i = 0; i < all.length; i++) {
        const c = all[i];
        if (isHidden(c)) continue;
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
    },
  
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
  
      // Filter cards that have been answered incorrectly at least once (excluding suspended)
      const mistakes = all.filter(c => !c.srs?.suspended && c.stats && c.stats.incorrectCount > 0);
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
    },
  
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
    },
  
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
    },
  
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
      all = (all || []).filter(c => !c.srs?.suspended);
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
    },
  
    async getWeakCards(deckId = null, maxAccuracy = 0.6) {
      return this.getMistakeCards(deckId);
    },
  
    _formatLocalDateKey(input) {
      const d = input instanceof Date ? input : new Date(input);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    },
  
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
    },
  
    /**
     * Tính toán tỉ lệ % đúng và tiến độ theo từng chủ đề
     */
    async getTopicPerformance() {
      return this.getAllTopics();
    },
  
    // --- LOGS & STATS ---
    _withLogStatsLock(fn) {
      const prev = this._logStatsQueue || Promise.resolve();
      const next = prev.then(fn, fn);
      this._logStatsQueue = next.catch(() => {});
      return next;
    },

    _isValidLifetimeLogStats(val) {
      return Boolean(
        val &&
        typeof val === 'object' &&
        typeof val.totalReviews === 'number' &&
        typeof val.correctReviews === 'number' &&
        Number.isFinite(val.totalReviews) &&
        Number.isFinite(val.correctReviews) &&
        val.totalReviews >= 0 &&
        val.correctReviews >= 0 &&
        val.correctReviews <= val.totalReviews
      );
    },

    async _invalidateLifetimeLogStats() {
      return this._withLogStatsLock(async () => {
        try {
          await this.setMeta('lifetime_log_stats', null);
        } catch (_) {}
      });
    },

    async logReview(logData) {
      const entry = await this._withLogStatsLock(async () => {
        await this.init();
        const hasMeta = Boolean(this.db?.objectStoreNames?.contains?.('meta'));
        const tx = this._tx(hasMeta ? ['logs', 'meta'] : 'logs', 'readwrite');
        const store = tx.objectStore('logs');
        const metaStore = hasMeta ? tx.objectStore('meta') : null;
        const item = {
          ...logData,
          timestamp: Date.now()
        };

        if (tx && 'oncomplete' in tx) {
          await new Promise((resolve, reject) => {
            let settled = false;
            const fail = (err) => {
              if (settled) return;
              settled = true;
              reject(err || tx.error || new Error('logReview transaction failed'));
            };
            tx.oncomplete = () => { if (!settled) { settled = true; resolve(); } };
            tx.onerror = (e) => fail(tx.error || e?.target?.error);
            tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('logReview transaction aborted'));
            try {
              const addReq = store.add(item);
              addReq.onsuccess = (e) => {
                const insertedId = e?.target?.result ?? addReq.result;
                if (insertedId !== undefined && insertedId !== null) {
                  item.id = insertedId;
                }
                if (metaStore) {
                  const metaReq = metaStore.get('lifetime_log_stats');
                  metaReq.onsuccess = () => {
                    const cur = metaReq.result ? metaReq.result.value : null;
                    if (this._isValidLifetimeLogStats(cur)) {
                      metaStore.put({
                        key: 'lifetime_log_stats',
                        value: {
                          totalReviews: cur.totalReviews + 1,
                          correctReviews: cur.correctReviews + (item.isCorrect ? 1 : 0),
                          version: 1
                        }
                      });
                    }
                  };
                }
              };
              addReq.onerror = (e) => fail(addReq.error || e?.target?.error);
            } catch (err) {
              try { if (typeof tx.abort === 'function') tx.abort(); } catch (_) {}
              fail(err);
            }
          });
        } else {
          const insertedId = await this._promisify(store.add(item));
          if (insertedId !== undefined && insertedId !== null) {
            item.id = insertedId;
          }
          if (metaStore) {
            const metaRow = await this._promisify(metaStore.get('lifetime_log_stats'));
            const cur = metaRow ? metaRow.value : null;
            if (this._isValidLifetimeLogStats(cur)) {
              await this._promisify(metaStore.put({
                key: 'lifetime_log_stats',
                value: {
                  totalReviews: cur.totalReviews + 1,
                  correctReviews: cur.correctReviews + (item.isCorrect ? 1 : 0),
                  version: 1
                }
              }));
            }
          }
        }

        const prevRev = this.revision || 1;
        this.revision = prevRev + 1;
        if (this._memCache && this._memCache.revision === prevRev) {
          this._memCache.revision = this.revision;
        }
        return item;
      });
      await this.updateStreak();
      return entry;
    },

    async deleteLog(logId) {
      if (logId === undefined || logId === null) return false;
      return this._withLogStatsLock(async () => {
        await this.init();
        const hasMeta = Boolean(this.db?.objectStoreNames?.contains?.('meta'));
        const tx = this._tx(hasMeta ? ['logs', 'meta'] : 'logs', 'readwrite');
        const store = tx.objectStore('logs');
        const metaStore = hasMeta ? tx.objectStore('meta') : null;

        if (tx && 'oncomplete' in tx) {
          await new Promise((resolve, reject) => {
            let settled = false;
            const fail = (err) => {
              if (settled) return;
              settled = true;
              reject(err || tx.error || new Error('deleteLog transaction failed'));
            };
            tx.oncomplete = () => { if (!settled) { settled = true; resolve(); } };
            tx.onerror = (e) => fail(tx.error || e?.target?.error);
            tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('deleteLog transaction aborted'));
            try {
              const getReq = store.get(logId);
              getReq.onsuccess = () => {
                const existing = getReq.result;
                const delReq = store.delete(logId);
                delReq.onerror = (e) => fail(delReq.error || e?.target?.error);
                if (existing && metaStore) {
                  const metaReq = metaStore.get('lifetime_log_stats');
                  metaReq.onsuccess = () => {
                    const cur = metaReq.result ? metaReq.result.value : null;
                    if (this._isValidLifetimeLogStats(cur)) {
                      const nextTotal = Math.max(0, cur.totalReviews - 1);
                      const nextCorrect = Math.min(nextTotal, Math.max(0, cur.correctReviews - (existing.isCorrect ? 1 : 0)));
                      metaStore.put({
                        key: 'lifetime_log_stats',
                        value: {
                          totalReviews: nextTotal,
                          correctReviews: nextCorrect,
                          version: 1
                        }
                      });
                    }
                  };
                }
              };
              getReq.onerror = (e) => fail(getReq.error || e?.target?.error);
            } catch (err) {
              try { if (typeof tx.abort === 'function') tx.abort(); } catch (_) {}
              fail(err);
            }
          });
        } else {
          const existing = await this._promisify(store.get(logId));
          await this._promisify(store.delete(logId));
          if (existing && metaStore) {
            const metaRow = await this._promisify(metaStore.get('lifetime_log_stats'));
            const cur = metaRow ? metaRow.value : null;
            if (this._isValidLifetimeLogStats(cur)) {
              const nextTotal = Math.max(0, cur.totalReviews - 1);
              const nextCorrect = Math.min(nextTotal, Math.max(0, cur.correctReviews - (existing.isCorrect ? 1 : 0)));
              await this._promisify(metaStore.put({
                key: 'lifetime_log_stats',
                value: {
                  totalReviews: nextTotal,
                  correctReviews: nextCorrect,
                  version: 1
                }
              }));
            }
          }
        }

        const prevRev = this.revision || 1;
        this.revision = prevRev + 1;
        if (this._memCache && this._memCache.revision === prevRev) {
          this._memCache.revision = this.revision;
        }
        return true;
      });
    },
  
    async getLogsSince(startTimestamp = 0, options = null) {
      try {
        await this.init();
        const startTs = Number.isFinite(Number(startTimestamp)) ? Number(startTimestamp) : 0;
        const projectStats = Boolean(options && options.statsProjection);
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
                results.push(projectStats ? {
                  timestamp: val.timestamp,
                  isCorrect: val.isCorrect,
                  cardId: val.cardId,
                  rating: val.rating,
                  prevState: val.prevState,
                  cramMode: val.cramMode,
                  mode: val.mode
                } : val);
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
    },
  
    async getAllLogStats() {
      return this._withLogStatsLock(async () => {
        try {
          await this.init();
          const hasMeta = Boolean(this.db?.objectStoreNames?.contains?.('meta'));
          if (hasMeta) {
            const cached = await this.getMeta('lifetime_log_stats', null);
            if (this._isValidLifetimeLogStats(cached)) {
              return { totalReviews: cached.totalReviews, correctReviews: cached.correctReviews };
            }
          }

          const tx = hasMeta ? this._tx(['logs', 'meta'], 'readwrite') : this._tx('logs');
          const store = tx.objectStore('logs');
          const metaStore = hasMeta ? tx.objectStore('meta') : null;
          return await new Promise((resolve, reject) => {
            const stats = { totalReviews: 0, correctReviews: 0 };
            const waitsForCommit = 'oncomplete' in tx;
            const rejectTransaction = (event) => {
              reject(tx.error || event?.target?.error || new Error('Log statistics transaction aborted'));
            };
            tx.oncomplete = () => resolve(stats);
            tx.onerror = rejectTransaction;
            tx.onabort = rejectTransaction;

            const scan = () => {
              const cursorReq = store.openCursor();
              cursorReq.onerror = rejectTransaction;
              cursorReq.onsuccess = () => {
                const cursor = cursorReq.result;
                if (cursor) {
                  stats.totalReviews++;
                  if (cursor.value?.isCorrect) stats.correctReviews++;
                  cursor.continue();
                  return;
                }
                if (metaStore) {
                  metaStore.put({
                    key: 'lifetime_log_stats',
                    value: { ...stats, version: 1 }
                  });
                }
                if (!waitsForCommit) resolve(stats);
              };
            };
            if (!metaStore) {
              scan();
              return;
            }
            // Another tab may have initialized the cache before this writer began.
            const metaReq = metaStore.get('lifetime_log_stats');
            metaReq.onsuccess = () => {
              const cached = metaReq.result?.value;
              if (this._isValidLifetimeLogStats(cached)) {
                stats.totalReviews = cached.totalReviews;
                stats.correctReviews = cached.correctReviews;
              } else {
                scan();
              }
            };
          });
        } catch (err) {
          console.warn('[db.getAllLogStats] Lỗi đọc thống kê logs:', err);
          return { totalReviews: 0, correctReviews: 0 };
        }
      });
    },
  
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
    },
  
    // --- META & SETTINGS ---
    async getMeta(key, defaultValue = null) {
      await this.init();
      const tx = this._tx('meta', 'readonly');
      const store = tx.objectStore('meta');
      const result = await this._promisify(store.get(key));
      return result ? result.value : defaultValue;
    },
  
    async setMeta(key, value) {
      await this.init();
      const tx = this._tx('meta', 'readwrite');
      const store = tx.objectStore('meta');
      return this._promisify(store.put({ key, value }));
    },

    async updateMeta(key, update) {
      await this.init();
      const tx = this._tx('meta', 'readwrite');
      const store = tx.objectStore('meta');
      return new Promise((resolve, reject) => {
        let value;
        tx.oncomplete = () => resolve(value);
        tx.onabort = (event) => reject(tx.error || event?.target?.error || new Error('Meta update aborted'));
        tx.onerror = (event) => reject(tx.error || event?.target?.error || new Error('Meta update failed'));
        const request = store.get(key);
        request.onsuccess = () => {
          try {
            value = update(request.result?.value);
            store.put({ key, value });
          } catch (err) {
            tx.abort();
            reject(err);
          }
        };
      });
    },
  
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
    },

    // --- COMPLETED STUDY SESSION HISTORY (WAVE G5) ---
    _withStudyHistoryLock(fn) {
      const prev = this._studyHistoryQueue || Promise.resolve();
      const next = prev.then(fn, fn);
      this._studyHistoryQueue = next.catch(() => {});
      return next;
    },

    _normalizeStudySessionEntry(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const total = Math.floor(Number(raw.total));
      if (!Number.isFinite(total) || total < 1) return null;
      const correct = Math.max(0, Math.min(total, Math.floor(Number(raw.correct) || 0)));
      const accuracyPct = Math.max(0, Math.min(100, Math.round((correct / total) * 100)));
      const rawTs = Number(raw.ts);
      const ts = (Number.isFinite(rawTs) && rawTs > 0) ? Math.floor(rawTs) : Date.now();
      const durationSec = Math.max(0, Math.round(Number(raw.durationSec) || 0));
      const allowedModes = new Set(['srs', 'cram', 'sprint', 'topic', 'mistakes', 'flashcard', 'exam', 'bank']);
      const modeRaw = typeof raw.mode === 'string' ? raw.mode.trim().toLowerCase() : '';
      const mode = allowedModes.has(modeRaw) ? modeRaw : 'srs';
      const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
      const id = rawId || `sess_${ts}_${Math.random().toString(36).slice(2, 7)}`;
      const rawDeckId = (raw.deckId !== null && raw.deckId !== undefined) ? String(raw.deckId).trim() : '';
      const deckId = (rawDeckId && rawDeckId !== 'all') ? rawDeckId : null;
      const deckName = String(raw.deckName ?? '').trim();
      const rawSubjId = (raw.subjectId !== null && raw.subjectId !== undefined) ? String(raw.subjectId).trim() : '';
      const subjectId = (rawSubjId && rawSubjId !== 'all') ? rawSubjId : null;
      const subjectName = String(raw.subjectName ?? '').trim();
      return {
        id,
        ts,
        mode,
        deckId,
        deckName,
        subjectId,
        subjectName,
        correct,
        total,
        accuracyPct,
        durationSec
      };
    },

    _mergeStudyHistoryLists(primaryList = [], secondaryList = [], limit = 100) {
      const cap = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 100;
      const seenIds = new Set();
      const seenComposite = new Set();
      const merged = [];
      const primary = Array.isArray(primaryList) ? primaryList : [];
      const secondary = Array.isArray(secondaryList) ? secondaryList : [];
      // Match overlapping backups while retaining distinct IDs recorded in the same millisecond.
      for (const [index, raw] of [...primary, ...secondary].entries()) {
        const entry = this._normalizeStudySessionEntry(raw);
        if (!entry) continue;
        const compKey = `${entry.ts}|${entry.mode}|${entry.deckId || ''}`;
        const isPrimary = index < primary.length;
        if (seenIds.has(entry.id) || (!isPrimary && seenComposite.has(compKey))) continue;
        seenIds.add(entry.id);
        if (isPrimary) seenComposite.add(compKey);
        merged.push(entry);
      }
      merged.sort((a, b) => (b.ts - a.ts) || b.id.localeCompare(a.id));
      return merged.slice(0, cap);
    },

    _mergeExamHistoryLists(existingList = [], incomingList = [], limit = 50) {
      const cap = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 50) : 50;
      const seenIds = new Set();
      const seenComposite = new Set();
      const merged = [];
      const existing = Array.isArray(existingList) ? existingList : [];
      const incoming = Array.isArray(incomingList) ? incomingList : [];
      for (const [index, item] of [...existing, ...incoming].entries()) {
        if (!item || typeof item !== 'object') continue;
        const id = typeof item.id === 'string' ? item.id.trim() : '';
        const ts = Number(item.timestamp) || 0;
        const compKey = `${ts}|${item.deckId || ''}|${item.total || 0}|${item.correct || 0}`;
        const isExisting = index < existing.length;
        if ((id && seenIds.has(id)) || (!isExisting && seenComposite.has(compKey))) continue;
        if (id) seenIds.add(id);
        if (isExisting) seenComposite.add(compKey);
        merged.push(item);
      }
      merged.sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
      return merged.length > cap ? merged.slice(-cap) : merged;
    },

    _prepareImportedHistory(rawList, existingList, deckIdMap, subjectIdMap, kind) {
      if (!Array.isArray(rawList)) return null;
      const remapId = (map, val) => {
        if (val === null || val === undefined || val === '') return val;
        const key = String(val);
        return (map && map.has(key)) ? map.get(key) : val;
      };
      const remapped = rawList
        .filter(item => item && typeof item === 'object')
        .map(item => ({
          ...item,
          deckId: remapId(deckIdMap, item.deckId),
          subjectId: remapId(subjectIdMap, item.subjectId)
        }));
      return kind === 'exam'
        ? this._mergeExamHistoryLists(existingList, remapped, 50)
        : this._mergeStudyHistoryLists(remapped, existingList, 100);
    },

    async getStudyHistory(limit = 100) {
      try {
        const raw = await this.getMeta('study_history', []);
        const cap = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 100;
        return this._mergeStudyHistoryLists(raw, [], cap);
      } catch (err) {
        console.warn('[db.getStudyHistory] Could not read study_history:', err);
        return [];
      }
    },

    async recordStudySession(entry) {
      const normalized = this._normalizeStudySessionEntry(entry);
      if (!normalized) return null;

      try {
        if (normalized.deckId && (!normalized.deckName || !normalized.subjectId) && typeof this.getDeck === 'function') {
          const deck = await this.getDeck(normalized.deckId);
          if (deck) {
            if (!normalized.deckName && deck.name) normalized.deckName = String(deck.name).trim();
            if (!normalized.subjectId && deck.subjectId && deck.subjectId !== 'all') {
              normalized.subjectId = String(deck.subjectId).trim();
            }
          }
        }
        if (normalized.subjectId && !normalized.subjectName && typeof this.getSubject === 'function') {
          const subj = await this.getSubject(normalized.subjectId);
          if (subj && subj.name) normalized.subjectName = String(subj.name).trim();
        }
      } catch (_) {}

      if (!normalized.deckName) {
        normalized.deckName = normalized.subjectName || 'Tất cả bộ thẻ';
      }

      return this._withStudyHistoryLock(async () => {
        await this.updateMeta('study_history', (raw) => this._mergeStudyHistoryLists([
          normalized,
          ...(Array.isArray(raw) ? raw : [])
        ]));
        return normalized;
      });
    }
  };

  const registry = root.__TinhMinhDbMixins || (root.__TinhMinhDbMixins = {});
  registry.queries = methods;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = methods;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this)));
