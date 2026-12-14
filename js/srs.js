// @ts-check
/**
 * Spaced Repetition Engine (SM-2 Algorithm)
 * Implements the SuperMemo-2 spaced repetition calculation.
 */

/**
 * @typedef {'new' | 'learning' | 'review' | 'mastered'} SrsState
 */

/**
 * @typedef {Object} SrsData
 * @property {number} [repetition]
 * @property {number} [interval]
 * @property {number} [easeFactor]
 * @property {number | null} [dueDate]
 * @property {SrsState | string} [state]
 * @property {number} [lapses]
 * @property {number} [lapseInterval]
 * @property {boolean} [isLeech]
 * @property {boolean} [suspended]
 * @property {number} [buriedUntil]
 * @property {number} [fsrsStability]
 * @property {number} [fsrsDifficulty]
 * @property {number} [fsrsLastReview]
 */

/**
 * @typedef {Object} SrsOptions
 * @property {boolean} [fuzz]
 * @property {number} [now]
 * @property {'sm2' | 'fsrs' | string} [algorithm]
 */

/**
 * @typedef {Object} SrsResult
 * @property {number} repetition
 * @property {number} interval
 * @property {number} easeFactor
 * @property {number} dueDate
 * @property {SrsState} state
 * @property {number} lapses
 * @property {number} lapseInterval
 * @property {boolean} isLeech
 * @property {boolean} suspended
 * @property {number} buriedUntil
 * @property {number} [fsrsStability]
 * @property {number} [fsrsDifficulty]
 * @property {number} [fsrsLastReview]
 */

const SRS = {
  // Ratings:
  // 1 = AGAIN (Quên hoàn toàn)
  // 2 = HARD (Khó khăn, nhớ mơ hồ)
  // 3 = GOOD (Tốt, nhớ đúng với nỗ lực vừa phải)
  // 4 = EASY (Rất dễ, nhớ tức thì)
  
  RATING_MAP: {
    AGAIN: 1,
    HARD: 2,
    GOOD: 3,
    EASY: 4
  },

  LEECH_THRESHOLD: 6,
  LAPSE_INTERVAL_RATIO: 0.25,
  ALGORITHM_KEY: 'tinhminh_srs_algorithm',
  FSRS_RETENTION: 0.90,
  FSRS_DECAY: -0.5,
  FSRS_FACTOR: 19 / 81,
  FSRS_MAX_INTERVAL: 36500,
  FSRS_WEIGHTS: [
    0.40255, 1.18385, 3.173, 15.69105,
    7.1949, 0.5345, 1.4604, 0.0046,
    1.54575, 0.1192, 1.01925, 1.9395,
    0.11, 0.29605, 2.2698, 0.2315,
    2.9898, 0.51655, 0.6621
  ],
  /** @type {'sm2' | 'fsrs'} */
  _algorithm: 'sm2',

  /**
   * Read active SRS scheduling algorithm ('sm2' | 'fsrs').
   * @returns {'sm2' | 'fsrs'}
   */
  getAlgorithm() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const stored = localStorage.getItem(this.ALGORITHM_KEY);
        if (stored === 'fsrs' || stored === 'sm2') {
          this._algorithm = stored;
          return stored;
        }
      }
    } catch (_) {}
    return this._algorithm === 'fsrs' ? 'fsrs' : 'sm2';
  },

  /**
   * Set active SRS scheduling algorithm ('sm2' | 'fsrs').
   * @param {string} mode
   * @returns {'sm2' | 'fsrs'}
   */
  setAlgorithm(mode) {
    /** @type {'sm2' | 'fsrs'} */
    const normalized = mode === 'fsrs' ? 'fsrs' : 'sm2';
    this._algorithm = normalized;
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(this.ALGORITHM_KEY, normalized);
      }
    } catch (_) {}
    return normalized;
  },

  /**
   * Return true if a card is suspended or actively buried beyond nowMs.
   * @param {SrsData | null | undefined} srs
   * @param {number} [nowMs=Date.now()]
   * @returns {boolean}
   */
  isCardHiddenFromDue(srs, nowMs = Date.now()) {
    if (!srs || typeof srs !== 'object') return false;
    if (Boolean(srs.suspended)) return true;
    const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
    return typeof srs.buriedUntil === 'number' && Number.isFinite(srs.buriedUntil) && srs.buriedUntil > now;
  },

  /**
   * Anchor due date to local 04:00:00.000 study-day rollover.
   * If local hour < 4, treat current study day as starting at yesterday's 04:00.
   * @param {number} nowMs
   * @param {number} intervalDays
   * @returns {number} Timestamp in ms
   */
  computeRolloverDueDate(nowMs, intervalDays) {
    const d = new Date(nowMs);
    const daysToAdd = Math.round(intervalDays);
    const studyDayOffset = d.getHours() < 4 ? -1 : 0;
    return new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate() + studyDayOffset + daysToAdd,
      4, 0, 0, 0
    ).getTime();
  },

  /**
   * Pure-JS FSRS-5 scheduler preserving 04:00 rollover, fuzz, lapses, leech, and buried/suspended fields.
   * @param {SrsData} srs
   * @param {number} rating
   * @param {SrsOptions} opts
   * @returns {SrsResult}
   */
  _calculateNextFsrs(srs, rating, opts) {
    let rep = typeof srs.repetition === 'number' && Number.isFinite(srs.repetition) && srs.repetition > 0
      ? Math.floor(srs.repetition)
      : 0;
    let interval = typeof srs.interval === 'number' && Number.isFinite(srs.interval) && srs.interval > 0
      ? srs.interval
      : 0;
    const ef = typeof srs.easeFactor === 'number' && Number.isFinite(srs.easeFactor) && srs.easeFactor > 0
      ? Math.max(1.3, Math.round(srs.easeFactor * 100) / 100)
      : 2.5;
    let lapses = typeof srs.lapses === 'number' && Number.isFinite(srs.lapses) && srs.lapses > 0
      ? Math.floor(srs.lapses)
      : 0;
    let lapseInterval = typeof srs.lapseInterval === 'number' && Number.isFinite(srs.lapseInterval) && srs.lapseInterval > 0
      ? srs.lapseInterval
      : 0;
    let isLeech = Boolean(srs.isLeech) || lapses >= this.LEECH_THRESHOLD;
    const suspended = Boolean(srs.suspended);
    const buriedUntil = typeof srs.buriedUntil === 'number' && Number.isFinite(srs.buriedUntil) && srs.buriedUntil > 0
      ? srs.buriedUntil
      : 0;
    const now = typeof opts.now === 'number' && Number.isFinite(opts.now) ? opts.now : Date.now();
    const shouldFuzz = opts.fuzz !== false;
    const w = this.FSRS_WEIGHTS;
    const DAY_MS = 86400000;
    /** @type {(v: number, lo: number, hi: number) => number} */
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    /** @type {(v: number) => number} */
    const round4 = (v) => Math.round(v * 10000) / 10000;

    /** @type {(g: number) => number} */
    const initDifficulty = (g) => clamp(w[4] - Math.exp(w[5] * (g - 1)) + 1, 1, 10);
    /** @type {(g: number) => number} */
    const initStability = (g) => Math.max(0.1, w[g - 1]);
    /** @type {(d: number, g: number) => number} */
    const nextDifficulty = (d, g) => {
      const delta = -w[6] * (g - 3);
      const dNext = d + (delta * (10 - d)) / 9;
      return clamp(w[7] * initDifficulty(4) + (1 - w[7]) * dNext, 1, 10);
    };
    /** @type {(elapsed: number, s: number) => number} */
    const retrievability = (elapsed, s) =>
      Math.pow(1 + (this.FSRS_FACTOR * Math.max(0, elapsed)) / Math.max(0.1, s), this.FSRS_DECAY);
    /** @type {(s: number, g: number) => number} */
    const shortTermStability = (s, g) => Math.max(0.1, s * Math.exp(w[17] * (g - 3 + w[18])));
    /** @type {(d: number, s: number, r: number, g: number) => number} */
    const nextRecallStability = (d, s, r, g) => {
      const hardPenalty = g === 2 ? w[15] : 1;
      const easyBonus = g === 4 ? w[16] : 1;
      return Math.max(
        0.1,
        s * (Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) * (Math.exp(w[10] * (1 - r)) - 1) * hardPenalty * easyBonus + 1)
      );
    };
    /** @type {(d: number, s: number, r: number) => number} */
    const nextForgetStability = (d, s, r) =>
      Math.min(s, Math.max(0.1, w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp(w[14] * (1 - r))));
    /** @type {(s: number) => number} */
    const intervalFromStability = (s) =>
      clamp((s / this.FSRS_FACTOR) * (Math.pow(this.FSRS_RETENTION, 1 / this.FSRS_DECAY) - 1), 1, this.FSRS_MAX_INTERVAL);

    const hasValidFsrs = typeof srs.fsrsStability === 'number' && Number.isFinite(srs.fsrsStability) && srs.fsrsStability > 0;
    const isMigratedSm2 = !hasValidFsrs && interval >= 1;
    let isFirstReview = false;
    let prevS = 0;
    let prevD = 0;
    let elapsedDays = 0;

    if (hasValidFsrs) {
      prevS = /** @type {number} */ (srs.fsrsStability);
      prevD = typeof srs.fsrsDifficulty === 'number' && Number.isFinite(srs.fsrsDifficulty)
        ? clamp(srs.fsrsDifficulty, 1, 10)
        : clamp(10 - (ef - 1.3) * 3.5, 1, 10);
      elapsedDays = typeof srs.fsrsLastReview === 'number' && Number.isFinite(srs.fsrsLastReview) && srs.fsrsLastReview > 0
        ? Math.max(0, (now - srs.fsrsLastReview) / DAY_MS)
        : Math.max(0, interval);
    } else if (isMigratedSm2) {
      // Bootstrap existing SM-2 cards into FSRS stability/difficulty without losing progress
      prevS = Math.max(1, interval);
      prevD = clamp(10 - (ef - 1.3) * 3.5, 1, 10);
      elapsedDays = typeof srs.dueDate === 'number' && Number.isFinite(srs.dueDate)
        ? Math.max(0, (now - (srs.dueDate - interval * DAY_MS)) / DAY_MS)
        : Math.max(1, interval);
    } else {
      isFirstReview = true;
    }

    /** @type {(g: number) => { s: number, d: number }} */
    const stepForRating = (g) => {
      if (isFirstReview) {
        return { s: initStability(g), d: initDifficulty(g) };
      }
      if (elapsedDays < 1) {
        return { s: shortTermStability(prevS, g), d: nextDifficulty(prevD, g) };
      }
      const r = retrievability(elapsedDays, prevS);
      const nextSVal = g === 1 ? nextForgetStability(prevD, prevS, r) : nextRecallStability(prevD, prevS, r, g);
      return { s: nextSVal, d: nextDifficulty(prevD, g) };
    };

    const rVal = rating === 1 || rating === 2 || rating === 3 || rating === 4 ? rating : 3;
    let nextDueDate;
    let nextS;
    let nextD;
    /** @type {SrsState} */
    let state = /** @type {SrsState} */ (srs.state || 'new');

    if (rVal === 1) {
      if (rep >= 1) {
        lapses += 1;
        isLeech = isLeech || lapses >= this.LEECH_THRESHOLD;
        lapseInterval = interval >= 7
          ? Math.max(1, Math.round(interval * this.LAPSE_INTERVAL_RATIO))
          : 1;
      }
      const res1 = stepForRating(1);
      nextS = res1.s;
      nextD = res1.d;
      rep = 0;
      interval = 0;
      nextDueDate = now + 10 * 60 * 1000;
      state = 'learning';
    } else {
      const res2 = stepForRating(2);
      const res3 = stepForRating(3);
      const res4 = stepForRating(4);
      let hardIvl = Math.max(1, Math.round(intervalFromStability(res2.s)));
      let goodIvl = Math.max(1, Math.round(intervalFromStability(res3.s)));
      let easyIvl = Math.max(1, Math.round(intervalFromStability(res4.s)));
      hardIvl = Math.min(hardIvl, goodIvl);
      goodIvl = Math.max(goodIvl, hardIvl);
      easyIvl = Math.max(easyIvl, goodIvl + 1);

      let nextInterval = rVal === 2 ? hardIvl : (rVal === 3 ? goodIvl : easyIvl);
      if (shouldFuzz && nextInterval >= 7) {
        nextInterval = Math.max(7, Math.round(nextInterval * (0.95 + Math.random() * 0.1)));
      }
      const chosen = rVal === 2 ? res2 : (rVal === 3 ? res3 : res4);
      nextS = chosen.s;
      nextD = chosen.d;
      interval = nextInterval;
      rep += 1;
      lapseInterval = 0;
      nextDueDate = this.computeRolloverDueDate(now, interval);
      state = interval >= 21 ? 'mastered' : 'review';
    }

    return {
      repetition: rep,
      interval: interval,
      easeFactor: ef,
      dueDate: nextDueDate,
      state: state,
      lapses: lapses,
      lapseInterval: lapseInterval,
      isLeech: isLeech,
      suspended: suspended,
      buriedUntil: buriedUntil,
      fsrsStability: round4(nextS),
      fsrsDifficulty: round4(nextD),
      fsrsLastReview: now
    };
  },

  /**
   * Calculate next SRS values based on user rating.
   * @param {SrsData} [currentSrs] - { repetition, interval, easeFactor, dueDate, state, lapses, lapseInterval, isLeech, suspended, buriedUntil }
   * @param {number} [rating] - 1 (Again), 2 (Hard), 3 (Good), 4 (Easy)
   * @param {SrsOptions} [options] - { fuzz?: boolean, now?: number, algorithm?: 'sm2' | 'fsrs' | string }
   * @returns {SrsResult} Updated SRS data
   */
  calculateNext(currentSrs = {}, rating = 3, options = {}) {
    /** @type {SrsData} */
    const srs = currentSrs && typeof currentSrs === 'object' ? currentSrs : {};
    /** @type {SrsOptions} */
    const opts = options && typeof options === 'object' ? options : {};
    const algo = (opts.algorithm || this.getAlgorithm()) === 'fsrs' ? 'fsrs' : 'sm2';
    if (algo === 'fsrs') {
      return this._calculateNextFsrs(srs, rating, opts);
    }
    let rep = typeof srs.repetition === 'number' && Number.isFinite(srs.repetition) && srs.repetition > 0
      ? Math.floor(srs.repetition)
      : 0;
    let interval = typeof srs.interval === 'number' && Number.isFinite(srs.interval) && srs.interval > 0
      ? srs.interval
      : 0;
    let ef = typeof srs.easeFactor === 'number' && Number.isFinite(srs.easeFactor) && srs.easeFactor > 0
      ? srs.easeFactor
      : 2.5;
    let lapses = typeof srs.lapses === 'number' && Number.isFinite(srs.lapses) && srs.lapses > 0
      ? Math.floor(srs.lapses)
      : 0;
    let lapseInterval = typeof srs.lapseInterval === 'number' && Number.isFinite(srs.lapseInterval) && srs.lapseInterval > 0
      ? srs.lapseInterval
      : 0;
    let isLeech = Boolean(srs.isLeech) || lapses >= this.LEECH_THRESHOLD;
    const suspended = Boolean(srs.suspended);
    const buriedUntil = typeof srs.buriedUntil === 'number' && Number.isFinite(srs.buriedUntil) && srs.buriedUntil > 0
      ? srs.buriedUntil
      : 0;
    /** @type {SrsState} */
    let state = /** @type {SrsState} */ (srs.state || 'new');

    // Ease Factor calibration (avoid Ease Hell during learning; gentler penalties on graduated cards)
    if (rep >= 1) {
      if (rating === 1) {
        ef = Math.max(1.3, ef - 0.20);
      } else if (rating === 2) {
        ef = Math.max(1.3, ef - 0.15);
      } else if (rating === 3) {
        if (rep >= 2 && ef < 2.5) {
          ef = Math.min(2.5, ef + 0.05);
        }
      } else if (rating === 4) {
        ef = ef + 0.15;
      }
    }
    ef = Math.max(1.3, Math.round(ef * 100) / 100);

    let nextDueDate;
    const now = typeof opts.now === 'number' && Number.isFinite(opts.now) ? opts.now : Date.now();
    const shouldFuzz = opts.fuzz !== false;

    if (rating === 1) {
      if (rep >= 1) {
        lapses += 1;
        isLeech = isLeech || lapses >= this.LEECH_THRESHOLD;
        lapseInterval = interval >= 7
          ? Math.max(1, Math.round(interval * this.LAPSE_INTERVAL_RATIO))
          : 1;
      }
      // Again: Reset repetition and review again in 10 minutes
      rep = 0;
      interval = 0;
      nextDueDate = now + 10 * 60 * 1000;
      state = 'learning';
    } else if (rating === 2 && rep === 0) {
      // Hard on new/learning card: 12-hour learning step
      rep = 0;
      interval = 0.5;
      nextDueDate = now + 12 * 60 * 60 * 1000;
      state = 'learning';
    } else {
      if (rating === 2) {
        // Hard on learned card (rep >= 1): keep rep unchanged
        interval = Math.max(1, Math.max(Math.floor(interval) + 1, Math.round(interval * 1.2)));
      } else if (rep === 0 && lapseInterval > 0) {
        interval = rating === 4 ? Math.max(4, Math.round(lapseInterval * 1.3)) : lapseInterval;
        rep = 1;
        lapseInterval = 0;
      } else if (rep === 0) {
        interval = rating === 4 ? 4 : 1;
        rep = 1;
      } else if (rep === 1) {
        interval = rating === 4 ? 6 : 3;
        rep = 2;
      } else {
        const bonus = rating === 4 ? 1.3 : 1.0;
        interval = Math.max(1, Math.max(Math.floor(interval) + 1, Math.round(interval * ef * bonus)));
        rep += 1;
      }

      if (shouldFuzz && interval >= 7) {
        interval = Math.max(7, Math.round(interval * (0.95 + Math.random() * 0.1)));
      }
      nextDueDate = this.computeRolloverDueDate(now, interval);
      state = interval >= 21 ? 'mastered' : 'review';
    }

    return {
      repetition: rep,
      interval: interval,
      easeFactor: ef,
      dueDate: nextDueDate,
      state: state,
      lapses: lapses,
      lapseInterval: lapseInterval,
      isLeech: isLeech,
      suspended: suspended,
      buriedUntil: buriedUntil
    };
  },

  /**
   * Returns human-readable interval preview for UI buttons (e.g. "< 10 phút", "12 giờ", "1 ngày", "4 ngày")
   * @param {SrsData | undefined} currentSrs
   * @param {number} [rating=3]
   * @returns {string}
   */
  getIntervalPreview(currentSrs, rating = 3) {
    const next = this.calculateNext(currentSrs || {}, rating, { fuzz: false });
    if (next.interval === 0) {
      return '< 10 phút';
    } else if (next.interval === 0.5) {
      return '12 giờ';
    } else if (next.interval === 1) {
      return '1 ngày';
    } else if (next.interval < 30) {
      return `${next.interval} ngày`;
    } else if (next.interval < 365) {
      const months = Math.round(next.interval / 30);
      return `${months} tháng`;
    } else {
      const years = (Math.round((next.interval / 365) * 10) / 10).toFixed(1).replace(/\.0$/, '');
      return `${years} năm`;
    }
  },

  /**
   * Format due time human-readable
   * @param {number | null | undefined} timestamp
   * @returns {string}
   */
  formatDueDate(timestamp) {
    if (!timestamp) return 'Ngay bây giờ';
    const diff = timestamp - Date.now();
    if (diff <= 0) return 'Đến hạn hôm nay';
    
    const minutes = Math.floor(diff / (60 * 1000));
    if (minutes < 60) return `Sau ${minutes} phút`;

    const hours = Math.floor(diff / (60 * 60 * 1000));
    if (hours < 24) return `Sau ${hours} giờ`;

    const days = Math.floor(diff / (24 * 60 * 60 * 1000));
    return `Sau ${days} ngày`;
  }
};

if (typeof globalThis !== 'undefined') {
  /** @type {any} */ (globalThis).SRS = SRS;
}
// @ts-ignore CommonJS export for Node test runners
if (typeof module !== 'undefined' && module.exports) {
  // @ts-ignore CommonJS export for Node test runners
  module.exports = SRS;
}
