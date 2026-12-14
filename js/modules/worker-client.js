// @ts-check
/**
 * @typedef {Object} WorkerCallbackEntry
 * @property {(value: any) => void} resolve
 * @property {(reason?: any) => void} reject
 * @property {ReturnType<typeof setTimeout> | null} timer
 */

export const workerClientModule = {
  /** @type {Worker | null} */
  _worker: null,
  _workerReqId: 0,
  /** @type {Map<number, WorkerCallbackEntry>} */
  _workerCallbacks: new Map(),
  _workerFailCount: 0,
  _workerDisabled: false,

  /**
   * Yield control back to the browser event loop.
   * @returns {Promise<void>}
   */
  yieldToMain() {
    const sched = /** @type {any} */ (globalThis).scheduler;
    if (sched && typeof sched.yield === 'function') {
      return sched.yield();
    }
    return new Promise(resolve => {
      if (typeof MessageChannel !== 'undefined') {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => resolve();
        channel.port2.postMessage(null);
      } else {
        setTimeout(resolve, 0);
      }
    });
  },

  /** @this {any} */
  initWorker() {
    if (this._workerDisabled) return;
    if (typeof window === 'undefined' || typeof Worker === 'undefined') return;
    // @ts-ignore PERF_CONFIG is a classic-script global from js/perf-config.js
    if (typeof PERF_CONFIG !== 'undefined' && !PERF_CONFIG.USE_WEB_WORKER) return;
    if (this._worker) return;

    try {
      this._worker = new Worker('./js/worker.js');
      this._worker.onmessage = /** @param {MessageEvent} e */ (e) => {
        const { id, success, result, error } = e.data || {};
        this._workerFailCount = 0;
        const cb = this._workerCallbacks.get(id);
        if (cb) {
          if (cb.timer) clearTimeout(cb.timer);
          this._workerCallbacks.delete(id);
          if (success) cb.resolve(result);
          else cb.reject(new Error(error || 'Worker task failed'));
        }
      };
      this._worker.onerror = /** @param {ErrorEvent} err */ (err) => {
        this._workerFailCount = (this._workerFailCount || 0) + 1;
        if (this._workerFailCount >= 3) {
          this._workerDisabled = true;
        }
        console.warn('[WebWorker] Background worker error, falling back to main thread:', err);
        const workerErr = new Error((err && err.message) || 'WebWorker error');
        for (const [, cb] of this._workerCallbacks.entries()) {
          if (cb.timer) clearTimeout(cb.timer);
          try { cb.reject(workerErr); } catch (_) {}
        }
        this._workerCallbacks.clear();
        try {
          if (this._worker && typeof this._worker.terminate === 'function') {
            this._worker.terminate();
          }
        } catch (_) {}
        this._worker = null;
      };
    } catch (err) {
      this._workerFailCount = (this._workerFailCount || 0) + 1;
      if (this._workerFailCount >= 3) {
        this._workerDisabled = true;
      }
      console.warn('[WebWorker] Could not initialize Web Worker:', err);
      this._worker = null;
    }
  },

  /**
   * Dispatch an action to the background Web Worker.
   * @this {any}
   * @param {string} action
   * @param {any} payload
   * @param {Transferable[]} [transferables]
   * @param {number} [timeoutMs]
   * @returns {Promise<any> | null}
   */
  callWorker(action, payload, transferables = [], timeoutMs = 8000) {
    if (this._workerDisabled) {
      return Promise.reject(new Error('WebWorker disabled after repeated errors'));
    }
    // @ts-ignore PERF_CONFIG is a classic-script global from js/perf-config.js
    if (!this._worker && typeof PERF_CONFIG !== 'undefined' && PERF_CONFIG.USE_WEB_WORKER) {
      this.initWorker();
    }
    if (!this._worker) {
      return null;
    }

    const id = ++this._workerReqId;
    return new Promise((resolve, reject) => {
      const timer = timeoutMs > 0 ? setTimeout(() => {
        if (this._workerCallbacks.has(id)) {
          this._workerCallbacks.delete(id);
          reject(new Error(`Worker timeout (${action})`));
        }
      }, timeoutMs) : null;

      this._workerCallbacks.set(id, { resolve, reject, timer });
      try {
        this._worker.postMessage({ id, action, payload }, transferables);
      } catch (err) {
        if (timer) clearTimeout(timer);
        this._workerCallbacks.delete(id);
        reject(err);
      }
    });
  },

  /**
   * Batch-render KaTeX strings off the main thread when available.
   * @this {any}
   * @param {Array<string | null | undefined>} [texts]
   * @returns {Promise<{ source: string, count: number, entries?: Array<{ key: string, html?: string }> }>}
   */
  async renderKatexBatch(texts = []) {
    const list = Array.isArray(texts) ? texts : [];
    const globalRef = /** @type {any} */ (globalThis);
    /** @type {Map<string, string> | null} */
    const cache = globalRef._msFullLatexCache || null;
    /** @type {(s: any) => string} */
    const stripFn = typeof this.stripCitationArtifacts === 'function'
      ? (s) => this.stripCitationArtifacts(s)
      : (s) => String(s || '');

    const coldTexts = [];
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const raw = list[i];
      if (raw === null || raw === undefined) continue;
      const str = String(raw);
      if (!str.trim() || seen.has(str)) continue;
      seen.add(str);
      const stripped = stripFn(str);
      if (cache && cache.has('RT:' + stripped)) continue;
      coldTexts.push(str);
    }

    if (coldTexts.length === 0) {
      return { source: 'cache', count: 0 };
    }

    const canUseWorker = !this._workerDisabled &&
      // @ts-ignore PERF_CONFIG is a classic-script global from js/perf-config.js
      (typeof PERF_CONFIG === 'undefined' || PERF_CONFIG.USE_WEB_WORKER);

    if (canUseWorker) {
      try {
        const resPromise = this.callWorker('RENDER_KATEX_BATCH', { texts: coldTexts }, [], 6000);
        if (resPromise) {
          const workerRes = await resPromise;
          if (workerRes && workerRes.katexAvailable) {
            /** @type {Array<{ key: string, html?: string }>} */
            const entries = Array.isArray(workerRes.entries) && workerRes.entries.length > 0
              ? workerRes.entries
              : coldTexts.map((t, idx) => ({
                  key: t,
                  html: Array.isArray(workerRes.htmls) ? workerRes.htmls[idx] : undefined
                }));
            if (typeof this.seedRichTextCache === 'function') {
              this.seedRichTextCache(entries);
            } else if (typeof globalThis !== 'undefined') {
              if (!globalRef._msFullLatexCache) globalRef._msFullLatexCache = new Map();
              entries.forEach((entry) => {
                if (entry && typeof entry.html === 'string' && entry.key !== undefined) {
                  globalRef._msFullLatexCache.set('RT:' + stripFn(String(entry.key)), entry.html);
                }
              });
            }
            return { source: 'worker', count: entries.length, entries };
          }
        }
      } catch (_) {}
    }

    // Graceful main-thread fallback
    if (typeof this.formatRichText === 'function') {
      for (let i = 0; i < coldTexts.length; i++) {
        this.formatRichText(coldTexts[i]);
      }
    }
    return { source: 'main-thread', count: coldTexts.length };
  },

  /**
   * Prefetch KaTeX math markup for bank cards.
   * @this {any}
   * @param {Array<Record<string, any>>} [cards]
   */
  async prefetchBankCardsMath(cards = []) {
    if (!Array.isArray(cards) || cards.length === 0) {
      return { source: 'empty', count: 0 };
    }
    /** @type {string[]} */
    const texts = [];
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      if (!card) continue;
      if (card.question) texts.push(card.question);
      const opts = Array.isArray(card.options) ? card.options : [];
      for (let j = 0; j < opts.length; j++) {
        let cleanText = '';
        if (typeof this.getCardRawOptionAt === 'function' && typeof this.cleanOptionText === 'function') {
          const rawText = this.getCardRawOptionAt(card, j);
          cleanText = this.cleanOptionText(rawText, j).cleanText;
        } else {
          const rawOpt = Array.isArray(card.rawOptions) && card.rawOptions[j] !== undefined ? card.rawOptions[j] : opts[j];
          cleanText = (typeof rawOpt === 'object' && rawOpt !== null) ? String(rawOpt.text ?? '').trim() : String(rawOpt ?? '').trim();
          const m = cleanText.match(/^(?:[A-Da-d])[\.\)\:]\s+(.*)$/s);
          if (m && m[1].trim()) cleanText = m[1].trim();
        }
        if (cleanText) texts.push(cleanText);
      }
      if (card.explanation) texts.push(card.explanation);
    }
    return this.renderKatexBatch(texts);
  },

  /**
   * Main-thread fallback matching js/worker.js computeStatsData output parity.
   * @param {Array<Record<string, any>>} [cards]
   * @param {Array<Record<string, any>>} [logs]
   */
  computeStatsData(cards = [], logs = []) {
    /** @type {Record<string, number>} */
    const states = { new: 0, learning: 0, review: 0, mastered: 0 };
    /** @type {Record<string, { topic: string, total: number, reviewed: number, correct: number, incorrect: number }>} */
    const topicMap = {};
    /** @type {Record<string, { totalCards: number, dueCards: number, reviewsCount: number, correctCount: number, incorrectCount: number }>} */
    const subjectMap = {};
    const now = Date.now();

    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const s = c.srs?.state || 'new';
      states[s] = (states[s] || 0) + 1;

      let t = c.topic || c.tag;
      if (typeof t === 'object' && t !== null) t = t.name || t.title || t.topic || t.label || '';
      const topic = (typeof t === 'string' && t.trim()) ? t.trim() : 'Chung';
      if (!topicMap[topic]) {
        topicMap[topic] = { topic, total: 0, reviewed: 0, correct: 0, incorrect: 0 };
      }
      topicMap[topic].total++;
      if (c.stats?.reviewsCount > 0) topicMap[topic].reviewed++;
      topicMap[topic].correct += (c.stats?.correctCount || 0);
      topicMap[topic].incorrect += (c.stats?.incorrectCount || 0);

      const subjId = c.subjectId || 'subj_unassigned';
      if (!subjectMap[subjId]) {
        subjectMap[subjId] = { totalCards: 0, dueCards: 0, reviewsCount: 0, correctCount: 0, incorrectCount: 0 };
      }
      subjectMap[subjId].totalCards++;
      if (!c.srs?.dueDate || c.srs.dueDate <= now) subjectMap[subjId].dueCards++;
      if (c.stats) {
        subjectMap[subjId].reviewsCount += (c.stats.reviewsCount || 0);
        subjectMap[subjId].correctCount += (c.stats.correctCount || 0);
        subjectMap[subjId].incorrectCount += (c.stats.incorrectCount || 0);
      }
    }

    /** @type {Record<string, number>} */
    const heatmapMap = {};
    let correctReviews = 0;
    for (let i = 0; i < logs.length; i++) {
      const l = logs[i];
      if (l.isCorrect) correctReviews++;
      if (!l.timestamp) continue;
      const d = new Date(l.timestamp);
      const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      heatmapMap[dateKey] = (heatmapMap[dateKey] || 0) + 1;
    }

    const totalReviews = logs.length;
    const accPct = totalReviews > 0 ? Math.round((correctReviews / totalReviews) * 100) : 0;

    return {
      states,
      totalReviews,
      correctReviews,
      accPct,
      topicStats: Object.values(topicMap),
      subjectStats: subjectMap,
      heatmapMap
    };
  }
};
